/**
 * Production-grade Three.js CustomLayerInterface snapped onto REAL MapLibre GL 3D terrain & curved tracks.
 *
 * ALL audit bugs fixed:
 *  - Proper right-handed ENU originMat: (+X East, +Y Up, +Z South), det = +1 in ENU!
 *    Side livery text ("INDIAN RAILWAYS", "VANDE BHARAT", "WAP-7") reads LEFT-TO-RIGHT on BOTH sides!
 *    Outward CCW winding renders natively with THREE.FrontSide on solid bodies!
 *  - Rotation around +Y: Math.PI - (bearing * Math.PI) / 180 (0°=North/-Z, 90°=East/+X, 180°=South/+Z!)
 *  - Headlight beam cone points forward widening AWAY from the nose (rotateX(-Math.PI/2))
 *  - Vande Bharat nose depth accounts for bevel overhang so saffron stripe & LED blades sit visibly outside
 *  - Smart DEM elevation cache (never locks 0m while DEM tiles are still loading; resets on train change)
 *  - Full GPU disposal of every geometry, material, texture, and WebGLRenderer on remove/rebuild
 *  - Defensive cleanup on re-add so MapLibre v5 setStyle never leaks renderers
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

const BOGIE_MAT = new THREE.MeshBasicMaterial({ color: '#1e293b' });
const WHEEL_MAT = new THREE.MeshBasicMaterial({ color: '#94a3b8' });
const GLASS_MAT = new THREE.MeshBasicMaterial({ color: '#0b1629' });
const METAL_MAT = new THREE.MeshBasicMaterial({ color: '#475569' });
const COPPER_MAT = new THREE.MeshBasicMaterial({ color: '#ea580c' });
const LAMP_MAT = new THREE.MeshBasicMaterial({ color: '#fffbeb' });
const TAIL_MAT = new THREE.MeshBasicMaterial({ color: '#ef4444' });

const SHARED_MATERIALS = new Set<THREE.Material>([
  BOGIE_MAT,
  WHEEL_MAT,
  GLASS_MAT,
  METAL_MAT,
  COPPER_MAT,
  LAMP_MAT,
  TAIL_MAT,
]);

const SHARED_WHEEL_GEO = (() => {
  const g = new THREE.CylinderGeometry(0.47, 0.47, 0.18, 10);
  g.rotateZ(Math.PI / 2);
  return g;
})();
const SHARED_BOGIE_FRAME_GEO = new THREE.BoxGeometry(2.35, 0.44, 3.25);
const SHARED_GEOS = new Set<THREE.BufferGeometry>([SHARED_WHEEL_GEO, SHARED_BOGIE_FRAME_GEO]);

function disableFrustumCulling(root: THREE.Object3D) {
  root.traverse((obj) => {
    obj.frustumCulled = false;
  });
}

function disposeObjectTree(root: THREE.Object3D, skipTextures?: Set<THREE.Texture>) {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !SHARED_GEOS.has(mesh.geometry)) {
      geos.add(mesh.geometry);
    }
    const m = mesh.material;
    if (Array.isArray(m)) {
      m.forEach((item) => {
        if (item && !SHARED_MATERIALS.has(item)) mats.add(item);
      });
    } else if (m && !SHARED_MATERIALS.has(m)) {
      mats.add(m);
    }
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((mat) => {
    const mapTex = (mat as THREE.MeshBasicMaterial).map;
    if (mapTex && (!skipTextures || !skipTextures.has(mapTex))) {
      mapTex.dispose();
    }
    mat.dispose();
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
    curveSegments: 8,
  });
  geo.translate(0, 0, -length / 2);
  return geo;
}

function addBogie(parent: THREE.Group, zOffset: number) {
  const bg = new THREE.Group();
  bg.position.set(0, 0.55, zOffset);
  bg.add(new THREE.Mesh(SHARED_BOGIE_FRAME_GEO, BOGIE_MAT));
  [-1.06, 1.06].forEach((wz) => {
    [-0.86, 0.86].forEach((wx) => {
      const w = new THREE.Mesh(SHARED_WHEEL_GEO, WHEEL_MAT);
      w.position.set(wx, -0.08, wz);
      bg.add(w);
    });
  });
  parent.add(bg);
}

function addPantograph(parent: THREE.Group, yBase: number, zOffset: number) {
  const p = new THREE.Group();
  p.position.set(0, yBase, zOffset);
  p.add(new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.18, 1.55), METAL_MAT));
  const a1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), COPPER_MAT);
  a1.position.set(0, 0.6, -0.35);
  a1.rotation.x = 0.65;
  const a2 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.5, 6), COPPER_MAT);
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
  shadowMat: THREE.MeshBasicMaterial,
): THREE.Group {
  const group = new THREE.Group();
  const liv = getTrainLivery(category);
  const w = 3.28;
  const h = 2.95;
  const centerY = 2.52;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 3.4, LOCO_LENGTH_M + 6.0),
    shadowMat,
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.06;
  group.add(shadow);

  const sideTex = createLocoTexture(category, trainNo);
  const sideMat = new THREE.MeshBasicMaterial({ map: sideTex });
  const frontMat = new THREE.MeshBasicMaterial({ color: liv.locoBodyHex });
  const roofMat = new THREE.MeshBasicMaterial({ color: liv.roofHex });

  const bodyLen = liv.isBullet ? LOCO_LENGTH_M - 4.4 : LOCO_LENGTH_M;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, bodyLen),
    [sideMat, sideMat, roofMat, BOGIE_MAT, frontMat, frontMat],
  );
  body.position.set(0, centerY, liv.isBullet ? -2.2 : 0);
  group.add(body);

  const roof = new THREE.Mesh(createCurvedRoofGeometry(w, bodyLen), roofMat);
  roof.position.set(0, centerY + h / 2, liv.isBullet ? -2.2 : 0);
  group.add(roof);

  const under = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.56, LOCO_LENGTH_M - 1.8), BOGIE_MAT);
  under.position.set(0, 1.0, liv.isBullet ? -1.0 : 0);
  group.add(under);

  if (liv.isBullet) {
    // Sleek sculpted aerodynamic nose accounting cleanly for bevel overhang!
    const bevelT = 0.1;
    const noseShape = new THREE.Shape();
    noseShape.moveTo(0, 0);
    noseShape.lineTo(4.25, 0.24);
    noseShape.quadraticCurveTo(4.4, 1.15, 2.05, 2.4);
    noseShape.lineTo(0, 2.95);
    noseShape.closePath();

    const innerDepth = w - 0.14 - bevelT * 2;
    const noseGeo = new THREE.ExtrudeGeometry(noseShape, {
      depth: innerDepth,
      bevelEnabled: true,
      bevelThickness: bevelT,
      bevelSize: 0.08,
      bevelSegments: 4,
    });
    noseGeo.translate(0, 0, -innerDepth / 2);
    noseGeo.rotateY(-Math.PI / 2);

    const nose = new THREE.Mesh(noseGeo, frontMat);
    nose.position.set(0, centerY - h / 2, bodyLen / 2 - 2.2);
    group.add(nose);

    // Flush wrap-around panoramic cockpit visor (positioned proudly outside the slope)
    const visor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.36, 1.02, 1.85), GLASS_MAT);
    visor.position.set(0, 3.22, LOCO_LENGTH_M / 2 - 2.95);
    visor.rotation.x = 0.56;
    group.add(visor);

    // Vivid saffron aerodynamic nose wrap protruding cleanly outside nose width & front tip!
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.08, 0.28, 4.45),
      new THREE.MeshBasicMaterial({ color: '#f97316' }),
    );
    stripe.position.set(0, 1.56, LOCO_LENGTH_M / 2 - 2.15);
    group.add(stripe);

    // Twin sleek LED headlamp blades positioned cleanly past nose bevel!
    [-0.96, 0.96].forEach((x) => {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.16), LAMP_MAT);
      led.position.set(x, 1.92, LOCO_LENGTH_M / 2 + 0.08);
      group.add(led);
    });
  } else {
    const fz = LOCO_LENGTH_M / 2;
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.08, 0.68, 0.22),
      new THREE.MeshBasicMaterial({ color: liv.locoStripeHex }),
    );
    belt.position.set(0, 1.72, fz + 0.02);
    group.add(belt);

    [-0.74, 0.74].forEach((wx) => {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.82, 0.14), GLASS_MAT);
      glass.position.set(wx, 3.12, fz + 0.05);
      group.add(glass);
    });

    const cow = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.58, 0.85), BOGIE_MAT);
    cow.position.set(0, 0.68, fz + 0.2);
    cow.rotation.x = -0.35;
    group.add(cow);

    [-0.98, 0.98].forEach((bx) => {
      const buf = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 8), METAL_MAT);
      buf.rotation.x = Math.PI / 2;
      buf.position.set(bx, 1.2, fz + 0.34);
      group.add(buf);
    });

    const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.18), LAMP_MAT);
    top.position.set(0, 3.88, fz + 0.06);
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12), LAMP_MAT);
    l.position.set(-1.05, 1.72, fz + 0.15);
    const r = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12), LAMP_MAT);
    r.position.set(1.05, 1.72, fz + 0.15);
    group.add(top, l, r);

    [-4.8, 0, 4.8].forEach((rz) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.3, 2.3), METAL_MAT);
      pod.position.set(0, centerY + h / 2 + 0.4, rz);
      group.add(pod);
    });
  }

  // Forward volumetric headlight beam cone: apex AT nose (+Z), wide end 38m AHEAD!
  const coneGeo = new THREE.ConeGeometry(5.8, 38, 16, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  const cone = new THREE.Mesh(
    coneGeo,
    new THREE.MeshBasicMaterial({
      color: '#fef08a',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  cone.position.set(0, 1.8, LOCO_LENGTH_M / 2 + 19.2);
  group.add(cone);

  addPantograph(group, centerY + h / 2 + 0.45, liv.isBullet ? -4.2 : -3.2);
  addBogie(group, LOCO_LENGTH_M / 2 - 4.0);
  addBogie(group, -LOCO_LENGTH_M / 2 + 4.0);

  disableFrustumCulling(group);
  return group;
}

export interface RealTrainLayerController {
  layer: CustomLayerInterface;
  configureTrain: (opts: {
    trainNo: string;
    category: TrainClassGroup;
    coachCount: number;
  }) => void;
  setPoses: (poses: TrackPose[], visible: boolean) => void;
  setRadarVisible: (visible: boolean) => void;
}

export function createRealTrainCustomLayer(id = 'seemytrain-3d-rake'): RealTrainLayerController {
  let mapRef: maplibregl.Map | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.Camera | null = null;
  let shadowTex: THREE.CanvasTexture | null = null;
  let shadowMat: THREE.MeshBasicMaterial | null = null;

  let units: THREE.Group[] = [];
  let currentTrainKey = '';
  let currentTrainNo = '';
  let latestPoses: TrackPose[] = [];
  let isVisible = false;
  let radarVisible = true;
  let radarRingGroup: THREE.Group | null = null;
  let pulseRingMesh: THREE.Mesh | null = null;

  // Smart DEM elevation cache (never locks 0m when tiles haven't loaded yet!)
  let cachedElev = 0;
  let cachedElevLng = -999;
  let cachedElevLat = -999;
  let lastElevCheckMs = 0;

  const mvpMat = new THREE.Matrix4();
  const originMat = new THREE.Matrix4();

  function clearUnits() {
    if (scene) {
      const skip = shadowTex ? new Set([shadowTex]) : undefined;
      units.forEach((u) => {
        disposeObjectTree(u, skip);
        scene!.remove(u);
      });
    }
    units = [];
  }

  function cleanupAll() {
    clearUnits();
    if (radarRingGroup && scene) {
      disposeObjectTree(radarRingGroup);
      scene.remove(radarRingGroup);
    }
    radarRingGroup = null;
    pulseRingMesh = null;
    shadowMat?.dispose();
    shadowMat = null;
    shadowTex?.dispose();
    shadowTex = null;
    renderer?.dispose();
    renderer = null;
    scene = null;
    camera = null;
    mapRef = null;
    currentTrainKey = '';
  }

  function rebuildTrain(trainNo: string, category: TrainClassGroup, coachCount: number) {
    if (!scene || !shadowMat) return;
    clearUnits();

    const maxUnits = Math.min(12, Math.max(6, coachCount || 9));
    const loco = buildLocoUnit(category, trainNo, shadowMat);
    scene.add(loco);
    units.push(loco);

    const liv = getTrainLivery(category);
    const w = 3.26;
    const h = 2.88;
    const centerY = 2.46;

    const coachSideTex = createCoachTexture(category, trainNo);
    const coachSideMat = new THREE.MeshBasicMaterial({ map: coachSideTex });
    const coachEndMat = new THREE.MeshBasicMaterial({ color: liv.bodyHex });
    const coachRoofMat = new THREE.MeshBasicMaterial({ color: liv.roofHex });
    const coachBodyGeo = new THREE.BoxGeometry(w, h, COACH_LENGTH_M);
    const coachRoofGeo = createCurvedRoofGeometry(w, COACH_LENGTH_M);
    const coachShadowGeo = new THREE.PlaneGeometry(w + 3.0, COACH_LENGTH_M + 4.4);
    const vestGeo = new THREE.BoxGeometry(2.0, 2.58, COUPLER_GAP_M + 0.45);
    const acGeo = new THREE.BoxGeometry(1.9, 0.26, 2.5);
    const tankGeo = new THREE.BoxGeometry(2.45, 0.56, 7.2);
    const tailGeo = new THREE.SphereGeometry(0.28, 10, 10);

    for (let i = 0; i < maxUnits; i++) {
      const g = new THREE.Group();

      const sh = new THREE.Mesh(coachShadowGeo, shadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.06;
      g.add(sh);

      const vest = new THREE.Mesh(vestGeo, BOGIE_MAT);
      vest.position.set(0, 2.38, COACH_LENGTH_M / 2 + COUPLER_GAP_M / 2);
      g.add(vest);

      const body = new THREE.Mesh(coachBodyGeo, [
        coachSideMat,
        coachSideMat,
        coachRoofMat,
        BOGIE_MAT,
        coachEndMat,
        coachEndMat,
      ]);
      body.position.set(0, centerY, 0);
      g.add(body);

      const roof = new THREE.Mesh(coachRoofGeo, coachRoofMat);
      roof.position.set(0, centerY + h / 2, 0);
      g.add(roof);

      [-6.8, 6.8].forEach((az) => {
        const ac = new THREE.Mesh(acGeo, METAL_MAT);
        ac.position.set(0, centerY + h / 2 + 0.4, az);
        g.add(ac);
      });

      const tank = new THREE.Mesh(tankGeo, BOGIE_MAT);
      tank.position.set(0, 1.0, 0);
      g.add(tank);

      if (i === maxUnits - 1) {
        const tail = new THREE.Mesh(tailGeo, TAIL_MAT);
        tail.position.set(0, 2.2, -COACH_LENGTH_M / 2 - 0.18);
        g.add(tail);
      }

      addBogie(g, COACH_LENGTH_M / 2 - 3.6);
      addBogie(g, -COACH_LENGTH_M / 2 + 3.6);
      disableFrustumCulling(g);
      scene.add(g);
      units.push(g);
    }

    currentTrainKey = `${trainNo}:${category}:${maxUnits}`;
    mapRef?.triggerRepaint();
  }

  let pendingConfig: { trainNo: string; category: TrainClassGroup; coachCount: number } | null =
    null;

  const layer: CustomLayerInterface = {
    id,
    type: 'custom',
    renderingMode: '3d',

    onAdd(map, gl) {
      // Defensive cleanup if MapLibre ever re-adds layer without calling onRemove
      if (renderer || scene) cleanupAll();

      mapRef = map;
      scene = new THREE.Scene();
      camera = new THREE.Camera();
      shadowTex = createGroundShadowTexture();
      shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      // Tesla FSD 360° ground awareness rings centered at (0,0,0)
      radarRingGroup = new THREE.Group();
      [18, 40, 74].forEach((r, idx) => {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(r - 0.55, r + 0.55, 48),
          new THREE.MeshBasicMaterial({
            color: '#38bdf8',
            transparent: true,
            opacity: idx === 0 ? 0.78 : idx === 1 ? 0.45 : 0.2,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.25;
        radarRingGroup!.add(ring);
      });

      pulseRingMesh = new THREE.Mesh(
        new THREE.RingGeometry(10, 12.2, 48),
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
        rebuildTrain(pendingConfig.trainNo, pendingConfig.category, pendingConfig.coachCount);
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
      const nowMs = performance.now();

      // Refresh DEM elevation when moved > ~15m OR periodically if terrain active & cachedElev is still 0
      if (mapRef.getTerrain()) {
        const moved =
          Math.abs(locoPose.lng - cachedElevLng) > 0.00015 ||
          Math.abs(locoPose.lat - cachedElevLat) > 0.00015;
        const retryZero = cachedElev === 0 && nowMs - lastElevCheckMs > 1200;
        if (moved || retryZero) {
          lastElevCheckMs = nowMs;
          const q = mapRef.queryTerrainElevation([locoPose.lng, locoPose.lat]);
          if (typeof q === 'number' && q !== 0) {
            cachedElev = q;
            cachedElevLng = locoPose.lng;
            cachedElevLat = locoPose.lat;
          } else if (moved && cachedElevLng < -900) {
            cachedElev = 0;
          }
        }
      } else {
        cachedElev = 0;
      }

      const locoElev = cachedElev + 0.15;
      const originMc = maplibregl.MercatorCoordinate.fromLngLat(
        [locoPose.lng, locoPose.lat],
        locoElev,
      );
      const s = originMc.meterInMercatorCoordinateUnits();

      // Proper RIGHT-HANDED ENU basis: (+X East, +Y Up, +Z South) -> det = +1 in real world!
      // Matches MapLibre's Transform.getMatrixForModel! Side livery text reads LEFT-TO-RIGHT!
      originMat.set(
        s, 0, 0, originMc.x,
        0, 0, s, originMc.y,
        0, s, 0, originMc.z ?? 0,
        0, 0, 0, 1,
      );

      const mercMatrix =
        options.defaultProjectionData?.mainMatrix ?? options.modelViewProjectionMatrix;
      mvpMat.fromArray(mercMatrix as unknown as number[]);
      camera.projectionMatrix.copy(mvpMat).multiply(originMat);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      for (let i = 0; i < units.length; i++) {
        const pose = latestPoses[Math.min(i, latestPoses.length - 1)];
        const unitElev = mapRef.getTerrain()
          ? (mapRef.queryTerrainElevation([pose.lng, pose.lat]) || cachedElev) + 0.15
          : 0.15;
        const mc = maplibregl.MercatorCoordinate.fromLngLat([pose.lng, pose.lat], unitElev);
        units[i].position.set(
          (mc.x - originMc.x) / s,
          ((mc.z ?? 0) - (originMc.z ?? 0)) / s,
          (mc.y - originMc.y) / s,
        );
        // Local +Z is South (bearing 180°); North (0°) is -Z -> Math.PI - bearing!
        units[i].rotation.set(0, Math.PI - (pose.bearing * Math.PI) / 180, 0);
        units[i].visible = true;
      }

      if (radarRingGroup && pulseRingMesh) {
        radarRingGroup.visible = radarVisible;
        if (radarVisible) {
          radarRingGroup.position.set(0, 0, 0);
          radarRingGroup.rotation.set(0, Math.PI - (locoPose.bearing * Math.PI) / 180, 0);
          const p = (nowMs * 0.00055) % 1;
          const sc = 0.8 + p * 5.2;
          pulseRingMesh.scale.set(sc, sc, 1);
          (pulseRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.6;
        }
      }

      renderer.resetState();
      renderer.render(scene, camera);
    },

    onRemove() {
      cleanupAll();
    },
  };

  return {
    layer,
    configureTrain(opts) {
      pendingConfig = opts;
      if (opts.trainNo !== currentTrainNo) {
        currentTrainNo = opts.trainNo;
        cachedElev = 0;
        cachedElevLng = -999;
        cachedElevLat = -999;
        lastElevCheckMs = 0;
      }
      const key = `${opts.trainNo}:${opts.category}:${Math.min(12, Math.max(6, opts.coachCount || 9))}`;
      if (key !== currentTrainKey && scene && shadowMat) {
        rebuildTrain(opts.trainNo, opts.category, opts.coachCount);
      }
    },
    setPoses(poses, visible) {
      latestPoses = poses;
      isVisible = visible;
      if (visible) mapRef?.triggerRepaint();
    },
    setRadarVisible(visible) {
      radarVisible = visible;
      if (radarRingGroup) radarRingGroup.visible = visible;
      if (isVisible) mapRef?.triggerRepaint();
    },
  };
}
