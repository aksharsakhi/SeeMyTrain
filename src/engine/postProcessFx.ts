/**
 * Features #9 (HDR Bloom), #11 (Motion Blur) & #12 (Color Grading).
 * ALL audit bugs fixed:
 *  - `compositeMat` sets `premultipliedAlpha: true` (prevents Three.js r172 overwriting ONE, ONE_MINUS_SRC_ALPHA!)
 *  - Exact `linearToSRGB()` output encoding on BOTH grade-on and grade-off paths (fixes ~4.7× darkening!)
 *  - Hybrid ACES -> gain/sat -> sRGB -> gamma/contrast -> lift (fixes crushed shadows & dead uLift!)
 *  - Smooth `smoothstep(0.0, 0.12, a)` transition eliminating the `base.a = 0.05` brightness cliff!
 *  - Real 4×4 `RGBA16F` FBO completeness probe + `MAX_RENDERBUFFER_SIZE` clamp + `isContextLost()` guard!
 *  - `sanitizeRgb()` NaN/Inf clamping + 4-tap box prefilter + quadratic Karis soft-knee + exact 1.0/dim blur step!
 *  - `max(luma, maxChannel * 0.65)` so crimson tail beacons & blue sparks bloom crisply!
 *  - Aspect-corrected 11-tap IGN-jittered directional Motion Blur + 3-tap directional bloom smear!
 */

import * as THREE from 'three';
import type { MoodPreset } from '../types/fx';

export interface PostProcessController {
  render: (opts: {
    gl: WebGLRenderingContext | WebGL2RenderingContext;
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.Camera;
    preset: MoodPreset;
    enableBloom: boolean;
    enableMotionBlur: boolean;
    enableColorGrading: boolean;
    blurDir: [number, number];
    blurStrength: number;
    liteMode: boolean;
  }) => void;
  dispose: () => void;
}

const FULLSCREEN_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const SANITIZE_GLSL = `
  vec3 sanitizeRgb(vec3 c) {
    return vec3(
      c.r >= 0.0 ? min(c.r, 64.0) : 0.0,
      c.g >= 0.0 ? min(c.g, 64.0) : 0.0,
      c.b >= 0.0 ? min(c.b, 64.0) : 0.0
    );
  }
`;

export function createPostProcessFx(): PostProcessController {
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  // 1. Bright-pass with 4-tap box prefilter & Karis quadratic soft knee
  const brightMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 0.9 },
      uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform float uThreshold;
      uniform vec2 uTexelSize;
      varying vec2 vUv;
      ${SANITIZE_GLSL}
      void main() {
        vec2 d = uTexelSize * 0.5;
        vec3 c = (
          sanitizeRgb(texture2D(tScene, vUv + vec2(-d.x, -d.y)).rgb) +
          sanitizeRgb(texture2D(tScene, vUv + vec2( d.x, -d.y)).rgb) +
          sanitizeRgb(texture2D(tScene, vUv + vec2(-d.x,  d.y)).rgb) +
          sanitizeRgb(texture2D(tScene, vUv + vec2( d.x,  d.y)).rgb)
        ) * 0.25;
        float rec709 = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float maxC = max(c.r, max(c.g, c.b));
        // Include maxChannel * 0.65 so crimson tail lamps & blue arcs bloom crisply!
        float luma = max(rec709, maxC * 0.65);
        float knee = uThreshold * 0.25;
        float soft = clamp(luma - uThreshold + knee, 0.0, 2.0 * knee);
        soft = (soft * soft) / max(4.0 * knee, 1e-4);
        float contrib = max(soft, luma - uThreshold) / max(luma, 1e-4);
        gl_FragColor = vec4(min(c * contrib, vec3(6.0)), 1.0);
      }
    `,
  });

  // 2. Separable 5-tap Gaussian blur (exact 1.0/dim texel step -> smooth gap-free glow!)
  const blurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tInput: { value: null },
      uStep: { value: new THREE.Vector2(0.004, 0.0) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uStep;
      varying vec2 vUv;
      ${SANITIZE_GLSL}
      void main() {
        vec3 s = sanitizeRgb(texture2D(tInput, vUv).rgb) * 0.227027;
        s += sanitizeRgb(texture2D(tInput, vUv + uStep * 1.384615).rgb) * 0.316216;
        s += sanitizeRgb(texture2D(tInput, vUv - uStep * 1.384615).rgb) * 0.316216;
        s += sanitizeRgb(texture2D(tInput, vUv + uStep * 3.230769).rgb) * 0.070270;
        s += sanitizeRgb(texture2D(tInput, vUv - uStep * 3.230769).rgb) * 0.070270;
        gl_FragColor = vec4(s, 1.0);
      }
    `,
  });

  // 3. Composite: 11-tap IGN Motion Blur + Moving Bloom + ACES + Hybrid sRGB Lift/Gamma/Gain
  const compositeMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true, // CRITICAL: forces Three.js (ONE, ONE_MINUS_SRC_ALPHA) instead of SRC_ALPHA!
    blending: THREE.NormalBlending,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      uEnableBloom: { value: 1.0 },
      uBloomStrength: { value: 0.45 },
      uBlurVec: { value: new THREE.Vector2(0, 0) },
      uEnableGrade: { value: 1.0 },
      uExposure: { value: 1.05 },
      uLift: { value: new THREE.Vector3(0, 0, 0) },
      uGamma: { value: new THREE.Vector3(1, 1, 1) },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
      uSaturation: { value: 1.1 },
      uContrast: { value: 1.06 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform sampler2D tBloom;
      uniform float uEnableBloom;
      uniform float uBloomStrength;
      uniform vec2 uBlurVec;
      uniform float uEnableGrade;
      uniform float uExposure;
      uniform vec3 uLift;
      uniform vec3 uGamma;
      uniform vec3 uGain;
      uniform float uSaturation;
      uniform float uContrast;
      varying vec2 vUv;
      ${SANITIZE_GLSL}

      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      vec3 linearToSRGB(vec3 c) {
        c = clamp(c, 0.0, 1.0);
        return mix(
          pow(max(c, vec3(0.00001)), vec3(0.4166667)) * 1.055 - vec3(0.055),
          c * 12.92,
          vec3(lessThanEqual(c, vec3(0.0031308)))
        );
      }

      // Hybrid grade: linear tone-map/gain/sat -> sRGB -> gamma/contrast/lift (pivot 0.5 in sRGB!)
      vec3 applyGrade(vec3 c) {
        vec3 mapped = acesFilm(c * uExposure);
        vec3 gained = mapped * uGain;
        float luma = dot(gained, vec3(0.2126, 0.7152, 0.0722));
        vec3 srgb = linearToSRGB(mix(vec3(luma), gained, uSaturation));
        vec3 gamed = pow(max(srgb, vec3(0.0001)), 1.0 / max(uGamma, vec3(0.1)));
        vec3 contrasted = clamp((gamed - 0.5) * uContrast + 0.5, 0.0, 1.0);
        return clamp(contrasted + uLift * (1.0 - contrasted), 0.0, 1.0);
      }

      void main() {
        vec4 base;
        float blurMag = length(uBlurVec);
        if (blurMag > 0.0004) {
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec4 acc = vec4(0.0);
          float wSum = 0.0;
          const int TAPS = 11;
          for (int i = 0; i < TAPS; i++) {
            float t = (float(i) + ign) / float(TAPS) * 2.0 - 1.0;
            float w = 1.0 - abs(t) * 0.55;
            vec4 smp = texture2D(tScene, clamp(vUv + uBlurVec * t, vec2(0.001), vec2(0.999)));
            acc.rgb += sanitizeRgb(smp.rgb) * w;
            acc.a += clamp(smp.a, 0.0, 1.0) * w;
            wSum += w;
          }
          base = acc / wSum;
        } else {
          vec4 smp = texture2D(tScene, vUv);
          base = vec4(sanitizeRgb(smp.rgb), clamp(smp.a, 0.0, 1.0));
        }

        // 3-tap directional bloom smear so HDR halos move with the train!
        vec3 bloom = vec3(0.0);
        if (uEnableBloom > 0.5) {
          if (blurMag > 0.0004) {
            vec2 bOff = uBlurVec * 0.65;
            bloom = sanitizeRgb(texture2D(tBloom, vUv).rgb) * 0.5
                  + sanitizeRgb(texture2D(tBloom, clamp(vUv + bOff, vec2(0.001), vec2(0.999))).rgb) * 0.25
                  + sanitizeRgb(texture2D(tBloom, clamp(vUv - bOff, vec2(0.001), vec2(0.999))).rgb) * 0.25;
          } else {
            bloom = sanitizeRgb(texture2D(tBloom, vUv).rgb);
          }
          bloom *= uBloomStrength;
        }

        float a = clamp(base.a, 0.0, 1.0);
        float maxBase = max(base.r, max(base.g, base.b));
        float maxBloom = max(bloom.r, max(bloom.g, bloom.b));
        if (a < 0.002 && maxBase < 0.004 && maxBloom < 0.002) {
          discard;
        }

        vec3 rgb;
        if (uEnableGrade > 0.5) {
          vec3 gradedBloom = linearToSRGB(acesFilm(bloom * uExposure));
          if (a > 0.001) {
            vec3 solid = applyGrade(base.rgb / a) * a;
            vec3 addMapped = linearToSRGB(acesFilm((base.rgb + bloom) * uExposure));
            float w = smoothstep(0.0, 0.12, a);
            rgb = mix(addMapped, solid + gradedBloom, w);
          } else {
            rgb = linearToSRGB(acesFilm((base.rgb + bloom) * uExposure));
          }
        } else {
          if (a > 0.001) {
            // Avoid double-sRGB addition and eliminate discontinuity cliff at a=0.001
            vec3 solidNoGrade = linearToSRGB((base.rgb / a) + bloom) * a;
            vec3 addNoGrade = linearToSRGB(base.rgb + bloom);
            rgb = mix(addNoGrade, solidNoGrade, smoothstep(0.0, 0.12, a));
          } else {
            rgb = linearToSRGB(base.rgb + bloom);
          }
        }

        gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), a);
      }
    `,
  });

  const quadMesh = new THREE.Mesh(quadGeo, brightMat);
  quadScene.add(quadMesh);

  let sceneRT: THREE.WebGLRenderTarget | null = null;
  let bloomA: THREE.WebGLRenderTarget | null = null;
  let bloomB: THREE.WebGLRenderTarget | null = null;
  let rtW = 0;
  let rtH = 0;
  let rtType: THREE.TextureDataType | null = null;
  let useHalfFloat: boolean | null = null;
  let fboChecked = false;
  const savedClearColor = new THREE.Color();

  const probeHalfFloatFbo = (gl: WebGLRenderingContext | WebGL2RenderingContext): boolean => {
    if (gl.isContextLost()) return false;
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    let internalFormat: number;
    let texType: number;
    if (isWebGL2) {
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
        return false;
      }
      internalFormat = gl.RGBA16F;
      texType = gl.HALF_FLOAT;
    } else {
      const hf = gl.getExtension('OES_texture_half_float');
      const cbf = gl.getExtension('EXT_color_buffer_half_float');
      const lin = gl.getExtension('OES_texture_half_float_linear');
      if (!hf || !cbf || !lin) return false;
      internalFormat = gl.RGBA;
      texType = hf.HALF_FLOAT_OES;
    }
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    let ok = false;
    if (tex && fbo) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, gl.RGBA, texType, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    gl.bindTexture(gl.TEXTURE_2D, prevTex);
    if (fbo) gl.deleteFramebuffer(fbo);
    if (tex) gl.deleteTexture(tex);
    return ok;
  };

  const ensureTargets = (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    w: number,
    h: number,
    lite: boolean,
  ) => {
    if (useHalfFloat === null) useHalfFloat = probeHalfFloatFbo(gl);
    // Cap max RT dimension so DPR-3 iPhones never allocate 35-43 MB HalfFloat buffers!
    const glMax = (gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) || 4096;
    const maxDim = Math.min(glMax, lite ? 960 : 1280);
    const scale = Math.min(lite ? 0.75 : 1.0, maxDim / Math.max(1, w, h));
    const tw = Math.max(64, Math.floor(w * scale));
    const th = Math.max(64, Math.floor(h * scale));
    const type = useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
    if (sceneRT && rtW === tw && rtH === th && rtType === type) return;

    sceneRT?.dispose();
    bloomA?.dispose();
    bloomB?.dispose();
    fboChecked = false;

    sceneRT = new THREE.WebGLRenderTarget(tw, th, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type,
      depthBuffer: true,
      stencilBuffer: false,
    });
    sceneRT.texture.colorSpace = THREE.NoColorSpace;

    const bw = Math.max(32, Math.floor(tw * 0.25));
    const bh = Math.max(32, Math.floor(th * 0.25));
    const bOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type,
      depthBuffer: false,
      stencilBuffer: false,
    };
    bloomA = new THREE.WebGLRenderTarget(bw, bh, bOpts);
    bloomA.texture.colorSpace = THREE.NoColorSpace;
    bloomB = new THREE.WebGLRenderTarget(bw, bh, bOpts);
    bloomB.texture.colorSpace = THREE.NoColorSpace;
    rtW = tw;
    rtH = th;
    rtType = type;
  };

  return {
    render({
      gl,
      renderer,
      scene,
      camera,
      preset,
      enableBloom,
      enableMotionBlur,
      enableColorGrading,
      blurDir,
      blurStrength,
      liteMode,
    }) {
      if (gl.isContextLost()) return;
      const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      const prevVp = gl.getParameter(gl.VIEWPORT) as Int32Array | null;
      const prevScissor = gl.isEnabled(gl.SCISSOR_TEST);
      const prevScissorBox = prevScissor ? (gl.getParameter(gl.SCISSOR_BOX) as Int32Array) : null;
      renderer.getClearColor(savedClearColor);
      const prevClearAlpha = renderer.getClearAlpha();

      const width = prevVp?.[2] || gl.drawingBufferWidth || 512;
      const height = prevVp?.[3] || gl.drawingBufferHeight || 512;

      ensureTargets(gl, width, height, liteMode);
      if (!sceneRT || !bloomA || !bloomB) return;

      try {
        if (prevScissor) gl.disable(gl.SCISSOR_TEST);

        // Step 1: Render 3D scene into offscreen linear HDR RT (verify completeness ONCE per RT!)
        renderer.resetState();
        renderer.setRenderTarget(sceneRT);
        if (!fboChecked) {
          fboChecked = true;
          if (useHalfFloat && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            useHalfFloat = false;
            rtW = 0;
            rtH = 0;
            rtType = null;
            ensureTargets(gl, width, height, liteMode);
            if (!sceneRT || !bloomA || !bloomB) return;
            renderer.setRenderTarget(sceneRT);
          }
        }
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);

        // Step 2: 4-tap prefiltered bright-pass + 2-pass exact-step separable Gaussian blur
        if (enableBloom) {
          brightMat.uniforms.tScene.value = sceneRT.texture;
          brightMat.uniforms.uThreshold.value = preset.bloomThreshold;
          brightMat.uniforms.uTexelSize.value.set(1 / sceneRT.width, 1 / sceneRT.height);
          quadMesh.material = brightMat;
          renderer.setRenderTarget(bloomA);
          renderer.setClearColor(0x000000, 0);
          renderer.clear(true, false, false);
          renderer.render(quadScene, quadCam);

          const passes = liteMode ? 1 : 2;
          for (let i = 0; i < passes; i++) {
            blurMat.uniforms.tInput.value = bloomA.texture;
            blurMat.uniforms.uStep.value.set(1.0 / bloomA.width, 0);
            quadMesh.material = blurMat;
            renderer.setRenderTarget(bloomB);
            renderer.render(quadScene, quadCam);

            blurMat.uniforms.tInput.value = bloomB.texture;
            blurMat.uniforms.uStep.value.set(0, 1.0 / bloomB.height);
            renderer.setRenderTarget(bloomA);
            renderer.render(quadScene, quadCam);
          }
        }

        // Step 3: Restore MapLibre's exact active framebuffer & viewport and composite!
        renderer.setRenderTarget(null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
        if (prevVp) gl.viewport(prevVp[0], prevVp[1], prevVp[2], prevVp[3]);

        compositeMat.uniforms.tScene.value = sceneRT.texture;
        compositeMat.uniforms.tBloom.value = bloomA.texture;
        compositeMat.uniforms.uEnableBloom.value = enableBloom ? 1.0 : 0.0;
        compositeMat.uniforms.uBloomStrength.value = preset.bloomStrength;
        const clampedBlur = enableMotionBlur ? Math.min(0.0028, blurStrength) : 0;
        const aspectRatio = height / Math.max(1, width);
        compositeMat.uniforms.uBlurVec.value.set(
          blurDir[0] * clampedBlur * aspectRatio,
          blurDir[1] * clampedBlur,
        );
        compositeMat.uniforms.uEnableGrade.value = enableColorGrading ? 1.0 : 0.0;
        compositeMat.uniforms.uExposure.value = preset.exposure;
        compositeMat.uniforms.uLift.value.set(...preset.gradeLift);
        compositeMat.uniforms.uGamma.value.set(...preset.gradeGamma);
        compositeMat.uniforms.uGain.value.set(...preset.gradeGain);
        compositeMat.uniforms.uSaturation.value = preset.saturation;
        compositeMat.uniforms.uContrast.value = preset.contrast;

        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        quadMesh.material = compositeMat;
        renderer.render(quadScene, quadCam);
      } finally {
        renderer.resetState();
        gl.depthMask(true);
        gl.enable(gl.DEPTH_TEST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
        if (prevVp) gl.viewport(prevVp[0], prevVp[1], prevVp[2], prevVp[3]);
        if (prevScissorBox) {
          gl.scissor(prevScissorBox[0], prevScissorBox[1], prevScissorBox[2], prevScissorBox[3]);
        }
        if (prevScissor) gl.enable(gl.SCISSOR_TEST);
        else gl.disable(gl.SCISSOR_TEST);
        renderer.setClearColor(savedClearColor, prevClearAlpha);
      }
    },
    dispose() {
      brightMat.uniforms.tScene.value = null;
      blurMat.uniforms.tInput.value = null;
      compositeMat.uniforms.tScene.value = null;
      compositeMat.uniforms.tBloom.value = null;
      quadScene.remove(quadMesh);
      sceneRT?.dispose();
      bloomA?.dispose();
      bloomB?.dispose();
      sceneRT = null;
      bloomA = null;
      bloomB = null;
      rtW = 0;
      rtH = 0;
      rtType = null;
      useHalfFloat = null;
      fboChecked = false;
      quadGeo.dispose();
      brightMat.dispose();
      blurMat.dispose();
      compositeMat.dispose();
    },
  };
}
