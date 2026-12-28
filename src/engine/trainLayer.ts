/**
 * High-craft Three.js CustomLayerInterface snapped onto REAL MapLibre GL 3D terrain & curved tracks.
 *
 * Uses the textbook camera-relative 1:1 metric scene frame so Three.js lighting, normals,
 * depth precision, and culling work flawlessly with ZERO FP32 underflow or matrixWorld traps:
 *   Scene origin (0,0,0) = Locomotive's exact Mercator GPS position + terrain elevation.
 *   Scene axes (right-handed, det = +s³):
 *     +X = East   (meters)
 *     +Y = Up     (meters)
 *     +Z = North  (meters)
 *   Each train unit points forward along local +Z, so compass bearing θ maps simply to:
 *     unit.rotation.y = +(θ * Math.PI) / 180   (0° = North/+Z, 90° = East/+X)
 */

import maplibregl, { type CustomLayerInterface, type CustomRenderMethodInput } from 'maplibre-gl';
import * as THREE from 'three';
import type { TrainClassGroup } from '../types/railway';
import {
  createCoachTexture,
  createGroundShadowTexture,
  createLocoTexture,
  getTrainLivery,
} from './trainTextures';
import type { TrackPose } from '../utils/geoTrack';

export const LOCO_LENGTH_M = 20.5;
export const COACH_LENGTH_M = 23.2;
export const COUPLER_GAP_M = 0.7;

const BOGIE_MAT = new THREE.MeshLambertMaterial({
  color: '#1e293b',
  side: THREE.DoubleSide,
});

const WHEEL_MAT = new THREE.MeshLambertMaterial({
  color: '#cbd5e1',
  side: THREE.DoubleSide,
});

const GLASS_MAT = new THREE.MeshBasicMaterial({
  color: '#0c1b33',
  side: THREE.DoubleSide,
});

const METAL_MAT = new THREE.MeshLambertMaterial({
  color: '#64748b',
  side: THREE.DoubleSide,
});

function disableFrustumCulling(root: THREE.Object3D) {
  root.traverse((obj) => {
    obj.frustumCulled = false;
  });
}

function createCurvedRoofGeometry(width: number, length: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = width / 2;
  shape.moveTo(-hw, 0);
  shape.quadraticCurveTo(0, 0.58, hw, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.translate(0, 0, -length / 2);
  return geo;
}

function addBogie(parent: THREE.Group, zOffset: number) {
  const bg = new THREE.Group();
  bg.position.set(0, 0.55, zOffset);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.44, 3.25), BOGIE_MAT);
  bg.add(frame);

  const wheelGeo = new THREE.CylinderGeometry(0.47, 0.47, 0.18, 14);
  wheelGeo.rotateZ(Math.PI / 2);

  [-1.06, 1.06].forEach((wz) => {
    [-0.86, 0.86].forEach((wx) => {
      const w = new THREE.Mesh(wheelGeo, WHEEL_MAT);
      w.position.set(wx, -0.08, wz);
      bg.add(w);
    });
  });

  parent.add(bg);
}

function addPantograph(parent: THREE.Group, yBase: number, zOffset: number) {
  const p = new THREE.Group();
  p.position.set(0, yBase, zOffset);
  const copper = new THREE.MeshBasicMaterial({
    color: '#ea580c',
    side: THREE.DoubleSide,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.18, 1.55), METAL_MAT);
  p.add(base);

  const a1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 8), copper);
  a1.position.set(0, 0.6, -0.35);
  a1.rotation.x = 0.65;
  const a2 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.5, 8), copper);
  a2.position.set(0, 1.44, -0.32);
  a2.rotation.x = -0.68;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.09, 0.28), METAL_MAT);
  bar.position.set(0, 1.94, 0.16);
  p.add(a1, a2, bar);
  parent.add(p);
}

function buildLocoUnit(
  category: TrainClassGroup,
  trainNo: string,
  shadowTex: THREE.CanvasTexture,
): { group: THREE.Group; disposables: THREE.Texture[] } {
  const group = new THREE.Group();
  const liv = getTrainLivery(category);
  const w = 3.28;
  const h = 2.95;
  const centerY = 2.52;

  // Grounded soft contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 3.2, LOCO_LENGTH_M + 5.5),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.06;
  group.add(shadow);

  const sideTex = createLocoTexture(category, trainNo);
  const sideMat = new THREE.MeshBasicMaterial({
    map: sideTex,
    side: THREE.DoubleSide,
  });
  const frontMat = new THREE.MeshBasicMaterial({
    color: liv.locoBodyHex,
    side: THREE.DoubleSide,
  });
  const roofMat = new THREE.MeshBasicMaterial({
    color: liv.roofHex,
    side: THREE.DoubleSide,
  });

  const bodyLen = liv.isBullet ? LOCO_LENGTH_M - 4.4 : LOCO_LENGTH_M;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, bodyLen),
    [sideMat, sideMat, roofMat, BOGIE_MAT, frontMat, frontMat],
  );
  body.position.set(0, centerY, liv.isBullet ? -2.2 : 0);
  group.add(body);

  // Smooth curved roof crown
  const roof = new THREE.Mesh(createCurvedRoofGeometry(w, bodyLen), roofMat);
  roof.position.set(0, centerY + h / 2, liv.isBullet ? -2.2 : 0);
  group.add(roof);

  // Underframe skirt
  const under = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.56, LOCO_LENGTH_M - 1.8), BOGIE_MAT);
  under.position.set(0, 1.0, liv.isBullet ? -1.0 : 0);
  group.add(under);

  if (liv.isBullet) {
    // Sleek sculpted Vande Bharat aerodynamic bullet nose
    const noseShape = new THREE.Shape();
    noseShape.moveTo(0, 0);
    noseShape.lineTo(4.45, 0.24);
    noseShape.quadraticCurveTo(4.6, 1.18, 2.2, 2.42);
    noseShape.lineTo(0, 2.95);
    noseShape.closePath();

    const noseGeo = new THREE.ExtrudeGeometry(noseShape, {
      depth: w - 0.14,
      bevelEnabled: true,
      bevelThickness: 0.16,
      bevelSize: 0.14,
      bevelSegments: 5,
    });
    noseGeo.translate(0, 0, -(w - 0.14) / 2);
    noseGeo.rotateY(-Math.PI / 2);

    const nose = new THREE.Mesh(noseGeo, frontMat);
    nose.position.set(0, centerY - h / 2, bodyLen / 2 - 2.25);
    group.add(nose);

    // Flush wrap-around panoramic cockpit visor
    const visor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.38, 1.15, 2.25), GLASS_MAT);
    visor.position.set(0, 3.16, LOCO_LENGTH_M / 2 - 2.8);
    visor.rotation.x = 0.54;
    group.add(visor);

    // Saffron aerodynamic nose band
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.06, 0.28, 3.7),
      new THREE.MeshBasicMaterial({ color: '#f97316', side: THREE.DoubleSide }),
    );
    stripe.position.set(0, 1.65, LOCO_LENGTH_M / 2 - 2.5);
    group.add(stripe);

    // Twin sleek LED headlamp blades
    const ledMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    [-0.95, 0.95].forEach((x) => {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.14), ledMat);
      led.position.set(x, 1.96, LOCO_LENGTH_M / 2 - 0.12);
      group.add(led);
    });
  } else {
    const fz = LOCO_LENGTH_M / 2;
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.08, 0.68, 0.2),
      new THREE.MeshBasicMaterial({ color: liv.locoStripeHex, side: THREE.DoubleSide }),
    );
    belt.position.set(0, 1.72, fz + 0.02);
    group.add(belt);

    [-0.74, 0.74].forEach((wx) => {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.82, 0.14), GLASS_MAT);
      glass.position.set(wx, 3.12, fz + 0.04);
      group.add(glass);
    });

    const cow = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.58, 0.85), BOGIE_MAT);
    cow.position.set(0, 0.68, fz + 0.2);
    cow.rotation.x = -0.35;
    group.add(cow);

    [-0.98, 0.98].forEach((bx) => {
      const buf = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10), METAL_MAT);
      buf.rotation.x = Math.PI / 2;
      buf.position.set(bx, 1.2, fz + 0.34);
      group.add(buf);
    });

    const lampMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' });
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.18), lampMat);
    top.position.set(0, 3.88, fz + 0.05);
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), lampMat);
    l.position.set(-1.05, 1.72, fz + 0.14);
    const r = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), lampMat);
    r.position.set(1.05, 1.72, fz + 0.14);
    group.add(top, l, r);

    [-4.8, 0, 4.8].forEach((rz) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.3, 2.3), METAL_MAT);
      pod.position.set(0, centerY + h / 2 + 0.4, rz);
      group.add(pod);
    });
  }

  // Subtle volumetric headlight beam cone
  const coneGeo = new THREE.ConeGeometry(5.5, 38, 18, 1, true);
  coneGeo.rotateX(Math.PI / 2);
  const cone = new THREE.Mesh(
    coneGeo,
    new THREE.MeshBasicMaterial({
      color: '#fef08a',
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  cone.position.set(0, 1.85, LOCO_LENGTH_M / 2 + 19);
  group.add(cone);

  addPantograph(group, centerY + h / 2 + 0.45, liv.isBullet ? -4.2 : -3.2);
  addBogie(group, LOCO_LENGTH_M / 2 - 4.0);
  addBogie(group, -LOCO_LENGTH_M / 2 + 4.0);

  disableFrustumCulling(group);
  return { group, disposables: [sideTex] };
}

function buildCoachUnit(
  category: TrainClassGroup,
  coachCode: string,
  trainNo: string,
  isLast: boolean,
  shadowTex: THREE.CanvasTexture,
): { group: THREE.Group; disposables: THREE.Texture[] } {
  const group = new THREE.Group();
  const liv = getTrainLivery(category);
  const w = 3.26;
  const h = 2.88;
  const centerY = 2.46;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 2.8, COACH_LENGTH_M + 4.0),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.06;
  group.add(shadow);

  const vestibule = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 2.58, COUPLER_GAP_M + 0.45),
    BOGIE_MAT,
  );
  vestibule.position.set(0, 2.38, COACH_LENGTH_M / 2 + COUPLER_GAP_M / 2);
  group.add(vestibule);

  const sideTex = createCoachTexture(category, coachCode, trainNo, false);
  const emTex = createCoachTexture(category, coachCode, trainNo, true);

  const sideMat = new THREE.MeshBasicMaterial({
    map: sideTex,
    side: THREE.DoubleSide,
  });
  const endMat = new THREE.MeshLambertMaterial({
    color: liv.bodyHex,
    side: THREE.DoubleSide,
  });
  const roofMat = new THREE.MeshBasicMaterial({
    color: liv.roofHex,
    side: THREE.DoubleSide,
  });

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, COACH_LENGTH_M),
    [sideMat, sideMat, roofMat, BOGIE_MAT, endMat, endMat],
  );
  body.position.set(0, centerY, 0);
  group.add(body);

  const roof = new THREE.Mesh(createCurvedRoofGeometry(w, COACH_LENGTH_M), roofMat);
  roof.position.set(0, centerY + h / 2, 0);
  group.add(roof);

  [-6.8, 6.8].forEach((az) => {
    const ac = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.26, 2.5), METAL_MAT);
    ac.position.set(0, centerY + h / 2 + 0.4, az);
    group.add(ac);
  });

  const tank = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.56, 7.2), BOGIE_MAT);
  tank.position.set(0, 1.0, 0);
  group.add(tank);

  if (isLast) {
    const tail = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#ef4444' }),
    );
    tail.position.set(0, 2.2, -COACH_LENGTH_M / 2 - 0.18);
    group.add(tail);
  }

  addBogie(group, COACH_LENGTH_M / 2 - 3.6);
  addBogie(group, -COACH_LENGTH_M / 2 + 3.6);

  disableFrustumCulling(group);
  return { group, disposables: [sideTex, emTex] };
}

export interface RealTrainLayerController {
  layer: CustomLayerInterface;
  configureTrain: (opts: {
    trainNo: string;
    category: TrainClassGroup;
    coachCodes: string[];
  }) => void;
  setPoses: (poses: TrackPose[], visible: boolean) => void;
  setRadarVisible: (visible: boolean) => void;
  setNightMode: (night: boolean) => void;
}

export function createRealTrainCustomLayer(id = 'seemytrain-3d-rake'): RealTrainLayerController {
  let mapRef: maplibregl.Map | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.Camera | null = null;
  let shadowTex: THREE.CanvasTexture | null = null;

  let units: THREE.Group[] = [];
  let unitDisposables: THREE.Texture[] = [];
  let currentTrainKey = '';
  let latestPoses: TrackPose[] = [];
  let isVisible = false;
  let radarVisible = true;
  let radarRingGroup: THREE.Group | null = null;
  let pulseRingMesh: THREE.Mesh | null = null;
  let hemiLight: THREE.HemisphereLight | null = null;
  let dirLight: THREE.DirectionalLight | null = null;
  let fillLight: THREE.DirectionalLight | null = null;
  let isNight = false;

  const mvpMat = new THREE.Matrix4();
  const originMat = new THREE.Matrix4();

  function clearUnits() {
    if (scene) {
      units.forEach((u) => scene!.remove(u));
    }
    units = [];
    unitDisposables.forEach((t) => t.dispose());
    unitDisposables = [];
  }

  function rebuildTrain(trainNo: string, category: TrainClassGroup, coachCodes: string[]) {
    if (!scene || !shadowTex) return;
    clearUnits();

    const maxUnits = Math.min(12, Math.max(6, coachCodes.length || 9));
    const loco = buildLocoUnit(category, trainNo, shadowTex);
    scene.add(loco.group);
    units.push(loco.group);
    unitDisposables.push(...loco.disposables);

    for (let i = 0; i < maxUnits; i++) {
      const code = coachCodes[i] ?? (category === 'vande_bharat' ? `C${i + 1}` : `B${i + 1}`);
      const c = buildCoachUnit(category, code, trainNo, i === maxUnits - 1, shadowTex);
      scene.add(c.group);
      units.push(c.group);
      unitDisposables.push(...c.disposables);
    }

    currentTrainKey = `${trainNo}:${category}:${maxUnits}`;
    mapRef?.triggerRepaint();
  }

  let pendingConfig: { trainNo: string; category: TrainClassGroup; coachCodes: string[] } | null =
    null;

  const layer: CustomLayerInterface = {
    id,
    type: 'custom',
    renderingMode: '3d',

    onAdd(map, gl) {
      mapRef = map;
      scene = new THREE.Scene();
      camera = new THREE.Camera();
      shadowTex = createGroundShadowTexture();

      // Rich balanced daylight + sky bounce + rim fill (zero dark silhouettes!)
      const ambient = new THREE.AmbientLight('#ffffff', isNight ? 0.85 : 1.35);
      hemiLight = new THREE.HemisphereLight('#ffffff', '#94a3b8', isNight ? 0.9 : 1.15);
      dirLight = new THREE.DirectionalLight(isNight ? '#bae6fd' : '#fffaf0', isNight ? 1.0 : 1.55);
      dirLight.position.set(160, 220, 120);
      fillLight = new THREE.DirectionalLight('#e0f2fe', isNight ? 0.6 : 0.95);
      fillLight.position.set(-160, 140, -120);
      scene.add(ambient, hemiLight, dirLight, fillLight);

      // Tesla FSD 360° ground awareness rings locked around locomotive at (0,0,0)
      radarRingGroup = new THREE.Group();
      [18, 40, 74].forEach((r, idx) => {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(r - 0.5, r + 0.5, 64),
          new THREE.MeshBasicMaterial({
            color: '#38bdf8',
            transparent: true,
            opacity: idx === 0 ? 0.72 : idx === 1 ? 0.42 : 0.2,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.25;
        radarRingGroup!.add(ring);
      });

      pulseRingMesh = new THREE.Mesh(
        new THREE.RingGeometry(10, 12.2, 64),
        new THREE.MeshBasicMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.6,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      pulseRingMesh.rotation.x = -Math.PI / 2;
      pulseRingMesh.position.y = 0.32;
      radarRingGroup.add(pulseRingMesh);
      disableFrustumCulling(radarRingGroup);
      scene.add(radarRingGroup);

      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGLRenderingContext,
        antialias: true,
      });
      renderer.autoClear = false;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;

      if (pendingConfig) {
        rebuildTrain(pendingConfig.trainNo, pendingConfig.category, pendingConfig.coachCodes);
      }
    },

    render(_gl, options: CustomRenderMethodInput) {
      if (
        !renderer ||
        !scene ||
        !camera ||
        !mapRef ||
        !isVisible ||
        units.length === 0 ||
        latestPoses.length === 0
      ) {
        return;
      }

      const locoPose = latestPoses[0];
      const locoElev = (mapRef.queryTerrainElevation([locoPose.lng, locoPose.lat]) ?? 0) + 0.15;
      const originMc = maplibregl.MercatorCoordinate.fromLngLat(
        [locoPose.lng, locoPose.lat],
        locoElev,
      );
      const s = originMc.meterInMercatorCoordinateUnits();

      // Right-handed sceneOriginMat mapping local (+X East, +Y Up, +Z North) -> Mercator world (+X East, +Y South, +Z Up)
      originMat.set(
        s, 0, 0, originMc.x,
        0, 0, -s, originMc.y,
        0, s, 0, originMc.z ?? 0,
        0, 0, 0, 1,
      );

      // MapLibre GL v5: defaultProjectionData.mainMatrix projects Web Mercator [0..1, 0..1] + altitude meters!
      const mercMatrix =
        options.defaultProjectionData?.mainMatrix ?? options.modelViewProjectionMatrix;
      mvpMat.fromArray(mercMatrix as unknown as number[]);
      camera.projectionMatrix.copy(mvpMat).multiply(originMat);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      // Position loco & every coach cleanly in 1:1 meters relative to locomotive origin!
      for (let i = 0; i < units.length; i++) {
        const pose = latestPoses[Math.min(i, latestPoses.length - 1)];
        const elev = (mapRef.queryTerrainElevation([pose.lng, pose.lat]) ?? locoElev) + 0.15;
        const mc = maplibregl.MercatorCoordinate.fromLngLat([pose.lng, pose.lat], elev);
        const eastM = (mc.x - originMc.x) / s;
        const northM = -(mc.y - originMc.y) / s;
        const upM = ((mc.z ?? 0) - (originMc.z ?? 0)) / s;

        units[i].position.set(eastM, upM, northM);
        units[i].rotation.set(0, (pose.bearing * Math.PI) / 180, 0);
        units[i].visible = true;
      }

      // Animate Tesla FSD 360° radar ring around locomotive
      if (radarRingGroup && pulseRingMesh) {
        radarRingGroup.visible = radarVisible;
        if (radarVisible) {
          radarRingGroup.position.set(0, 0, 0);
          radarRingGroup.rotation.set(0, (locoPose.bearing * Math.PI) / 180, 0);
          const p = (performance.now() * 0.00055) % 1;
          const sc = 0.8 + p * 5.2;
          pulseRingMesh.scale.set(sc, sc, 1);
          (pulseRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.6;
        }
      }

      // Ensure MapLibre's GL texture upload flags don't darken/flip Three.js canvas textures
      renderer.resetState();
      _gl.pixelStorei(_gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      _gl.pixelStorei(_gl.UNPACK_FLIP_Y_WEBGL, true);
      renderer.render(scene, camera);

      if (radarVisible) {
        mapRef.triggerRepaint();
      }
    },

    onRemove() {
      clearUnits();
      currentTrainKey = '';
      shadowTex?.dispose();
      renderer?.dispose();
      scene = null;
      camera = null;
      renderer = null;
      mapRef = null;
    },
  };

  return {
    layer,
    configureTrain(opts) {
      pendingConfig = opts;
      const key = `${opts.trainNo}:${opts.category}:${Math.min(12, Math.max(6, opts.coachCodes.length || 9))}`;
      if (key !== currentTrainKey && scene && shadowTex) {
        rebuildTrain(opts.trainNo, opts.category, opts.coachCodes);
      }
    },
    setPoses(poses, visible) {
      latestPoses = poses;
      isVisible = visible;
      mapRef?.triggerRepaint();
    },
    setRadarVisible(visible) {
      radarVisible = visible;
      if (radarRingGroup) radarRingGroup.visible = visible;
      mapRef?.triggerRepaint();
    },
    setNightMode(night) {
      isNight = night;
      if (hemiLight) hemiLight.intensity = night ? 1.0 : 1.75;
      if (dirLight) {
        dirLight.color.set(night ? '#bae6fd' : '#fffaf0');
        dirLight.intensity = night ? 1.15 : 2.35;
      }
      if (fillLight) fillLight.intensity = night ? 0.55 : 0.9;
      mapRef?.triggerRepaint();
    },
  };
}
