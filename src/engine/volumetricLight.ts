/**
 * Feature #10: Volumetric Light Shaft Shader (GLSL).
 * ALL audit bugs fixed:
 *  - Uses TRUE ENU camera eye (`uCameraPos` from projectionMatrixInverse) instead of broken `-mv.xyz`!
 *  - Uses `premultipliedAlpha: true` + `alpha = 0.0` so AdditiveBlending writes true linear HDR energy!
 *  - Fixed inverted ground illumination pool UV (`y = 1.0 - vUv.y`)!
 *  - Open `CylinderGeometry` avoids pinched cone-apex normal singularities!
 *  - Periodic modulo noise eliminates the `u=0/1` seam!
 *  - Separate twin ditch-lamp shafts for WAP-7 / conventional locos + rear crimson tail volumetric glow!
 */

import * as THREE from 'three';

export interface VolumetricHeadlight {
  group: THREE.Group;
  update: (
    timeSec: number,
    intensity: number,
    rainAmount: number,
    visible: boolean,
    cameraPosENU: THREE.Vector3,
  ) => void;
  dispose: () => void;
}

export interface VolumetricTailGlow {
  group: THREE.Group;
  update: (
    timeSec: number,
    intensity: number,
    rainAmount: number,
    visible: boolean,
    cameraPosENU: THREE.Vector3,
  ) => void;
  dispose: () => void;
}

function makeShaftMaterial(
  uniforms: Record<string, THREE.IUniform>,
  energyGain: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...uniforms,
      uGain: { value: energyGain },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uRain;
      uniform float uGain;
      uniform vec3 uColor;
      uniform vec3 uCameraPos;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(uCameraPos - vWorldPos);
        // True view-angle Fresnel edge fade (zero hard polygon silhouettes from ANY angle!)
        float fresnel = pow(abs(dot(N, V)) + 1e-5, 2.0);

        // Open CylinderGeometry UV.y = 1 at narrow lamp end, 0 at far wide end after rotateX(-PI/2)
        float dist = clamp(1.0 - vUv.y, 0.0, 1.0);
        float longitudinal = smoothstep(0.0, 0.06, dist) * pow(max(1.0 - dist, 1e-5), 1.75);

        // Periodic modulo wraps eliminate u=0/1 seam cleanly
        float n1 = hash21(vec2(mod(floor(vUv.x * 26.0), 26.0), floor(dist * 32.0 - uTime * (1.8 + uRain * 7.5))));
        float n2 = hash21(vec2(mod(floor(vUv.x * 14.0 + uTime * 0.4), 14.0), floor(dist * 16.0 - uTime * 0.9)));
        float scatter = 0.8 + 0.2 * n2 + uRain * (n1 * 0.52);

        float energy = fresnel * longitudinal * scatter * uIntensity * uGain * (0.22 + uRain * 0.22);
        gl_FragColor = vec4(uColor * energy, 0.0);
      }
    `,
  });
}

export function createVolumetricHeadlight(
  isBullet: boolean,
  locoLen: number,
): VolumetricHeadlight {
  const group = new THREE.Group();
  const shared = {
    uTime: { value: 0 },
    uIntensity: { value: 1.0 },
    uRain: { value: 0.0 },
    uColor: { value: new THREE.Color(isBullet ? '#e8f4ff' : '#fff1b5') },
    uCameraPos: { value: new THREE.Vector3(0, 40, -40) },
  };

  const outerMat = makeShaftMaterial(shared, 0.95);
  const innerMat = makeShaftMaterial(shared, 1.15);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [outerMat, innerMat];

  // Wide atmospheric shaft (open cylinder avoids apex normal singularity!)
  const mainGeo = new THREE.CylinderGeometry(0.45, isBullet ? 6.2 : 5.4, 42, 24, 1, true);
  mainGeo.rotateX(-Math.PI / 2);
  geos.push(mainGeo);
  const mainCone = new THREE.Mesh(mainGeo, outerMat);
  mainCone.position.set(0, isBullet ? 1.92 : 2.9, locoLen / 2 + 21.1);
  group.add(mainCone);

  if (isBullet) {
    // Distinct twin LED headlamp inner shafts
    const innerGeo = new THREE.CylinderGeometry(0.22, 1.25, 34, 16, 1, true);
    innerGeo.rotateX(-Math.PI / 2);
    geos.push(innerGeo);
    [-0.96, 0.96].forEach((ox) => {
      const inner = new THREE.Mesh(innerGeo, innerMat);
      inner.position.set(ox, 1.92, locoLen / 2 + 17.0);
      group.add(inner);
    });
  } else {
    // Conventional WAP-7 triangle: top high beam + twin lower ditch lamps!
    const topGeo = new THREE.CylinderGeometry(0.24, 1.8, 36, 16, 1, true);
    topGeo.rotateX(-Math.PI / 2);
    const ditchGeo = new THREE.CylinderGeometry(0.16, 1.05, 24, 12, 1, true);
    ditchGeo.rotateX(-Math.PI / 2);
    geos.push(topGeo, ditchGeo);

    const topCone = new THREE.Mesh(topGeo, innerMat);
    topCone.position.set(0, 3.88, locoLen / 2 + 18.0);
    group.add(topCone);

    [-1.05, 1.05].forEach((ox) => {
      const dc = new THREE.Mesh(ditchGeo, innerMat);
      dc.position.set(ox, 1.72, locoLen / 2 + 12.1);
      group.add(dc);
    });
  }

  // Forward ground illumination pool decal (FIXED UV: y = 1.0 - vUv.y -> 0 at nose, 1 far ahead!)
  const poolGeo = new THREE.PlaneGeometry(14, 40);
  geos.push(poolGeo);
  const poolMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: shared.uIntensity,
      uRain: shared.uRain,
      uColor: shared.uColor,
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      uniform float uRain;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float y = 1.0 - vUv.y; // 0 = near nose (-Z), 1 = far ahead (+Z)
        float spread = mix(0.24, 0.95, y);
        float hx = x / spread;
        float horiz = exp(-(hx * hx) * 2.2);
        float fwd = smoothstep(0.0, 0.1, y) * pow(max(1.0 - y, 1e-5), 1.55);
        float a = horiz * fwd * uIntensity * (0.28 + uRain * 0.24);
        gl_FragColor = vec4(uColor * a, 0.0);
      }
    `,
  });
  mats.push(poolMat);
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.rotation.x = -Math.PI / 2;
  // Local to unit (already elevated by +RAILHEAD_ELEV_M = 0.22m), so y=0.02 puts it 2cm above railhead!
  pool.position.set(0, 0.02, locoLen / 2 + 20.5);
  group.add(pool);
  group.renderOrder = 6;
  group.traverse((o) => { o.renderOrder = 6; });

  group.frustumCulled = false;

  return {
    group,
    update(timeSec, intensity, rainAmount, visible, cameraPosENU) {
      group.visible = visible && intensity > 0.01;
      if (!group.visible) return;
      shared.uTime.value = timeSec;
      shared.uIntensity.value = intensity;
      shared.uRain.value = rainAmount;
      shared.uCameraPos.value.copy(cameraPosENU);
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

/** Rear-facing crimson volumetric tail-lamp halo + ground glow decal */
export function createVolumetricTailGlow(coachLen: number): VolumetricTailGlow {
  const group = new THREE.Group();
  const shared = {
    uTime: { value: 0 },
    uIntensity: { value: 1.0 },
    uRain: { value: 0.0 },
    uColor: { value: new THREE.Color('#ff2424') },
    uCameraPos: { value: new THREE.Vector3(0, 40, -40) },
  };
  const tailMat = makeShaftMaterial(shared, 0.9);
  const coneGeo = new THREE.CylinderGeometry(0.18, 2.8, 12, 16, 1, true);
  coneGeo.rotateX(Math.PI / 2); // wide end points BACKWARD (-Z)
  const cone = new THREE.Mesh(coneGeo, tailMat);
  cone.position.set(0, 2.2, -coachLen / 2 - 6.2);
  group.add(cone);

  const poolGeo = new THREE.PlaneGeometry(5.5, 11);
  const poolMat = new THREE.ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: shared.uIntensity,
      uColor: shared.uColor,
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        // FIXED UV: after rotateX(-PI/2), vUv.y=0 is near coach (+Z local), vUv.y=1 is far behind (-Z local)
        float y = 1.0 - vUv.y;
        float spread = mix(0.9, 0.25, y);
        float hx = x / spread;
        float horiz = exp(-(hx * hx) * 2.2);
        float back = (1.0 - smoothstep(0.85, 1.0, y)) * pow(max(y, 1e-5), 1.4);
        float a = horiz * back * uIntensity * 0.28;
        gl_FragColor = vec4(uColor * a, 0.0);
      }
    `,
  });
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, 0.02, -coachLen / 2 - 5.6);
  group.add(pool);
  group.renderOrder = 6;
  group.traverse((o) => { o.renderOrder = 6; });

  group.frustumCulled = false;

  return {
    group,
    update(timeSec, intensity, rainAmount, visible, cameraPosENU) {
      group.visible = visible && intensity > 0.01;
      if (!group.visible) return;
      shared.uTime.value = timeSec;
      shared.uIntensity.value = intensity;
      shared.uRain.value = rainAmount;
      shared.uCameraPos.value.copy(cameraPosENU);
    },
    dispose() {
      coneGeo.dispose();
      poolGeo.dispose();
      tailMat.dispose();
      poolMat.dispose();
    },
  };
}
