/**
 * Feature #7: 100% Vertex-Driven GPU Particle System (Single Draw Call per Emitter).
 * ALL audit bugs fixed:
 *  - True camera distance `length(worldPos.xyz - uCamPos)` + `uFocalPx` (fixes bearing-dependent `-mvPos.z`!)
 *  - `premultipliedAlpha: true` on BOTH emitters + `alpha = 0.0` on HDR sparks (fixes 3.8× darkening & grey crush!)
 *  - Exact `uSparkOrigin` matching Vande Bharat (-4.04) vs WAP-7 (-3.04) pantograph collector bar!
 *  - Curved-track coach-segment trail array (`uTrailPos[8]`, `uTrailYaw[8]`) so dust/spray hugs curves & elevation!
 */

import * as THREE from 'three';

const MAX_TRAIL = 8;

export interface GpuParticlesController {
  group: THREE.Group;
  update: (opts: {
    timeSec: number;
    speedKmh: number;
    rainAmount: number;
    visible: boolean;
    locoPos: THREE.Vector3;
    locoYaw: number;
    sparkOrigin: THREE.Vector3;
    cameraPosENU: THREE.Vector3;
    focalPx: number;
    trailPositions: THREE.Vector3[];
    trailYaws: number[];
    trailCount: number;
  }) => void;
  dispose: () => void;
}

export function createGpuParticles(): GpuParticlesController {
  const group = new THREE.Group();
  group.frustumCulled = false;

  // ── 1. Curved-Rake Wheel-Rail Dust / Rain Spray Plume (360 GPU particles) ──
  const DUST_COUNT = 360;
  const dPos = new Float32Array(DUST_COUNT * 3);
  const dSeed = new Float32Array(DUST_COUNT * 4);
  for (let i = 0; i < DUST_COUNT; i++) {
    dSeed[i * 4] = (i * 0.6180339887) % 1; // golden-ratio phase
    dSeed[i * 4 + 1] = i % 2 === 0 ? -1 : 1; // side rail
    dSeed[i * 4 + 2] = ((i * 29) % 100) / 100; // coach index selector [0..1)
    dSeed[i * 4 + 3] = 0.65 + ((i * 47) % 100) / 150;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dSeed, 4));

  const trailPosArr = Array.from({ length: MAX_TRAIL }, () => new THREE.Vector3());
  const trailYawArr = new Array<number>(MAX_TRAIL).fill(0);

  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 0 },
      uRain: { value: 0 },
      uCamPos: { value: new THREE.Vector3(0, 40, -40) },
      uFocalPx: { value: 900 },
      uTrailPos: { value: trailPosArr },
      uTrailYaw: { value: trailYawArr },
      uTrailCount: { value: 1 },
    },
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uRain;
      uniform vec3 uCamPos;
      uniform float uFocalPx;
      uniform vec3 uTrailPos[${MAX_TRAIL}];
      uniform float uTrailYaw[${MAX_TRAIL}];
      uniform float uTrailCount;
      varying float vLife;
      varying float vRain;
      void main() {
        float lifeRate = 0.48 + uSpeed * 0.008;
        float life = fract(uTime * lifeRate * aSeed.w + aSeed.x);
        vLife = life;
        vRain = uRain;

        // Pick a real curved coach segment position & yaw along the rake (exact GLSL ES 1.0 constant loop!)
        int targetIdx = int(floor(aSeed.z * max(1.0, uTrailCount)));
        vec3 segPos = uTrailPos[0];
        float segYaw = uTrailYaw[0];
        for (int i = 0; i < ${MAX_TRAIL}; i++) {
          if (i == targetIdx) {
            segPos = uTrailPos[i];
            segYaw = uTrailYaw[i];
          }
        }

        // Local tangent (-Z trails backward along this coach's heading; spawn just outside body width!)
        float sy = sin(segYaw);
        float cy = cos(segYaw);
        float backM = life * (14.0 + uSpeed * 0.18);
        float sideM = aSeed.y * (1.58 + life * (2.3 + uRain * 2.0));
        float liftM = 0.2 + life * (1.3 + uRain * 1.8) + sin(life * 9.0 + aSeed.x * 6.283) * 0.15;

        vec3 worldP = segPos + vec3(
          cy * sideM - sy * backM,
          liftM,
          -sy * sideM - cy * backM
        );
        gl_Position = projectionMatrix * viewMatrix * vec4(worldP, 1.0);
        float dist = max(1.0, length(worldP - uCamPos));
        float sizeM = (mix(0.95, 1.9, uRain) + life * 2.2) * clamp(uSpeed / 55.0, 0.0, 1.25);
        gl_PointSize = clamp(sizeM * uFocalPx / dist, 1.0, 64.0);
      }
    `,
    fragmentShader: `
      varying float vLife;
      varying float vRain;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float soft = pow(max(1.0 - d * 2.0, 1e-5), 1.8);
        float fade = sin(vLife * 3.14159265) * (1.0 - vLife * 0.45);
        vec3 dryCol = vec3(0.76, 0.68, 0.56);
        vec3 sprayCol = vec3(0.82, 0.90, 0.98);
        vec3 col = mix(dryCol, sprayCol, vRain);
        float alpha = soft * fade * mix(0.28, 0.44, vRain);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 5;

  // ── 2. 25kV Pantograph Electric Arc Sparks (90 true additive HDR sparks!) ──
  const SPARK_COUNT = 90;
  const sPos = new Float32Array(SPARK_COUNT * 3);
  const sSeed = new Float32Array(SPARK_COUNT * 4);
  for (let i = 0; i < SPARK_COUNT; i++) {
    sSeed[i * 4] = (i * 0.754877) % 1;
    sSeed[i * 4 + 1] = (((i * 37) % 100) / 100) * 2 - 1;
    sSeed[i * 4 + 2] = (((i * 61) % 100) / 100) * 2 - 1;
    sSeed[i * 4 + 3] = 0.7 + ((i * 83) % 100) / 160;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 4));

  const sparkMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 0 },
      uRain: { value: 0 },
      uLocoPos: { value: new THREE.Vector3() },
      uLocoYaw: { value: 0 },
      uSparkOrigin: { value: new THREE.Vector3(0, 6.41, -3.04) },
      uCamPos: { value: new THREE.Vector3(0, 40, -40) },
      uFocalPx: { value: 900 },
    },
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uRain;
      uniform vec3 uLocoPos;
      uniform float uLocoYaw;
      uniform vec3 uSparkOrigin;
      uniform vec3 uCamPos;
      uniform float uFocalPx;
      varying float vAlpha;
      void main() {
        float burstFreq = 2.6 + uRain * 3.8;
        float burst = smoothstep(0.55 - uRain * 0.28, 0.92, sin(uTime * burstFreq + floor(aSeed.x * 5.0) * 2.1));
        float life = fract(uTime * (2.4 * aSeed.w) + aSeed.x);
        float lx = uSparkOrigin.x + aSeed.y * (0.35 + life * 2.2);
        float ly = uSparkOrigin.y - life * life * 2.3 + aSeed.z * 0.45 * life;
        float lz = uSparkOrigin.z - life * (3.8 + uSpeed * 0.08);

        float sy = sin(uLocoYaw);
        float cy = cos(uLocoYaw);
        vec3 worldP = uLocoPos + vec3(cy * lx + sy * lz, ly, -sy * lx + cy * lz);

        vAlpha = burst * (1.0 - life) * clamp(uSpeed / 25.0, 0.0, 1.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(worldP, 1.0);
        float dist = max(1.0, length(worldP - uCamPos));
        float sparkM = 0.28 + burst * 0.44;
        gl_PointSize = clamp(sparkM * uFocalPx / dist, 1.0, 28.0);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.01) discard;
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = pow(max(1.0 - d * 2.0, 1e-5), 2.4);
        // True additive HDR energy (>1.0) with alpha = 0.0 -> feeds HDR Bloom cleanly!
        vec3 col = mix(vec3(0.45, 0.95, 2.8), vec3(2.8, 3.0, 3.2), core);
        gl_FragColor = vec4(col * core * vAlpha, 0.0);
      }
    `,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  sparkPoints.renderOrder = 8;

  group.add(dustPoints, sparkPoints);

  return {
    group,
    update({
      timeSec,
      speedKmh,
      rainAmount,
      visible,
      locoPos,
      locoYaw,
      sparkOrigin,
      cameraPosENU,
      focalPx,
      trailPositions,
      trailYaws,
      trailCount,
    }) {
      const show = visible && speedKmh > 6;
      group.visible = show;
      if (!show) return;

      dustMat.uniforms.uTime.value = timeSec;
      dustMat.uniforms.uSpeed.value = speedKmh;
      dustMat.uniforms.uRain.value = rainAmount;
      dustMat.uniforms.uCamPos.value.copy(cameraPosENU);
      dustMat.uniforms.uFocalPx.value = focalPx;

      const count = Math.max(1, Math.min(MAX_TRAIL, trailCount));
      dustMat.uniforms.uTrailCount.value = count;
      for (let i = 0; i < count; i++) {
        trailPosArr[i].copy(trailPositions[i]);
        trailYawArr[i] = trailYaws[i];
      }

      sparkMat.uniforms.uTime.value = timeSec;
      sparkMat.uniforms.uSpeed.value = speedKmh;
      sparkMat.uniforms.uRain.value = rainAmount;
      sparkMat.uniforms.uLocoPos.value.copy(locoPos);
      sparkMat.uniforms.uLocoYaw.value = locoYaw;
      sparkMat.uniforms.uSparkOrigin.value.copy(sparkOrigin);
      sparkMat.uniforms.uCamPos.value.copy(cameraPosENU);
      sparkMat.uniforms.uFocalPx.value = focalPx;
    },
    dispose() {
      group.remove(dustPoints, sparkPoints);
      dustGeo.dispose();
      dustMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
    },
  };
}
