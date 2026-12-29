/**
 * Feature #4: Procedural HDR Image-Based Lighting (IBL) via Three.js PMREMGenerator.
 *  - Sun disc direction matches MOOD_PRESETS[mood].sunDir exactly
 *  - Full 360° Night sodium horizon cylinder band (no N/S vs E/W reflection gaps)
 *  - Saves & restores MapLibre's active FRAMEBUFFER_BINDING, VIEWPORT, and SCISSOR_TEST around fromScene()
 *  - Pre-warm support eliminates frame-1 / mood-switch stalls
 */

import * as THREE from 'three';
import { MOOD_PRESETS, type ResolvedFxMood } from '../types/fx';

export interface IblController {
  getEnvMap: (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    mood: ResolvedFxMood,
  ) => THREE.Texture | null;
  prewarm: (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    moods: ResolvedFxMood[],
  ) => void;
  dispose: () => void;
}

function buildSkyScene(mood: ResolvedFxMood): THREE.Scene {
  const sky = new THREE.Scene();

  const configs: Record<
    ResolvedFxMood,
    {
      zenith: string;
      horizon: string;
      ground: string;
      sunColor: string;
      sunScale: number;
      sunMul: number;
      cloudColor: string;
      cloudMul: number;
    }
  > = {
    day: {
      zenith: '#1e5cb3',
      horizon: '#c8e4ff',
      ground: '#4a4338',
      sunColor: '#fff7e0',
      sunScale: 6.5,
      sunMul: 4.0,
      cloudColor: '#f8fbff',
      cloudMul: 1.45,
    },
    golden: {
      zenith: '#2b3a6e',
      horizon: '#ffb266',
      ground: '#2d222e',
      sunColor: '#ffd180',
      sunScale: 8.5,
      sunMul: 3.6,
      cloudColor: '#ffcf99',
      cloudMul: 1.25,
    },
    storm: {
      zenith: '#1c2a3f',
      horizon: '#5c728c',
      ground: '#161f2c',
      sunColor: '#9fb8d8',
      sunScale: 5.5,
      sunMul: 1.0,
      cloudColor: '#485d75',
      cloudMul: 0.55,
    },
    night: {
      zenith: '#030816',
      horizon: '#10244a',
      ground: '#050811',
      sunColor: '#8ab4ff',
      sunScale: 3.2,
      sunMul: 1.8,
      cloudColor: '#1f3a6b',
      cloudMul: 0.35,
    },
  };

  const cfg = configs[mood];
  const preset = MOOD_PRESETS[mood];

  const domeGeo = new THREE.SphereGeometry(50, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(cfg.zenith) },
      uHorizon: { value: new THREE.Color(cfg.horizon) },
      uGround: { value: new THREE.Color(cfg.ground) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col = y >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.55))
          : mix(uHorizon, uGround, pow(clamp(-y, 0.0, 1.0), 0.45));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  sky.add(new THREE.Mesh(domeGeo, domeMat));

  // Sun/moon disc aligned EXACTLY with MOOD_PRESETS[mood].sunDir
  const sunGeo = new THREE.SphereGeometry(cfg.sunScale, 16, 12);
  const sunMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.sunColor).multiplyScalar(cfg.sunMul),
  });
  const sun = new THREE.Mesh(sunGeo, sunMat);
  sun.position.set(preset.sunDir[0], preset.sunDir[1], preset.sunDir[2]).normalize().multiplyScalar(44);
  sky.add(sun);

  // Broad soft sky panels for automotive-grade specular ribbons on metallic roofs & clearcoat
  const panelGeo = new THREE.PlaneGeometry(36, 12);
  const panelMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.cloudColor).multiplyScalar(cfg.cloudMul),
    side: THREE.DoubleSide,
  });
  [
    [0, 30, 14, Math.PI * 0.35],
    [22, 22, -16, Math.PI * 0.42],
    [-22, 20, -10, Math.PI * 0.42],
  ].forEach(([px, py, pz, rx]) => {
    const p = new THREE.Mesh(panelGeo, panelMat);
    p.position.set(px, py, pz);
    p.rotation.x = rx;
    sky.add(p);
  });

  // Full 360° warm station/city sodium horizon cylinder at night (consistent reflections on ALL bearings!)
  if (mood === 'night') {
    const bandGeo = new THREE.CylinderGeometry(42, 42, 4.2, 24, 1, true);
    const bandMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f59e0b').multiplyScalar(0.65),
      side: THREE.BackSide,
    });
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = 2.0;
    sky.add(band);
  }

  return sky;
}

function canUseHalfFloatFbo(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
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

export function createEnvironmentIbl(renderer: THREE.WebGLRenderer): IblController {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cache = new Map<ResolvedFxMood, THREE.WebGLRenderTarget>();
  let supported: boolean | null = null;

  const disposeSkyScene = (s: THREE.Scene) => {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    s.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((mm) => mats.add(mm));
        else mats.add(m.material);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  };

  const generateWithGlRestore = (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    mood: ResolvedFxMood,
  ): THREE.Texture | null => {
    if (supported === null) supported = canUseHalfFloatFbo(gl);
    if (!supported || gl.isContextLost()) return null;

    let rt = cache.get(mood);
    if (rt) return rt.texture;

    // Save & restore MapLibre's active FBO, viewport, and scissor around PMREM generation!
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const prevVp = gl.getParameter(gl.VIEWPORT) as Int32Array;
    const prevScissor = gl.isEnabled(gl.SCISSOR_TEST);
    const prevScissorBox = prevScissor ? (gl.getParameter(gl.SCISSOR_BOX) as Int32Array) : null;
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    const sky = buildSkyScene(mood);
    try {
      renderer.resetState();
      rt = pmrem.fromScene(sky, 0.035);
      // Cap cache to 2 most recent moods (~12 MiB max instead of 24 MiB!)
      if (cache.size >= 2) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey) {
          cache.get(oldestKey)?.dispose();
          cache.delete(oldestKey);
        }
      }
      cache.set(mood, rt);
    } finally {
      disposeSkyScene(sky);
      renderer.resetState();
      gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
      gl.viewport(prevVp[0], prevVp[1], prevVp[2], prevVp[3]);
      if (prevScissorBox) {
        gl.scissor(prevScissorBox[0], prevScissorBox[1], prevScissorBox[2], prevScissorBox[3]);
      }
      if (prevScissor) gl.enable(gl.SCISSOR_TEST);
      else gl.disable(gl.SCISSOR_TEST);
      renderer.setClearColor(prevClearColor, prevClearAlpha);
    }
    return rt?.texture ?? null;
  };

  return {
    getEnvMap: generateWithGlRestore,
    prewarm(gl, moods) {
      moods.forEach((m) => {
        generateWithGlRestore(gl, m);
      });
    },
    dispose() {
      cache.forEach((rt) => rt.dispose());
      cache.clear();
      pmrem.dispose();
    },
  };
}
