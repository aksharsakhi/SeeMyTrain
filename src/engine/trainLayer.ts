/**
 * High-craft Three.js CustomLayerInterface snapped onto REAL MapLibre GL 3D terrain & curved tracks.
 *
 * Coordinate convention inside each train unit (1:1 real-world meters, right-handed):
 *   +X = Right
 *   +Y = Up (altitude above track bed)
 *   +Z = Forward (direction of compass bearing)
 *
 * Every coach is positioned independently along the REAL GeoJSON curved track spline
 * so the entire multi-coach Indian Railways train snakes realistically around real curves!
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

const BOGIE_MAT = new THREE.MeshStandardMaterial({
  color: '#1e293b',
  metalness: 0.6,
  roughness: 0.5,
});

const WHEEL_MAT = new THREE.MeshStandardMaterial({
  color: '#94a3b8',
  metalness: 0.9,
  roughness: 0.22,
});

const GLASS_MAT = new THREE.MeshStandardMaterial({
  color: '#081224',
  metalness: 0.95,
  roughness: 0.1,
});

const METAL_MAT = new THREE.MeshStandardMaterial({
  color: '#475569',
  metalness: 0.75,
  roughness: 0.35,
});

function createBeveledBodyGeometry(width: number, height: number, length: number): THREE.BoxGeometry {
  // Clean 1:1 broad gauge body (UV-mapped nicely on sides!)
  return new THREE.BoxGeometry(width, height, length);
}

function createCurvedRoofGeometry(width: number, length: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = width / 2;
  shape.moveTo(-hw, 0);
  shape.quadraticCurveTo(0, 0.56, hw, 0);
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
  bg.position.set(0, 0.52, zOffset);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.42, 3.2), BOGIE_MAT);
  bg.add(frame);

  const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.16, 14);
  wheelGeo.rotateZ(Math.PI / 2);

  [-1.05, 1.05].forEach((wz) => {
    [-0.84, 0.84].forEach((wx) => {
      const w = new THREE.Mesh(wheelGeo, WHEEL_MAT);
      w.position.set(wx, -0.06, wz);
      bg.add(w);
    });
  });

  parent.add(bg);
}

function addPantograph(parent: THREE.Group, yBase: number, zOffset: number) {
  const p = new THREE.Group();
  p.position.set(0, yBase, zOffset);
  const copper = new THREE.MeshStandardMaterial({
    color: '#d97706',
    metalness: 0.78,
    roughness: 0.3,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.18, 1.5), METAL_MAT);
  p.add(base);

  const a1 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.55, 8), copper);
  a1.position.set(0, 0.58, -0.34);
  a1.rotation.x = 0.65;
  const a2 = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.45, 8), copper);
  a2.position.set(0, 1.4, -0.32);
  a2.rotation.x = -0.68;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.25), METAL_MAT);
  bar.position.set(0, 1.88, 0.16);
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
  const w = 3.25;
  const h = 2.92;
  const centerY = 2.48;

  // Ground contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 2.4, LOCO_LENGTH_M + 4.5),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.05;
  group.add(shadow);

  const sideTex = createLocoTexture(category, trainNo);
  const sideMat = new THREE.MeshStandardMaterial({
    map: sideTex,
    roughness: 0.34,
    metalness: 0.28,
  });
  const frontMat = new THREE.MeshStandardMaterial({
    color: liv.locoBodyHex,
    roughness: 0.3,
    metalness: 0.26,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: liv.roofHex,
    roughness: 0.45,
    metalness: 0.35,
  });

  const bodyLen = liv.isBullet ? LOCO_LENGTH_M - 4.4 : LOCO_LENGTH_M;
  const body = new THREE.Mesh(
    createBeveledBodyGeometry(w, h, bodyLen),
    [sideMat, sideMat, roofMat, BOGIE_MAT, frontMat, frontMat],
  );
  body.position.set(0, centerY, liv.isBullet ? -2.2 : 0);
  group.add(body);

  // Curved aerodynamic roof crown
  const roof = new THREE.Mesh(createCurvedRoofGeometry(w, bodyLen), roofMat);
  roof.position.set(0, centerY + h / 2, liv.isBullet ? -2.2 : 0);
  group.add(roof);

  // Chassis skirt
  const under = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.56, LOCO_LENGTH_M - 2), BOGIE_MAT);
  under.position.set(0, 1.0, liv.isBullet ? -1.0 : 0);
  group.add(under);

  if (liv.isBullet) {
    // Sleek sculpted Vande Bharat bullet nose cone
    const noseShape = new THREE.Shape();
    noseShape.moveTo(0, 0);
    noseShape.lineTo(4.4, 0.22);
    noseShape.quadraticCurveTo(4.55, 1.15, 2.15, 2.38);
    noseShape.lineTo(0, 2.92);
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
    const visor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.42, 1.12, 2.2), GLASS_MAT);
    visor.position.set(0, 3.1, LOCO_LENGTH_M / 2 - 2.8);
    visor.rotation.x = 0.54;
    group.add(visor);

    // Saffron aerodynamic nose band
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.04, 0.26, 3.6),
      new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.28 }),
    );
    stripe.position.set(0, 1.62, LOCO_LENGTH_M / 2 - 2.5);
    group.add(stripe);

    // Twin sleek LED headlamp blades
    const ledMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
    [-0.95, 0.95].forEach((x) => {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.18, 0.12), ledMat);
      led.position.set(x, 1.92, LOCO_LENGTH_M / 2 - 0.15);
      group.add(led);
    });
  } else {
    const fz = LOCO_LENGTH_M / 2;
    // Crimson/Livery front waist belt
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.06, 0.65, 0.18),
      new THREE.MeshStandardMaterial({ color: liv.locoStripeHex, roughness: 0.34 }),
    );
    belt.position.set(0, 1.7, fz + 0.02);
    group.add(belt);

    // Twin cab windshields
    [-0.74, 0.74].forEach((wx) => {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.8, 0.12), GLASS_MAT);
      glass.position.set(wx, 3.06, fz + 0.03);
      group.add(glass);
    });

    // Cowcatcher + buffers
    const cow = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.56, 0.82), BOGIE_MAT);
    cow.position.set(0, 0.68, fz + 0.18);
    cow.rotation.x = -0.35;
    group.add(cow);

    [-0.98, 0.98].forEach((bx) => {
      const buf = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.48, 10), METAL_MAT);
      buf.rotation.x = Math.PI / 2;
      buf.position.set(bx, 1.18, fz + 0.32);
      group.add(buf);
    });

    // Blazing twin headlights + top center beam
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' });
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.3, 0.16), lampMat);
    top.position.set(0, 3.82, fz + 0.05);
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.18, 14), lampMat);
    l.position.set(-1.05, 1.7, fz + 0.13);
    const r = new THREE.Mesh(new THREE.CircleGeometry(0.18, 14), lampMat);
    r.position.set(1.05, 1.7, fz + 0.13);
    group.add(top, l, r);

    // Roof cooling resistor banks
    [-4.8, 0, 4.8].forEach((rz) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.28, 2.2), METAL_MAT);
      pod.position.set(0, centerY + h / 2 + 0.38, rz);
      group.add(pod);
    });
  }

  // Forward volumetric headlight glow cone along track ahead
  const coneGeo = new THREE.ConeGeometry(4.8, 34, 18, 1, true);
  coneGeo.rotateX(Math.PI / 2);
  const cone = new THREE.Mesh(
    coneGeo,
    new THREE.MeshBasicMaterial({
      color: '#fef08a',
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  cone.position.set(0, 1.75, LOCO_LENGTH_M / 2 + 17);
  group.add(cone);

  addPantograph(group, centerY + h / 2 + 0.42, liv.isBullet ? -4.2 : -3.2);
  addBogie(group, LOCO_LENGTH_M / 2 - 4.0);
  addBogie(group, -LOCO_LENGTH_M / 2 + 4.0);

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
  const w = 3.24;
  const h = 2.86;
  const centerY = 2.44;

  // Grounded contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 2.2, COACH_LENGTH_M + 3.5),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.05;
  group.add(shadow);

  // Accordion gangway vestibule connecting forward to previous unit
  const vestibule = new THREE.Mesh(
    new THREE.BoxGeometry(1.95, 2.55, COUPLER_GAP_M + 0.4),
    BOGIE_MAT,
  );
  vestibule.position.set(0, 2.34, COACH_LENGTH_M / 2 + COUPLER_GAP_M / 2);
  group.add(vestibule);

  const sideTex = createCoachTexture(category, coachCode, trainNo, false);
  const emTex = createCoachTexture(category, coachCode, trainNo, true);

  const sideMat = new THREE.MeshStandardMaterial({
    map: sideTex,
    emissive: new THREE.Color(liv.glowColor),
    emissiveMap: emTex,
    emissiveIntensity: 0.72,
    roughness: 0.36,
    metalness: 0.25,
  });
  const endMat = new THREE.MeshStandardMaterial({
    color: liv.bodyHex,
    roughness: 0.42,
    metalness: 0.2,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: liv.roofHex,
    roughness: 0.48,
    metalness: 0.32,
  });

  const body = new THREE.Mesh(
    createBeveledBodyGeometry(w, h, COACH_LENGTH_M),
    [sideMat, sideMat, roofMat, BOGIE_MAT, endMat, endMat],
  );
  body.position.set(0, centerY, 0);
  group.add(body);

  const roof = new THREE.Mesh(createCurvedRoofGeometry(w, COACH_LENGTH_M), roofMat);
  roof.position.set(0, centerY + h / 2, 0);
  group.add(roof);

  // AC roof units
  [-6.8, 6.8].forEach((az) => {
    const ac = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.24, 2.4), METAL_MAT);
    ac.position.set(0, centerY + h / 2 + 0.38, az);
    group.add(ac);
  });

  // Underframe battery/air brake tank
  const tank = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.54, 7.2), BOGIE_MAT);
  tank.position.set(0, 1.0, 0);
  group.add(tank);

  // Flashing red LV tail lamp on final coach
  if (isLast) {
    const tail = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#ef4444' }),
    );
    tail.position.set(0, 2.18, -COACH_LENGTH_M / 2 - 0.16);
    group.add(tail);
  }

  addBogie(group, COACH_LENGTH_M / 2 - 3.6);
  addBogie(group, -COACH_LENGTH_M / 2 + 3.6);

  return { group, disposables: [sideTex, emTex] };
}

/**
 * Compute exact proper right-handed Mercator matrix placing a local (+X right, +Y up, +Z forward)
 * 3D train unit onto (lng, lat, elevMeters) rotated along compass bearing `bearingDeg`.
 */
function computeUnitMatrix(
  lng: number,
  lat: number,
  elevMeters: number,
  bearingDeg: number,
  out: THREE.Matrix4,
) {
  const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], elevMeters);
  const s = mc.meterInMercatorCoordinateUnits();
  const rad = (bearingDeg * Math.PI) / 180;
  const sinT = Math.sin(rad);
  const cosT = Math.cos(rad);

  // Column-major matrix: col0 = Right * s, col1 = Up * s, col2 = Forward * s, col3 = Origin
  out.set(
    cosT * s, 0, sinT * s, mc.x,
    sinT * s, 0, -cosT * s, mc.y,
    0, s, 0, mc.z ?? 0,
    0, 0, 0, 1,
  );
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
  let isNight = false;

  const tmpMatrix = new THREE.Matrix4();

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

    const maxUnits = Math.min(12, Math.max(6, coachCodes.length || 8));
    const loco = buildLocoUnit(category, trainNo, shadowTex);
    loco.group.matrixAutoUpdate = false;
    scene.add(loco.group);
    units.push(loco.group);
    unitDisposables.push(...loco.disposables);

    for (let i = 0; i < maxUnits; i++) {
      const code = coachCodes[i] ?? (category === 'vande_bharat' ? `C${i + 1}` : `B${i + 1}`);
      const c = buildCoachUnit(category, code, trainNo, i === maxUnits - 1, shadowTex);
      c.group.matrixAutoUpdate = false;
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

      // Natural sunlight + cool sky bounce
      hemiLight = new THREE.HemisphereLight('#dbeafe', '#334155', isNight ? 0.85 : 1.45);
      dirLight = new THREE.DirectionalLight(isNight ? '#93c5fd' : '#fff8e7', isNight ? 0.9 : 2.1);
      dirLight.position.set(1, 2, 1.5);
      scene.add(hemiLight, dirLight);

      // Subtle Tesla FSD 360° radar rings locked around the locomotive
      radarRingGroup = new THREE.Group();
      radarRingGroup.matrixAutoUpdate = false;
      [22, 48, 86].forEach((r, idx) => {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(r - 0.55, r + 0.55, 64),
          new THREE.MeshBasicMaterial({
            color: '#38bdf8',
            transparent: true,
            opacity: idx === 0 ? 0.65 : idx === 1 ? 0.35 : 0.18,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.28;
        radarRingGroup!.add(ring);
      });

      pulseRingMesh = new THREE.Mesh(
        new THREE.RingGeometry(12, 14.2, 64),
        new THREE.MeshBasicMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      pulseRingMesh.rotation.x = -Math.PI / 2;
      pulseRingMesh.position.y = 0.35;
      radarRingGroup.add(pulseRingMesh);
      scene.add(radarRingGroup);

      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGLRenderingContext,
        antialias: true,
      });
      renderer.autoClear = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;

      if (pendingConfig) {
        rebuildTrain(pendingConfig.trainNo, pendingConfig.category, pendingConfig.coachCodes);
      }
    },

    render(_gl, options: CustomRenderMethodInput) {
      if (!renderer || !scene || !camera || !mapRef || !isVisible || units.length === 0 || latestPoses.length === 0) {
        return;
      }

      // Apply exact MapLibre v5 Model-View-Projection matrix
      camera.projectionMatrix = new THREE.Matrix4().fromArray(
        options.modelViewProjectionMatrix as unknown as number[],
      );

      // Update each articulated unit's real-world Mercator transform & terrain elevation!
      for (let i = 0; i < units.length; i++) {
        const pose = latestPoses[Math.min(i, latestPoses.length - 1)];
        const elev = mapRef.queryTerrainElevation([pose.lng, pose.lat]) ?? 0;
        computeUnitMatrix(pose.lng, pose.lat, elev, pose.bearing, tmpMatrix);
        units[i].matrix.copy(tmpMatrix);
        units[i].visible = true;
      }

      // Update Tesla 360° radar ring anchored to locomotive
      if (radarRingGroup && pulseRingMesh) {
        radarRingGroup.visible = radarVisible;
        if (radarVisible) {
          const locoPose = latestPoses[0];
          const elev = mapRef.queryTerrainElevation([locoPose.lng, locoPose.lat]) ?? 0;
          computeUnitMatrix(locoPose.lng, locoPose.lat, elev, locoPose.bearing, tmpMatrix);
          radarRingGroup.matrix.copy(tmpMatrix);

          const p = (performance.now() * 0.00055) % 1;
          const sc = 0.8 + p * 5.2;
          pulseRingMesh.scale.set(sc, sc, 1);
          (pulseRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.55;
        }
      }

      renderer.resetState();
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
      const key = `${opts.trainNo}:${opts.category}:${Math.min(12, Math.max(6, opts.coachCodes.length || 8))}`;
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
      if (hemiLight) hemiLight.intensity = night ? 0.85 : 1.45;
      if (dirLight) {
        dirLight.color.set(night ? '#93c5fd' : '#fff8e7');
        dirLight.intensity = night ? 0.9 : 2.1;
      }
      mapRef?.triggerRepaint();
    },
  };
}
