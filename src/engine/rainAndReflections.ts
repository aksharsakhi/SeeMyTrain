/**
 * Features #5 (Rain Shader) & #6 (Planar Reflections) + Ground Rain Splashes.
 * ALL audit bugs fixed:
 *  - Rain Shader: `premultipliedAlpha: true` + `alpha = 0.0` (fixes invisible a²*0.15!),
 *    world-unrotated per-drop wrapped advection (fixes 6.67s teleport & missing parallax!),
 *    uAmount drives density/speed/wind/length, exact diverging headlight `inCone`,
 *    camera-facing instanced ribbon quads (crisp on Retina/HiDPI!) + ground rain splashes!
 *  - Planar Reflections: FIXED Euler order `rotation.set(-Math.PI/2, locoYaw, 0, 'YXZ')`
 *    (was standing vertically at 90° bearings!), saves/restores MapLibre FBO/viewport/scissor/clearColor,
 *    disables `shadowMap.autoUpdate` during reflection pass, mirrors across `reflY = plane.y`,
 *    true Schlick Fresnel via `uCamPos`, aspect-preserving HalfFloat RT, isotropic ripples,
 *    `premultipliedAlpha: true`, wider 36×420m corridor plane covering full 12-coach rake!
 */

import * as THREE from 'three';

export interface RainAndReflectionsController {
  rainGroup: THREE.Group;
  reflectionPlane: THREE.Mesh;
  updateRain: (opts: {
    timeSec: number;
    amount: number;
    visible: boolean;
    locoPos: THREE.Vector3;
    locoYaw: number;
    speedMps: number;
    worldOffsetX: number;
    worldOffsetZ: number;
    headlightIntensity: number;
    cameraPosENU: THREE.Vector3;
  }) => void;
  updateReflectionUniforms: (opts: {
    timeSec: number;
    wetness: number;
    rainAmount: number;
    locoPos: THREE.Vector3;
    locoYaw: number;
    visible: boolean;
    cameraPosENU: THREE.Vector3;
  }) => void;
  renderReflectionPass: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    mirrorGroup: THREE.Group,
    hideDuringReflect: THREE.Object3D[],
    width: number,
    height: number,
  ) => void;
  dispose: () => void;
}

function hashFloat(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function detectHalfFloat(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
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
}

export function createRainAndReflections(): RainAndReflectionsController {
  // ── 1. Volumetric Camera-Facing Instanced Rain Streaks (Feature #5) ──
  const rainGroup = new THREE.Group();
  rainGroup.frustumCulled = false;

  const DROP_COUNT = 1600;
  const baseQuad = new THREE.PlaneGeometry(1, 1);
  const rainGeo = new THREE.InstancedBufferGeometry();
  rainGeo.index = baseQuad.index;
  rainGeo.attributes.position = baseQuad.attributes.position;
  rainGeo.attributes.uv = baseQuad.attributes.uv;
  baseQuad.dispose();

  const aDrop = new Float32Array(DROP_COUNT * 4); // x, y, z, seed
  const aRand = new Float32Array(DROP_COUNT * 2); // lenScale, speedScale
  for (let i = 0; i < DROP_COUNT; i++) {
    aDrop[i * 4] = (hashFloat(i * 1.13 + 3.7) - 0.5) * 160;
    aDrop[i * 4 + 1] = hashFloat(i * 2.41 + 9.2) * 58;
    aDrop[i * 4 + 2] = (hashFloat(i * 3.77 + 1.5) - 0.5) * 240;
    aDrop[i * 4 + 3] = hashFloat(i * 5.09 + 7.1);
    aRand[i * 2] = 0.72 + hashFloat(i * 6.31 + 2.2) * 0.65;
    aRand[i * 2 + 1] = 0.8 + hashFloat(i * 7.83 + 4.9) * 0.45;
  }
  rainGeo.setAttribute('aDrop', new THREE.InstancedBufferAttribute(aDrop, 4));
  rainGeo.setAttribute('aRand', new THREE.InstancedBufferAttribute(aRand, 2));
  rainGeo.instanceCount = DROP_COUNT;

  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uHeadlight: { value: 1 },
      uLocoYaw: { value: 0 },
      uSpeedMps: { value: 0 },
      uWorldOffset: { value: new THREE.Vector2(0, 0) },
      uCamPos: { value: new THREE.Vector3(0, 40, -40) },
    },
    vertexShader: `
      attribute vec4 aDrop;
      attribute vec2 aRand;
      uniform float uTime;
      uniform float uAmount;
      uniform float uLocoYaw;
      uniform float uSpeedMps;
      uniform vec2 uWorldOffset;
      uniform vec3 uCamPos;
      varying vec2 vUv;
      varying float vLit;
      varying float vFade;
      void main() {
        vUv = uv;
        if (aDrop.w > uAmount) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec3 box = vec3(180.0, 58.0, 240.0);
        float fallSpeed = mix(28.0, 48.0, uAmount) * aRand.y;
        float windScale = mix(0.45, 1.35, uAmount);
        vec3 windVel = vec3(5.5 * windScale, -fallSpeed, -3.5 * windScale);

        vec3 base = vec3(
          aDrop.x + windVel.x * uTime - uWorldOffset.x,
          aDrop.y + windVel.y * uTime + aDrop.w * box.y,
          aDrop.z + windVel.z * uTime - uWorldOffset.y
        );
        vec3 wrapped = mod(base + box * 0.5, box) - box * 0.5;
        wrapped.y = mod(base.y, box.y);

        float sy = sin(uLocoYaw);
        float cy = cos(uLocoYaw);
        vec3 trainVel = vec3(sy * uSpeedMps, 0.0, cy * uSpeedMps);
        vec3 relDir = normalize(windVel - trainVel);
        float streakLen = mix(2.4, 4.8, uAmount) * aRand.x + uSpeedMps * 0.065;
        float streakW = 0.095 + uAmount * 0.04;

        // World-space drop position via modelMatrix (matches uCamPos in originMc ENU!)
        vec3 worldCenter = (modelMatrix * vec4(wrapped, 1.0)).xyz;
        vec3 toCam = uCamPos - worldCenter;
        float camLen = max(0.05, length(toCam));
        vec3 side = normalize(cross(relDir, toCam / camLen) + vec3(0.0001));
        vec3 localP = wrapped + side * (position.x * streakW) + relDir * (position.y * streakLen);

        // Headlight cone illumination in loco-local space (+Z forward, matches volumetricLight.ts!)
        vec3 locoP = vec3(cy * wrapped.x - sy * wrapped.z, wrapped.y, sy * wrapped.x + cy * wrapped.z);
        float zDist = locoP.z - 10.3;
        float t = clamp(zDist / 42.0, 0.0, 1.0);
        float coneR = mix(1.0, 6.2, t);
        float radial = length(vec2(locoP.x, locoP.y - 1.85));
        vLit = smoothstep(0.0, 2.5, zDist)
             * (1.0 - smoothstep(32.0, 42.0, zDist))
             * (1.0 - smoothstep(coneR * 0.25, coneR * 1.15, radial));

        float distXZ = 1.0 - smoothstep(20.0, 118.0, length(wrapped.xz));
        float distY = smoothstep(0.0, 2.8, wrapped.y) * (1.0 - smoothstep(box.y - 6.0, box.y, wrapped.y));
        vFade = distXZ * distY;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(localP, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uAmount;
      uniform float uHeadlight;
      varying vec2 vUv;
      varying float vLit;
      varying float vFade;
      void main() {
        float u = (vUv.x - 0.5) * 3.0;
        float across = exp(-(u * u));
        float along = mix(0.18, 1.0, 1.0 - vUv.y);
        // Additive illumination: turning headlight OFF never cuts a dark void into rain!
        vec3 skyRain = vec3(0.68, 0.84, 1.0) * 0.45;
        vec3 litRain = vec3(1.8, 1.7, 1.35) * (uHeadlight * vLit * 0.82);
        float a = across * along * vFade * uAmount;
        gl_FragColor = vec4((skyRain + litRain) * a, 0.0);
      }
    `,
  });
  const rainMesh = new THREE.Mesh(rainGeo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.renderOrder = 7;
  rainGroup.add(rainMesh);

  // ── 1b. Ground Rain Splash Rings (single instanced draw call!) ──
  const SPLASH_COUNT = 320;
  const sBase = new THREE.PlaneGeometry(1, 1);
  sBase.rotateX(-Math.PI / 2);
  const splashGeo = new THREE.InstancedBufferGeometry();
  splashGeo.index = sBase.index;
  splashGeo.attributes.position = sBase.attributes.position;
  splashGeo.attributes.uv = sBase.attributes.uv;
  sBase.dispose();
  const aSplash = new Float32Array(SPLASH_COUNT * 4);
  for (let i = 0; i < SPLASH_COUNT; i++) {
    aSplash[i * 4] = (hashFloat(i * 4.17 + 2.3) - 0.5) * 90;
    aSplash[i * 4 + 1] = -0.18; // Relative to loco (+0.22m railhead) -> sits right at ground + 0.04m!
    aSplash[i * 4 + 2] = (hashFloat(i * 2.91 + 8.1) - 0.5) * 200;
    aSplash[i * 4 + 3] = hashFloat(i * 6.77 + 1.4);
  }
  splashGeo.setAttribute('aSplash', new THREE.InstancedBufferAttribute(aSplash, 4));
  splashGeo.instanceCount = SPLASH_COUNT;

  const splashMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uHeadlight: { value: 1 },
      uLocoYaw: { value: 0 },
      uWorldOffset: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: `
      attribute vec4 aSplash;
      uniform float uTime;
      uniform float uAmount;
      uniform float uLocoYaw;
      uniform vec2 uWorldOffset;
      varying vec2 vUv;
      varying float vPhase;
      varying float vLit;
      void main() {
        vUv = uv;
        float phase = fract(uTime * (1.7 + aSplash.w * 1.1) + aSplash.w * 6.283);
        vPhase = phase;
        vec2 box = vec2(90.0, 200.0);
        vec2 wrapped = mod(aSplash.xz - uWorldOffset + box * 0.5, box) - box * 0.5;
        float size = (0.35 + phase * 1.15) * (0.7 + 0.3 * uAmount);
        vec3 p = vec3(wrapped.x, aSplash.y, wrapped.y) + position * size;

        // Diverging headlight pool test in loco-local space (+Z forward past nose 10.3m!)
        float sy = sin(uLocoYaw);
        float cy = cos(uLocoYaw);
        vec2 locoXZ = vec2(cy * wrapped.x - sy * wrapped.y, sy * wrapped.x + cy * wrapped.y);
        float zDist = locoXZ.y - 10.3;
        float t = clamp(zDist / 40.0, 0.0, 1.0);
        float halfW = mix(1.8, 7.0, t);
        vLit = smoothstep(0.0, 2.5, zDist)
             * (1.0 - smoothstep(32.0, 42.0, zDist))
             * (1.0 - smoothstep(halfW * 0.25, halfW, abs(locoXZ.x)));

        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uAmount;
      uniform float uHeadlight;
      varying vec2 vUv;
      varying float vPhase;
      varying float vLit;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float ring = (1.0 - smoothstep(0.0, 0.18, abs(d - vPhase * 0.92))) * (1.0 - vPhase);
        vec3 sky = vec3(0.5, 0.7, 0.92) * 0.2;
        vec3 lit = vec3(1.2, 1.15, 0.9) * (uHeadlight * vLit * 0.45);
        gl_FragColor = vec4((sky + lit) * ring * uAmount, 0.0);
      }
    `,
  });
  const splashMesh = new THREE.Mesh(splashGeo, splashMat);
  splashMesh.frustumCulled = false;
  splashMesh.renderOrder = 5;
  rainGroup.add(splashMesh);

  // ── 2. True Mirrored Planar Reflections + Isotropic Rain Ripples (Feature #6) ──
  let reflectRT: THREE.WebGLRenderTarget | null = null;
  let reflectW = 0;
  let reflectH = 0;
  let useHalfFloat: boolean | null = null;
  const savedClearColor = new THREE.Color();

  const ensureReflectRT = (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    w: number,
    h: number,
  ) => {
    // Aspect-preserving half-res target capped at 512px max dimension
    const scale = Math.min(0.5, 512 / Math.max(1, w, h));
    const tw = Math.max(64, Math.floor(w * scale));
    const th = Math.max(64, Math.floor(h * scale));
    if (reflectRT && reflectW === tw && reflectH === th) return reflectRT;
    reflectRT?.dispose();
    if (useHalfFloat === null) useHalfFloat = detectHalfFloat(gl);
    reflectRT = new THREE.WebGLRenderTarget(tw, th, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    reflectRT.texture.colorSpace = THREE.NoColorSpace;
    reflectW = tw;
    reflectH = th;
    return reflectRT;
  };

  // Wider & longer plane covering full 12-coach rake (~307m) + slight curve margin
  const reflGeo = new THREE.PlaneGeometry(36, 420, 1, 1);
  const reflMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      tReflect: { value: null },
      uTime: { value: 0 },
      uWetness: { value: 0.45 },
      uRain: { value: 0 },
      uCamPos: { value: new THREE.Vector3(0, 40, -40) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec4 vClip;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vClip = projectionMatrix * viewMatrix * wp;
        gl_Position = vClip;
      }
    `,
    fragmentShader: `
      uniform sampler2D tReflect;
      uniform float uTime;
      uniform float uWetness;
      uniform float uRain;
      uniform vec3 uCamPos;
      varying vec2 vUv;
      varying vec4 vClip;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      // Isotropic expanding concentric rain ripples in meter-space (no 2:1 stretch!)
      vec2 rippleDistort(vec2 worldXZ, float t) {
        vec2 total = vec2(0.0);
        for (int i = 0; i < 2; i++) {
          float cellScale = i == 0 ? 0.5 : 0.85;
          vec2 cell = floor(worldXZ * cellScale);
          vec2 local = fract(worldXZ * cellScale) - 0.5;
          float rnd = hash21(cell + float(i) * 19.3);
          float phase = fract(t * (0.9 + rnd * 0.6) + rnd * 6.283);
          float d = length(local);
          float ring = (1.0 - smoothstep(0.0, 0.08, abs(d - phase * 0.46))) * (1.0 - phase);
          total += normalize(local + vec2(0.0001)) * ring;
        }
        return total;
      }

      void main() {
        vec2 screenUv = (vClip.xy / max(0.0001, vClip.w)) * 0.5 + 0.5;
        vec2 rip = uRain > 0.02 ? rippleDistort(vWorldPos.xz, uTime) * (0.005 + uRain * 0.009) : vec2(0.0);
        vec2 sampleUv = clamp(screenUv + rip, vec2(0.002), vec2(0.998));

        vec4 refl = texture2D(tReflect, sampleUv);

        // True Schlick Fresnel grazing-angle falloff using exact ENU eye position
        vec3 V = normalize(uCamPos - vWorldPos);
        float ndotv = clamp(abs(V.y), 0.0, 1.0);
        float f0 = mix(0.03, 0.08, uWetness);
        float f1 = 1.0 - ndotv;
        float fresnel = f0 + (1.0 - f0) * (f1 * f1 * f1 * f1);

        float edgeX = smoothstep(0.0, 0.3, vUv.x) * (1.0 - smoothstep(0.7, 1.0, vUv.x));
        float edgeZ = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float puddle = 0.68 + 0.32 * sin(vUv.y * 42.0 + sin(vUv.x * 12.0) * 1.4);
        float mask = edgeX * edgeZ * mix(puddle, 1.0, uRain);

        float reflEnergy = max(refl.a, clamp(dot(refl.rgb, vec3(0.333)) * 0.45, 0.0, 1.0));
        float rippleHighlight = length(rip) * 18.0 * uRain;
        vec3 reflCol = refl.rgb * (0.95 + uWetness * 0.58) + vec3(0.45, 0.68, 0.96) * rippleHighlight;
        float alpha = reflEnergy * mask * mix(0.22, 0.95, fresnel) * (0.4 + uWetness * 0.58);
        float wetStrip = mask * uRain * 0.08;

        // Ensure premultiplied RGB never exceeds finalA when alpha==0
        vec3 finalRgb = reflCol * alpha + vec3(0.16, 0.25, 0.42) * (wetStrip * 0.6);
        float finalA = clamp(alpha + wetStrip * 0.6, 0.0, 0.78);
        if (finalA < 0.005 && dot(finalRgb, finalRgb) < 0.0004) discard;
        gl_FragColor = vec4(finalRgb, finalA);
      }
    `,
  });

  const reflectionPlane = new THREE.Mesh(reflGeo, reflMat);
  reflectionPlane.rotation.set(-Math.PI / 2, 0, 0, 'YXZ');
  reflectionPlane.position.set(0, 0.03, -120);
  reflectionPlane.renderOrder = 1;
  reflectionPlane.frustumCulled = false;

  return {
    rainGroup,
    reflectionPlane,
    updateRain({
      timeSec,
      amount,
      visible,
      locoPos,
      locoYaw,
      speedMps,
      worldOffsetX,
      worldOffsetZ,
      headlightIntensity,
      cameraPosENU,
    }) {
      rainGroup.visible = visible && amount > 0.01;
      if (!rainGroup.visible) return;
      // Keep rain volume unrotated in world ENU so wind & parallax stay world-accurate!
      rainGroup.position.copy(locoPos);
      rainGroup.rotation.set(0, 0, 0);
      rainMat.uniforms.uTime.value = timeSec;
      rainMat.uniforms.uAmount.value = amount;
      rainMat.uniforms.uHeadlight.value = headlightIntensity;
      rainMat.uniforms.uLocoYaw.value = locoYaw;
      rainMat.uniforms.uSpeedMps.value = speedMps;
      rainMat.uniforms.uWorldOffset.value.set(worldOffsetX, worldOffsetZ);
      rainMat.uniforms.uCamPos.value.copy(cameraPosENU);

      splashMat.uniforms.uTime.value = timeSec;
      splashMat.uniforms.uAmount.value = amount;
      splashMat.uniforms.uHeadlight.value = headlightIntensity;
      splashMat.uniforms.uLocoYaw.value = locoYaw;
      splashMat.uniforms.uWorldOffset.value.set(worldOffsetX, worldOffsetZ);
    },
    updateReflectionUniforms({ timeSec, wetness, rainAmount, locoPos, locoYaw, visible, cameraPosENU }) {
      reflectionPlane.visible = visible && wetness > 0.04;
      if (!reflectionPlane.visible) return;
      const backX = -Math.sin(locoYaw) * 120;
      const backZ = -Math.cos(locoYaw) * 120;
      reflectionPlane.position.set(locoPos.x + backX, locoPos.y + 0.03, locoPos.z + backZ);
      // FIXED Euler order 'YXZ': keeps plane perfectly FLAT at ALL compass bearings!
      reflectionPlane.rotation.set(-Math.PI / 2, locoYaw, 0, 'YXZ');
      reflMat.uniforms.uTime.value = timeSec;
      reflMat.uniforms.uWetness.value = wetness;
      reflMat.uniforms.uRain.value = rainAmount;
      reflMat.uniforms.uCamPos.value.copy(cameraPosENU);
    },
    renderReflectionPass(renderer, scene, camera, mirrorGroup, hideDuringReflect, width, height) {
      if (!reflectionPlane.visible) return;
      const gl = renderer.getContext();
      if (gl.isContextLost()) return;
      const rt = ensureReflectRT(gl, width, height);

      const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      const prevVp = gl.getParameter(gl.VIEWPORT) as Int32Array;
      const prevScissor = gl.isEnabled(gl.SCISSOR_TEST);
      const prevScissorBox = prevScissor ? (gl.getParameter(gl.SCISSOR_BOX) as Int32Array) : null;
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.getClearColor(savedClearColor);
      const prevClearAlpha = renderer.getClearAlpha();
      const prevTarget = renderer.getRenderTarget();
      const prevPlaneVis = reflectionPlane.visible;
      const prevScaleY = mirrorGroup.scale.y;
      const prevPosY = mirrorGroup.position.y;
      const savedVis = hideDuringReflect.map((o) => o.visible);

      try {
        hideDuringReflect.forEach((o) => {
          o.visible = false;
        });
        reflectionPlane.visible = false;
        // Mirror accurately across horizontal plane y = reflectionPlane.position.y!
        const reflY = reflectionPlane.position.y;
        mirrorGroup.position.y = 2 * reflY - prevPosY;
        mirrorGroup.scale.y = -Math.abs(prevScaleY);
        mirrorGroup.updateMatrixWorld(true);

        renderer.shadowMap.autoUpdate = false; // Never overwrite shadow map with upside-down rake!
        if (prevScissor) gl.disable(gl.SCISSOR_TEST);
        renderer.resetState();
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);
      } finally {
        mirrorGroup.position.y = prevPosY;
        mirrorGroup.scale.y = prevScaleY;
        mirrorGroup.updateMatrixWorld(true);
        reflectionPlane.visible = prevPlaneVis;
        hideDuringReflect.forEach((o, i) => {
          o.visible = savedVis[i];
        });
        renderer.setRenderTarget(prevTarget);
        renderer.resetState();
        if (prevTarget === null) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
          gl.viewport(prevVp[0], prevVp[1], prevVp[2], prevVp[3]);
        }
        if (prevScissorBox) {
          gl.scissor(prevScissorBox[0], prevScissorBox[1], prevScissorBox[2], prevScissorBox[3]);
        }
        if (prevScissor) gl.enable(gl.SCISSOR_TEST);
        else gl.disable(gl.SCISSOR_TEST);
        renderer.setClearColor(savedClearColor, prevClearAlpha);
        renderer.shadowMap.autoUpdate = prevShadowAuto;
      }
      reflMat.uniforms.tReflect.value = rt.texture;
    },
    dispose() {
      rainGeo.dispose();
      rainMat.dispose();
      splashGeo.dispose();
      splashMat.dispose();
      reflGeo.dispose();
      reflMat.dispose();
      reflMat.uniforms.tReflect.value = null;
      reflectRT?.dispose();
      reflectRT = null;
      useHalfFloat = null;
    },
  };
}
