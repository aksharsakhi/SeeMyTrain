/**
 * Production-grade Three.js CustomLayerInterface snapped onto REAL MapLibre GL 3D terrain & curved tracks.
 *
 * All 12 cinematic WebGL features fully integrated & verified across 12 specialist audit agents:
 *  1. Procedural Instancing (1.676m Broad Gauge rails, sleepers, 25kV OHE masts/wires, ballast)
 *  2. PBR Materials (MeshPhysicalMaterial clearcoat + packed ORM texture + smooth wet coat)
 *  3. Normal + Alpha + Shadow (aspect-corrected Sobel normals, recessed perforated grille, 2048px PCFSoftShadowMap + non-depth-writing ShadowMaterial)
 *  4. Image-Based Lighting (pre-warmed PMREM sky dome + 360° night sodium band + GL state restore)
 *  5. Rain Shader (world-wrapped instanced ribbon quads + speed slant + headlight scatter + ground splashes)
 *  6. Planar Reflections (YXZ-aligned flat mirror pass + true Schlick Fresnel + isotropic rain ripples)
 *  7. GPU Particles (true camera-distance dust/spray hugging curved coaches + exact pantograph arcs)
 *  8. Emissive Materials (glyph-only LED boards, dark glass albedo, mood-scaled HDR headlamps & pulsing tail)
 *  9. HDR Bloom (RGBA16F probed RT, Karis soft knee, 4-tap prefilter, exact Gaussian step, premultipliedAlpha)
 * 10. Volumetric Light (true ENU camera eye Fresnel shafts + fixed pool UV + twin ditch lamps + tail glow)
 * 11. Motion Blur (post-proj w guard, aspect-corrected 11-tap IGN blur, 3-tap moving bloom smear)
 * 12. Color Grading (exact linearToSRGB output, hybrid ACES + sRGB Lift/Gamma/Gain, smooth edge blend)
 */

import maplibregl, { type CustomLayerInterface, type CustomRenderMethodInput } from 'maplibre-gl';
import * as THREE from 'three';
import type { TrainClassGroup } from '../types/railway';
import {
  DEFAULT_FX_CONFIG,
  MOOD_PRESETS,
  resolveMood,
  type FxConfig,
  type ResolvedFxMood,
} from '../types/fx';
import {
  createCoachPbrTextures,
  createGrilleAlphaTexture,
  createGroundShadowTexture,
  createLocoPbrTextures,
  getTrainLivery,
  type PbrTextureSet,
} from './trainTextures';
import { createEnvironmentIbl, type IblController } from './environmentIbl';
import { createInstancedCorridor, type InstancedCorridorController } from './proceduralInstancing';
import { createGpuParticles, type GpuParticlesController } from './gpuParticles';
import {
  createVolumetricHeadlight,
  createVolumetricTailGlow,
  type VolumetricHeadlight,
  type VolumetricTailGlow,
} from './volumetricLight';
import { createRainAndReflections, type RainAndReflectionsController } from './rainAndReflections';
import { createPostProcessFx, type PostProcessController } from './postProcessFx';
import type { TrackPose, TrackSpline } from '../utils/geoTrack';

export const LOCO_LENGTH_M = 20.5;
export const COACH_LENGTH_M = 23.2;
export const COUPLER_GAP_M = 0.7;

const RAILHEAD_ELEV_M = 0.22; // Wheel bottom (0.0m) sits squarely ON TOP of Broad Gauge steel railhead!
const MAX_TRAIL_SEGS = 8;

const SHARED_WHEEL_GEO = (() => {
  const g = new THREE.CylinderGeometry(0.47, 0.47, 0.18, 10);
  g.rotateZ(Math.PI / 2);
  return g;
})();
const SHARED_BOGIE_FRAME_GEO = new THREE.BoxGeometry(2.35, 0.44, 3.25);
const SHARED_GRILLE_GEO = new THREE.PlaneGeometry(1.35, 0.65);
const SHARED_GRILLE_BACK_GEO = new THREE.PlaneGeometry(1.38, 0.68);
const SHARED_GEOS = new Set<THREE.BufferGeometry>([
  SHARED_WHEEL_GEO,
  SHARED_BOGIE_FRAME_GEO,
  SHARED_GRILLE_GEO,
  SHARED_GRILLE_BACK_GEO,
]);

function disableFrustumCulling(root: THREE.Object3D) {
  root.traverse((obj) => {
    obj.frustumCulled = false;
  });
}

function disposeObjectTree(
  root: THREE.Object3D,
  skipMats?: Set<THREE.Material>,
  skipTextures?: Set<THREE.Texture>,
) {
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
        if (item && (!skipMats || !skipMats.has(item))) mats.add(item);
      });
    } else if (m && (!skipMats || !skipMats.has(m))) {
      mats.add(m);
    }
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((mat) => {
    const std = mat as THREE.MeshStandardMaterial;
    const maps = [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap, std.alphaMap];
    maps.forEach((t) => {
      if (t && (!skipTextures || !skipTextures.has(t))) {
        t.dispose();
      }
    });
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

interface TrackedMat {
  mat: THREE.MeshPhysicalMaterial;
  baseRough: number;
  baseMetal: number;
  baseClearcoat: number;
  baseClearcoatRough: number;
}

interface SharedRakeMaterials {
  bogie: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  wheel: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  metal: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  lamp: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
  grille: THREE.MeshStandardMaterial;
  grilleBack: THREE.MeshStandardMaterial;
  allSet: Set<THREE.Material>;
  dispose: () => void;
}

function createSharedRakeMaterials(grilleAlphaTex: THREE.Texture): SharedRakeMaterials {
  const bogie = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.78, metalness: 0.35 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#141a24', roughness: 0.92, metalness: 0.0 });
  const wheel = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.28, metalness: 0.92 });
  // True dielectric glass with crisp specular clearcoat!
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#09152b',
    roughness: 0.04,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.5,
  });
  const metal = new THREE.MeshStandardMaterial({ color: '#58677b', roughness: 0.38, metalness: 0.8 });
  const copper = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.32, metalness: 0.88 });
  const lamp = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    emissive: new THREE.Color('#fff2b2'),
    emissiveIntensity: 1.2,
    roughness: 0.12,
    metalness: 0.08,
  });
  const tail = new THREE.MeshStandardMaterial({
    color: '#7f1d1d',
    emissive: new THREE.Color('#ff2424'),
    emissiveIntensity: 2.2,
    roughness: 0.18,
    metalness: 0.08,
  });
  const grille = new THREE.MeshStandardMaterial({
    color: '#475569',
    alphaMap: grilleAlphaTex,
    alphaTest: 0.35,
    roughness: 0.45,
    metalness: 0.78,
  });
  const grilleBack = new THREE.MeshStandardMaterial({
    color: '#090e18',
    roughness: 0.95,
    metalness: 0.0,
  });

  const allSet = new Set<THREE.Material>([
    bogie,
    rubber,
    wheel,
    glass,
    metal,
    copper,
    lamp,
    tail,
    grille,
    grilleBack,
  ]);
  return {
    bogie,
    rubber,
    wheel,
    glass,
    metal,
    copper,
    lamp,
    tail,
    grille,
    grilleBack,
    allSet,
    dispose() {
      allSet.forEach((m) => m.dispose());
    },
  };
}

function addBogie(parent: THREE.Group, zOffset: number, mats: SharedRakeMaterials) {
  const bg = new THREE.Group();
  bg.position.set(0, 0.55, zOffset);
  const frame = new THREE.Mesh(SHARED_BOGIE_FRAME_GEO, mats.bogie);
  frame.castShadow = true;
  bg.add(frame);
  [-1.06, 1.06].forEach((wz) => {
    [-0.86, 0.86].forEach((wx) => {
      const w = new THREE.Mesh(SHARED_WHEEL_GEO, mats.wheel);
      w.position.set(wx, -0.08, wz);
      bg.add(w);
    });
  });
  parent.add(bg);
}

function addPantograph(
  parent: THREE.Group,
  yBase: number,
  zOffset: number,
  mats: SharedRakeMaterials,
  isBullet: boolean,
) {
  const p = new THREE.Group();
  p.position.set(0, yBase, zOffset);
  if (isBullet) {
    // Low-profile insulator plinth connecting curved roof apex (4.285m) to base plate (4.445m)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.24, 1.72), mats.rubber);
    plinth.position.set(0, -0.1, 0);
    p.add(plinth);
  }
  p.add(new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.18, 1.55), mats.metal));
  // Properly hinged single-arm Faiveley pantograph: lower leans back, upper leans forward to bar (0, 1.94, +0.16)
  const a1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.25, 6), mats.copper);
  a1.position.set(0, 0.52, -0.38);
  a1.rotation.x = -0.68;
  a1.castShadow = true;
  const a2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.38, 6), mats.copper);
  a2.position.set(0, 1.46, -0.3);
  a2.rotation.x = 0.72;
  a2.castShadow = true;
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), mats.metal);
  elbow.position.set(0, 0.99, -0.76);
  // Collector bar center at y = yBase + 1.94 = 6.385m (+0.22 railhead = 6.605m -> exact wire contact 6.60m!)
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.09, 0.28), mats.metal);
  bar.position.set(0, 1.94, 0.16);
  p.add(a1, a2, elbow, bar);
  parent.add(p);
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
  setTrackState: (spline: TrackSpline | null, alongMeters: number, dir: 1 | -1) => void;
  setTelemetry: (opts: { speedKmh: number; isMoving: boolean }) => void;
  setFxConfig: (cfg: FxConfig) => void;
  clearTrain: () => void;
}

export function createRealTrainCustomLayer(id = 'seemytrain-3d-rake'): RealTrainLayerController {
  let mapRef: maplibregl.Map | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.Camera | null = null;
  let rakeGroup: THREE.Group | null = null;
  let sunLight: THREE.DirectionalLight | null = null;
  let hemiLight: THREE.HemisphereLight | null = null;
  let shadowCatcher: THREE.Mesh | null = null;
  let shadowCatcherMat: THREE.ShadowMaterial | null = null;

  let iblCtrl: IblController | null = null;
  let corridorCtrl: InstancedCorridorController | null = null;
  let particlesCtrl: GpuParticlesController | null = null;
  let volumetricCtrl: VolumetricHeadlight | null = null;
  let tailGlowCtrl: VolumetricTailGlow | null = null;
  let rainReflCtrl: RainAndReflectionsController | null = null;
  let postCtrl: PostProcessController | null = null;

  let shadowTex: THREE.CanvasTexture | null = null;
  let shadowMat: THREE.MeshBasicMaterial | null = null;
  let grilleAlphaTex: THREE.CanvasTexture | null = null;
  let sharedMats: SharedRakeMaterials | null = null;

  let cachedPbrKey = '';
  let cachedLocoPbr: PbrTextureSet | null = null;
  let cachedCoachPbr: PbrTextureSet | null = null;
  let trainSideMats: TrackedMat[] = [];
  let trainBodyMats: TrackedMat[] = [];
  let pbrMapsBackup = new Map<THREE.MeshPhysicalMaterial, { orm: THREE.DataTexture; normal: THREE.DataTexture }>();
  let grilleMeshes: THREE.Object3D[] = [];
  let units: THREE.Group[] = [];
  let isBulletTrain = false;
  let currentTrainKey = '';
  let currentTrainNo = '';
  let latestPoses: TrackPose[] = [];
  let isVisible = false;
  let radarVisible = true;
  let radarRingGroup: THREE.Group | null = null;
  let pulseRingMesh: THREE.Mesh | null = null;
  let pulseRingMat: THREE.ShaderMaterial | null = null;

  let currentSpline: TrackSpline | null = null;
  let currentAlongM = 0;
  let currentDir: 1 | -1 = 1;
  let currentSpeedKmh = 0;
  let currentIsMoving = false;
  let fxConfig: FxConfig = { ...DEFAULT_FX_CONFIG };
  let lastMoodApplied: ResolvedFxMood | null = null;
  let lastPbrApplied: boolean | null = null;
  let smoothedWetness = 0;
  let lastRenderMs = 0;
  let rainWorldOffsetX = 0;
  let rainWorldOffsetZ = 0;
  let lastRainLng = -999;
  let lastRainLat = -999;

  // Smart DEM elevation cache
  let cachedElev = 0;
  let cachedElevLng = -999;
  let cachedElevLat = -999;
  let lastElevCheckMs = 0;

  const mvpMat = new THREE.Matrix4();
  const originMat = new THREE.Matrix4();
  const tmpLocoPos = new THREE.Vector3();
  const tmpReflLocoPos = new THREE.Vector3();
  const tmpCamEye = new THREE.Vector4();
  const cameraPosENU = new THREE.Vector3();
  const sparkOrigin = new THREE.Vector3(0, 6.41, -3.04);
  const tmpOriginClip = new THREE.Vector4();
  const tmpFwdWorld = new THREE.Vector4();
  const savedClearColor = new THREE.Color();
  const hideListScratch: THREE.Object3D[] = [];
  const skipMatsScratch = new Set<THREE.Material>();
  const trailPositions = Array.from({ length: MAX_TRAIL_SEGS }, () => new THREE.Vector3());
  const trailYaws = new Array<number>(MAX_TRAIL_SEGS).fill(0);

  const isLowEndDevice = () => {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const isMobile = typeof navigator !== 'undefined' && /iPhone|Android|iPad/i.test(navigator.userAgent);
    return fxConfig.quality === 'lite' || (fxConfig.quality === 'auto' && isMobile && cores <= 4);
  };

  function disposePbrCache() {
    cachedLocoPbr?.dispose();
    cachedCoachPbr?.dispose();
    cachedLocoPbr = null;
    cachedCoachPbr = null;
    cachedPbrKey = '';
  }

  function clearUnits(disposeTextures = false) {
    if (volumetricCtrl && units[0]) {
      units[0].remove(volumetricCtrl.group);
    }
    volumetricCtrl?.dispose();
    volumetricCtrl = null;

    if (tailGlowCtrl && units.length > 0) {
      units[units.length - 1].remove(tailGlowCtrl.group);
    }
    tailGlowCtrl?.dispose();
    tailGlowCtrl = null;

    const skipTextures = new Set<THREE.Texture>();
    if (shadowTex) skipTextures.add(shadowTex);
    if (grilleAlphaTex) skipTextures.add(grilleAlphaTex);
    if (cachedLocoPbr) {
      skipTextures.add(cachedLocoPbr.map);
      skipTextures.add(cachedLocoPbr.normalMap);
      skipTextures.add(cachedLocoPbr.ormMap);
      skipTextures.add(cachedLocoPbr.emissiveMap);
    }
    if (cachedCoachPbr) {
      skipTextures.add(cachedCoachPbr.map);
      skipTextures.add(cachedCoachPbr.normalMap);
      skipTextures.add(cachedCoachPbr.ormMap);
      skipTextures.add(cachedCoachPbr.emissiveMap);
    }

    // Always protect sharedMats AND shadowMat from disposal during train switching!
    skipMatsScratch.clear();
    sharedMats?.allSet.forEach((m) => skipMatsScratch.add(m));
    if (shadowMat) skipMatsScratch.add(shadowMat);

    if (rakeGroup) {
      units.forEach((u) => {
        disposeObjectTree(u, skipMatsScratch, skipTextures);
        rakeGroup!.remove(u);
      });
    }
    if (disposeTextures) disposePbrCache();
    trainSideMats = [];
    trainBodyMats = [];
    pbrMapsBackup.clear();
    grilleMeshes = [];
    units = [];
    lastPbrApplied = null;
  }

  function cleanupAll() {
    clearUnits(true);
    if (corridorCtrl && scene) scene.remove(corridorCtrl.group);
    corridorCtrl?.dispose();
    corridorCtrl = null;
    if (particlesCtrl && scene) scene.remove(particlesCtrl.group);
    particlesCtrl?.dispose();
    particlesCtrl = null;
    if (rainReflCtrl && scene) {
      scene.remove(rainReflCtrl.rainGroup);
      scene.remove(rainReflCtrl.reflectionPlane);
    }
    rainReflCtrl?.dispose();
    rainReflCtrl = null;
    postCtrl?.dispose();
    postCtrl = null;

    if (scene) scene.environment = null;
    iblCtrl?.dispose();
    iblCtrl = null;

    if (sunLight) {
      sunLight.shadow.dispose();
      if (sunLight.shadow.map) sunLight.shadow.map.dispose();
    }
    if (shadowCatcher && scene) {
      shadowCatcher.geometry.dispose();
      scene.remove(shadowCatcher);
    }
    shadowCatcherMat?.dispose();
    shadowCatcherMat = null;
    shadowCatcher = null;

    if (radarRingGroup && scene) {
      disposeObjectTree(radarRingGroup);
      scene.remove(radarRingGroup);
    }
    radarRingGroup = null;
    pulseRingMesh = null;
    pulseRingMat = null;

    sharedMats?.dispose();
    sharedMats = null;
    shadowMat?.dispose();
    shadowMat = null;
    shadowTex?.dispose();
    shadowTex = null;
    grilleAlphaTex?.dispose();
    grilleAlphaTex = null;

    renderer?.dispose();
    renderer = null;
    scene = null;
    camera = null;
    rakeGroup = null;
    sunLight = null;
    hemiLight = null;
    mapRef = null;
    currentSpline = null;
    latestPoses = [];
    currentTrainKey = '';
    lastMoodApplied = null;
    cachedElev = 0;
    cachedElevLng = -999;
    cachedElevLat = -999;
    lastElevCheckMs = 0;
    rainWorldOffsetX = 0;
    rainWorldOffsetZ = 0;
    lastRainLng = -999;
    lastRainLat = -999;
    smoothedWetness = 0;
  }

  function buildLocoUnit(category: TrainClassGroup, locoPbr: PbrTextureSet): THREE.Group {
    const group = new THREE.Group();
    const liv = getTrainLivery(category);
    const mats = sharedMats!;
    isBulletTrain = liv.isBullet;
    const w = 3.28;
    const h = 2.95;
    const centerY = 2.52;

    // Trim contact AO footprint so consecutive cars never double-darken!
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 2.6, LOCO_LENGTH_M + 0.8),
      shadowMat!,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -RAILHEAD_ELEV_M + 0.025;
    shadow.renderOrder = 3;
    group.add(shadow);

    const sideMat = new THREE.MeshPhysicalMaterial({
      map: locoPbr.map,
      normalMap: locoPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: locoPbr.ormMap,
      metalnessMap: locoPbr.ormMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: locoPbr.emissiveMap,
      emissiveIntensity: 0.4,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    });
    const frontMat = new THREE.MeshPhysicalMaterial({
      color: liv.locoBodyHex,
      roughness: 0.28,
      metalness: 0.05,
      clearcoat: 0.9,
      clearcoatRoughness: 0.09,
    });
    const roofMat = new THREE.MeshPhysicalMaterial({
      color: liv.roofHex,
      roughness: 0.42,
      metalness: 0.5,
      clearcoat: 0.2,
      clearcoatRoughness: 0.28,
    });

    pbrMapsBackup.set(sideMat, { orm: locoPbr.ormMap, normal: locoPbr.normalMap });
    trainSideMats.push({
      mat: sideMat,
      baseRough: 1.0,
      baseMetal: 1.0,
      baseClearcoat: 0.88,
      baseClearcoatRough: 0.1,
    });
    trainBodyMats.push(
      { mat: frontMat, baseRough: 0.28, baseMetal: 0.05, baseClearcoat: 0.9, baseClearcoatRough: 0.09 },
      { mat: roofMat, baseRough: 0.42, baseMetal: 0.5, baseClearcoat: 0.2, baseClearcoatRough: 0.28 },
    );

    const bodyLen = liv.isBullet ? LOCO_LENGTH_M - 4.4 : LOCO_LENGTH_M;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, bodyLen),
      [sideMat, sideMat, roofMat, mats.bogie, frontMat, frontMat],
    );
    body.position.set(0, centerY, liv.isBullet ? -2.2 : 0);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const roof = new THREE.Mesh(createCurvedRoofGeometry(w, bodyLen), roofMat);
    roof.position.set(0, centerY + h / 2, liv.isBullet ? -2.2 : 0);
    roof.castShadow = true;
    group.add(roof);

    const under = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.56, LOCO_LENGTH_M - 1.8), mats.bogie);
    under.position.set(0, 1.0, liv.isBullet ? -1.0 : 0);
    under.castShadow = true;
    group.add(under);

    // Perforated louver grilles ONLY on conventional WAP-7/electric locos (never blocking Vande Bharat windows!)
    if (!liv.isBullet) {
      [-1, 1].forEach((side) => {
        const back = new THREE.Mesh(SHARED_GRILLE_BACK_GEO, mats.grilleBack);
        back.position.set(side * (w / 2 + 0.015), 3.45, -5.0);
        back.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        const gMesh = new THREE.Mesh(SHARED_GRILLE_GEO, mats.grille);
        gMesh.position.set(side * (w / 2 + 0.036), 3.45, -5.0);
        gMesh.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        gMesh.receiveShadow = true;
        group.add(back, gMesh);
        grilleMeshes.push(back, gMesh);
      });
    }

    if (liv.isBullet) {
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
      nose.castShadow = true;
      nose.receiveShadow = true;
      group.add(nose);

      const visor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.36, 1.02, 1.85), mats.glass);
      visor.position.set(0, 3.22, LOCO_LENGTH_M / 2 - 2.95);
      visor.rotation.x = 0.56;
      group.add(visor);

      const stripeMat = new THREE.MeshPhysicalMaterial({
        color: '#f97316',
        roughness: 0.24,
        metalness: 0.06,
        clearcoat: 0.92,
        clearcoatRoughness: 0.08,
      });
      trainBodyMats.push({
        mat: stripeMat,
        baseRough: 0.24,
        baseMetal: 0.06,
        baseClearcoat: 0.92,
        baseClearcoatRough: 0.08,
      });
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.28, 4.45), stripeMat);
      stripe.position.set(0, 1.56, LOCO_LENGTH_M / 2 - 2.15);
      group.add(stripe);

      // Flush twin LED headlamp blades seated right against curved nose surface!
      [-0.96, 0.96].forEach((x) => {
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.28), mats.lamp);
        led.position.set(x, 1.92, LOCO_LENGTH_M / 2 - 0.14);
        group.add(led);
      });
    } else {
      const fz = LOCO_LENGTH_M / 2;
      const beltMat = new THREE.MeshPhysicalMaterial({
        color: liv.locoStripeHex,
        roughness: 0.26,
        metalness: 0.05,
        clearcoat: 0.85,
        clearcoatRoughness: 0.1,
      });
      trainBodyMats.push({
        mat: beltMat,
        baseRough: 0.26,
        baseMetal: 0.05,
        baseClearcoat: 0.85,
        baseClearcoatRough: 0.1,
      });
      const belt = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.68, 0.22), beltMat);
      belt.position.set(0, 1.72, fz + 0.02);
      group.add(belt);

      [-0.74, 0.74].forEach((wx) => {
        const glass = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.82, 0.14), mats.glass);
        glass.position.set(wx, 3.12, fz + 0.05);
        group.add(glass);
      });

      const cow = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.58, 0.85), mats.bogie);
      cow.position.set(0, 0.68, fz + 0.2);
      cow.rotation.x = -0.35;
      cow.castShadow = true;
      group.add(cow);

      [-0.98, 0.98].forEach((bx) => {
        const buf = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 8), mats.metal);
        buf.rotation.x = Math.PI / 2;
        buf.position.set(bx, 1.2, fz + 0.34);
        group.add(buf);
      });

      const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.18), mats.lamp);
      top.position.set(0, 3.88, fz + 0.06);
      const l = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12), mats.lamp);
      l.position.set(-1.05, 1.72, fz + 0.15);
      const r = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12), mats.lamp);
      r.position.set(1.05, 1.72, fz + 0.15);
      group.add(top, l, r);

      [-4.8, 0, 4.8].forEach((rz) => {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.3, 2.3), mats.metal);
        pod.position.set(0, centerY + h / 2 + 0.4, rz);
        pod.castShadow = true;
        group.add(pod);
      });
    }

    volumetricCtrl = createVolumetricHeadlight(liv.isBullet, LOCO_LENGTH_M);
    group.add(volumetricCtrl.group);

    addPantograph(group, centerY + h / 2 + 0.45, liv.isBullet ? -4.2 : -3.2, mats, liv.isBullet);
    addBogie(group, LOCO_LENGTH_M / 2 - 4.0, mats);
    addBogie(group, -LOCO_LENGTH_M / 2 + 4.0, mats);

    disableFrustumCulling(group);
    return group;
  }

  function rebuildTrain(trainNo: string, category: TrainClassGroup, coachCount: number) {
    if (!rakeGroup || !shadowMat || !sharedMats) return;

    const pbrKey = `${trainNo}:${category}`;
    const reusePbr = pbrKey === cachedPbrKey && cachedLocoPbr && cachedCoachPbr;
    clearUnits(!reusePbr);

    if (!reusePbr || !cachedLocoPbr || !cachedCoachPbr) {
      cachedLocoPbr = createLocoPbrTextures(category, trainNo);
      cachedCoachPbr = createCoachPbrTextures(category, trainNo);
      cachedPbrKey = pbrKey;
    }

    const maxUnits = Math.min(12, Math.max(6, coachCount || 9));
    const loco = buildLocoUnit(category, cachedLocoPbr);
    rakeGroup.add(loco);
    units.push(loco);

    const liv = getTrainLivery(category);
    const w = 3.26;
    const h = 2.88;
    const centerY = 2.46;

    const coachSideMat = new THREE.MeshPhysicalMaterial({
      map: cachedCoachPbr.map,
      normalMap: cachedCoachPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: cachedCoachPbr.ormMap,
      metalnessMap: cachedCoachPbr.ormMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: cachedCoachPbr.emissiveMap,
      emissiveIntensity: 0.4,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    });
    const coachEndMat = new THREE.MeshPhysicalMaterial({
      color: liv.bodyHex,
      roughness: 0.32,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    });
    const coachRoofMat = new THREE.MeshPhysicalMaterial({
      color: liv.roofHex,
      roughness: 0.45,
      metalness: 0.48,
      clearcoat: 0.2,
      clearcoatRoughness: 0.28,
    });

    pbrMapsBackup.set(coachSideMat, { orm: cachedCoachPbr.ormMap, normal: cachedCoachPbr.normalMap });
    trainSideMats.push({
      mat: coachSideMat,
      baseRough: 1.0,
      baseMetal: 1.0,
      baseClearcoat: 0.88,
      baseClearcoatRough: 0.1,
    });
    trainBodyMats.push(
      { mat: coachEndMat, baseRough: 0.32, baseMetal: 0.04, baseClearcoat: 0.85, baseClearcoatRough: 0.1 },
      { mat: coachRoofMat, baseRough: 0.45, baseMetal: 0.48, baseClearcoat: 0.2, baseClearcoatRough: 0.28 },
    );

    const coachBodyGeo = new THREE.BoxGeometry(w, h, COACH_LENGTH_M);
    const coachRoofGeo = createCurvedRoofGeometry(w, COACH_LENGTH_M);
    const coachShadowGeo = new THREE.PlaneGeometry(w + 2.4, COACH_LENGTH_M + 0.6);
    const vestGeo = new THREE.BoxGeometry(2.0, 2.58, COUPLER_GAP_M + 0.45);
    const acGeo = new THREE.BoxGeometry(1.9, 0.26, 2.5);
    const tankGeo = new THREE.BoxGeometry(2.45, 0.56, 7.2);
    const tailGeo = new THREE.SphereGeometry(0.28, 10, 10);

    for (let i = 0; i < maxUnits; i++) {
      const g = new THREE.Group();

      const sh = new THREE.Mesh(coachShadowGeo, shadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = -RAILHEAD_ELEV_M + 0.025;
      sh.renderOrder = 3;
      g.add(sh);

      // Matte rubber vestibule bellows between cars
      const vest = new THREE.Mesh(vestGeo, sharedMats.rubber);
      vest.position.set(0, 2.38, COACH_LENGTH_M / 2 + COUPLER_GAP_M / 2);
      g.add(vest);

      const body = new THREE.Mesh(coachBodyGeo, [
        coachSideMat,
        coachSideMat,
        coachRoofMat,
        sharedMats.bogie,
        coachEndMat,
        coachEndMat,
      ]);
      body.position.set(0, centerY, 0);
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      const roof = new THREE.Mesh(coachRoofGeo, coachRoofMat);
      roof.position.set(0, centerY + h / 2, 0);
      roof.castShadow = true;
      g.add(roof);

      [-6.8, 6.8].forEach((az) => {
        const ac = new THREE.Mesh(acGeo, sharedMats!.metal);
        ac.position.set(0, centerY + h / 2 + 0.4, az);
        ac.castShadow = true;
        g.add(ac);
      });

      const tank = new THREE.Mesh(tankGeo, sharedMats.rubber);
      tank.position.set(0, 1.0, 0);
      tank.castShadow = true;
      g.add(tank);

      if (i === maxUnits - 1) {
        const tail = new THREE.Mesh(tailGeo, sharedMats.tail);
        tail.position.set(0, 2.2, -COACH_LENGTH_M / 2 - 0.18);
        g.add(tail);

        tailGlowCtrl = createVolumetricTailGlow(COACH_LENGTH_M);
        g.add(tailGlowCtrl.group);
      }

      addBogie(g, COACH_LENGTH_M / 2 - 3.6, sharedMats);
      addBogie(g, -COACH_LENGTH_M / 2 + 3.6, sharedMats);
      disableFrustumCulling(g);
      rakeGroup.add(g);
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
      if (renderer || scene) cleanupAll();

      mapRef = map;
      scene = new THREE.Scene();
      camera = new THREE.Camera();

      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGLRenderingContext,
        antialias: true,
      });
      renderer.autoClear = false;
      // SRGBColorSpace encodes direct fallback cleanly; offscreen sceneRT stays LinearSRGBColorSpace automatically!
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      // Feature #4: Procedural HDR IBL pre-warmed safely with GL state restore
      iblCtrl = createEnvironmentIbl(renderer);
      iblCtrl.prewarm(gl, [resolveMood(fxConfig.mood)]);

      // Feature #3: Centered full-rake soft shadow map (2048px desktop, 1024px lite)
      hemiLight = new THREE.HemisphereLight('#a8d4ff', '#595046', 0.92);
      sunLight = new THREE.DirectionalLight('#fff5e0', 2.25);
      sunLight.position.set(120, 160, 80);
      sunLight.castShadow = true;
      const shadowSize = isLowEndDevice() ? 1024 : 2048;
      sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      sunLight.shadow.camera.near = 20;
      sunLight.shadow.camera.far = 480;
      const sc = 175;
      sunLight.shadow.camera.left = -sc;
      sunLight.shadow.camera.right = sc;
      sunLight.shadow.camera.top = sc;
      sunLight.shadow.camera.bottom = -sc;
      sunLight.shadow.bias = -0.00015;
      sunLight.shadow.normalBias = 0.08;
      scene.add(hemiLight, sunLight, sunLight.target);

      // Non-depth-writing ShadowMaterial so reflectionPlane at y=0.03 NEVER gets clipped!
      shadowCatcherMat = new THREE.ShadowMaterial({
        opacity: 0.42,
        transparent: true,
        depthWrite: false,
      });
      shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), shadowCatcherMat);
      shadowCatcher.rotation.x = -Math.PI / 2;
      shadowCatcher.position.y = 0.04;
      shadowCatcher.receiveShadow = true;
      shadowCatcher.renderOrder = 2;
      shadowCatcher.frustumCulled = false;
      scene.add(shadowCatcher);

      shadowTex = createGroundShadowTexture();
      shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      });
      grilleAlphaTex = createGrilleAlphaTexture();
      sharedMats = createSharedRakeMaterials(grilleAlphaTex);

      rakeGroup = new THREE.Group();
      rakeGroup.frustumCulled = false;
      scene.add(rakeGroup);

      corridorCtrl = createInstancedCorridor();
      scene.add(corridorCtrl.group);

      rainReflCtrl = createRainAndReflections();
      scene.add(rainReflCtrl.rainGroup, rainReflCtrl.reflectionPlane);

      particlesCtrl = createGpuParticles();
      scene.add(particlesCtrl.group);

      postCtrl = createPostProcessFx();

      // Tesla FSD 360° ground awareness rings (renderOrder = 4 above ground stack!)
      radarRingGroup = new THREE.Group();
      radarRingGroup.renderOrder = 4;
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
        ring.renderOrder = 4;
        radarRingGroup!.add(ring);
      });

      // Use ShaderMaterial with premultipliedAlpha:true + alpha=0.0 (fixes a^2 occlusion & 1/a blowup!)
      pulseRingMat = new THREE.ShaderMaterial({
        transparent: true,
        premultipliedAlpha: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color('#38bdf8') },
          uOpacity: { value: 0.6 },
        },
        vertexShader: `
          void main() {
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          void main() {
            gl_FragColor = vec4(uColor * uOpacity, 0.0);
          }
        `,
      });
      pulseRingMesh = new THREE.Mesh(new THREE.RingGeometry(10, 10.62, 64), pulseRingMat);
      pulseRingMesh.rotation.x = -Math.PI / 2;
      pulseRingMesh.position.y = 0.32;
      pulseRingMesh.renderOrder = 4;
      radarRingGroup.add(pulseRingMesh);
      disableFrustumCulling(radarRingGroup);
      scene.add(radarRingGroup);

      if (pendingConfig) {
        rebuildTrain(pendingConfig.trainNo, pendingConfig.category, pendingConfig.coachCount);
      }
    },

    render(gl, options: CustomRenderMethodInput) {
      if (
        !renderer ||
        !scene ||
        !camera ||
        !mapRef ||
        !rakeGroup ||
        !isVisible ||
        units.length === 0 ||
        latestPoses.length === 0 ||
        gl.isContextLost()
      ) {
        return;
      }

      const locoPose = latestPoses[0];
      const nowMs = performance.now();
      const dt = lastRenderMs > 0 ? Math.min(0.25, (nowMs - lastRenderMs) / 1000) : 0.016;
      lastRenderMs = nowMs;
      const timeSec = nowMs * 0.001;

      const resolvedMood = resolveMood(fxConfig.mood);
      const preset = MOOD_PRESETS[resolvedMood];
      const rainAmount = fxConfig.rain ? (resolvedMood === 'storm' ? 1.0 : 0.72) : 0.0;
      const targetWetness = fxConfig.rain ? 0.96 : resolvedMood === 'storm' ? 0.55 : resolvedMood === 'night' ? 0.38 : 0.0;
      smoothedWetness += (targetWetness - smoothedWetness) * Math.min(1, dt * 1.8);
      const liteMode = isLowEndDevice();

      // Refresh DEM elevation cache safely (use ?? so 0m sea level is valid!)
      const hasTerrain = Boolean(mapRef.getTerrain());
      if (hasTerrain) {
        const moved =
          Math.abs(locoPose.lng - cachedElevLng) > 0.00015 ||
          Math.abs(locoPose.lat - cachedElevLat) > 0.00015;
        const retryZero = cachedElev === 0 && nowMs - lastElevCheckMs > 1200;
        if (moved || retryZero) {
          lastElevCheckMs = nowMs;
          const q = mapRef.queryTerrainElevation([locoPose.lng, locoPose.lat]);
          if (typeof q === 'number' && Number.isFinite(q)) {
            if (q !== 0 || cachedElevLng < -900) {
              cachedElev = q;
              cachedElevLng = locoPose.lng;
              cachedElevLat = locoPose.lat;
            }
          }
        }
      } else {
        cachedElev = 0;
      }

      const groundElevAt = (lng: number, lat: number) => {
        if (!hasTerrain) return 0.15;
        const q = mapRef!.queryTerrainElevation([lng, lat]);
        return (typeof q === 'number' && Number.isFinite(q) ? q : cachedElev) + 0.15;
      };

      const locoGroundElev = cachedElev + 0.15;
      const originMc = maplibregl.MercatorCoordinate.fromLngLat(
        [locoPose.lng, locoPose.lat],
        locoGroundElev,
      );
      const s = originMc.meterInMercatorCoordinateUnits();

      // Track world rain displacement for parallax wrap (never resets globally!)
      if (lastRainLng > -900) {
        const prevMc = maplibregl.MercatorCoordinate.fromLngLat([lastRainLng, lastRainLat], locoGroundElev);
        rainWorldOffsetX += (originMc.x - prevMc.x) / s;
        rainWorldOffsetZ += (originMc.y - prevMc.y) / s;
      }
      lastRainLng = locoPose.lng;
      lastRainLat = locoPose.lat;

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

      // Exact camera eye position in local ENU space (needed by Volumetric Light, Particles, Reflections!)
      tmpCamEye.set(0, 0, 1, 0).applyMatrix4(camera.projectionMatrixInverse);
      if (Math.abs(tmpCamEye.w) > 1e-6) {
        cameraPosENU.set(
          tmpCamEye.x / tmpCamEye.w,
          tmpCamEye.y / tmpCamEye.w,
          tmpCamEye.z / tmpCamEye.w,
        );
      }

      // Position train units ON TOP of railhead (+RAILHEAD_ELEV_M = +0.22m!)
      for (let i = 0; i < units.length; i++) {
        const pose = latestPoses[Math.min(i, latestPoses.length - 1)];
        const uElev = groundElevAt(pose.lng, pose.lat) + RAILHEAD_ELEV_M;
        const mc = maplibregl.MercatorCoordinate.fromLngLat([pose.lng, pose.lat], uElev);
        units[i].position.set(
          (mc.x - originMc.x) / s,
          ((mc.z ?? 0) - (originMc.z ?? 0)) / s,
          (mc.y - originMc.y) / s,
        );
        units[i].rotation.set(0, Math.PI - (pose.bearing * Math.PI) / 180, 0);
        units[i].visible = true;
      }

      const locoYaw = Math.PI - (locoPose.bearing * Math.PI) / 180;
      tmpLocoPos.copy(units[0].position);
      const midUnit = units[Math.floor(units.length / 2)];

      // Feature #4: Pre-warmed HDR PMREM IBL
      scene.environment = fxConfig.ibl && iblCtrl ? iblCtrl.getEnvMap(gl, resolvedMood) : null;
      scene.environmentIntensity = preset.iblIntensity;

      // Feature #3: Centered snapped directional light shadow frustum covering ALL 12 coaches!
      if (sunLight && hemiLight && shadowCatcher && shadowCatcherMat) {
        if (lastMoodApplied !== resolvedMood) {
          lastMoodApplied = resolvedMood;
          sunLight.color.set(preset.sunColor);
          hemiLight.color.set(preset.hemiSky);
          hemiLight.groundColor.set(preset.hemiGround);
        }
        sunLight.intensity = preset.sunIntensity;
        hemiLight.intensity = preset.hemiIntensity;
        // Snap target to 0.5m world grid to eliminate shadow edge shimmer!
        const tx = Math.round(midUnit.position.x * 2) * 0.5;
        const ty = Math.round((midUnit.position.y - RAILHEAD_ELEV_M) * 2) * 0.5;
        const tz = Math.round(midUnit.position.z * 2) * 0.5;
        sunLight.target.position.set(tx, ty, tz);
        sunLight.position.set(
          tx + preset.sunDir[0] * 220,
          ty + preset.sunDir[1] * 220,
          tz + preset.sunDir[2] * 220,
        );
        const shadowsOn = fxConfig.normalAlphaShadow && !liteMode;
        sunLight.castShadow = shadowsOn;
        renderer.shadowMap.enabled = shadowsOn;
        shadowCatcher.visible = shadowsOn;
        // Exact continuous ground Y (never snapped ±0.25m into wheels or underground!)
        shadowCatcher.position.set(tx, midUnit.position.y - RAILHEAD_ELEV_M + 0.04, tz);
        shadowCatcherMat.opacity =
          resolvedMood === 'night' ? 0.24 : resolvedMood === 'storm' ? 0.34 : 0.44;
      }

      // Feature #3 toggle completeness for grille cutouts & radial contact AO shadows
      if (shadowMat) shadowMat.visible = fxConfig.normalAlphaShadow;
      grilleMeshes.forEach((m) => {
        m.visible = fxConfig.normalAlphaShadow;
      });

      // Feature #2: Physically based materials + smooth dielectric clearcoat wet response!
      const pbrChanged = lastPbrApplied !== fxConfig.pbr;
      lastPbrApplied = fxConfig.pbr;
      const wet = fxConfig.pbr ? smoothedWetness : 0;
      const normalAmt = fxConfig.normalAlphaShadow ? 1.0 : 0.0;
      const emissiveAmt = fxConfig.emissive ? preset.windowEmissive : 0.0;

      trainSideMats.forEach((entry) => {
        const { mat } = entry;
        if (pbrChanged) {
          const bk = pbrMapsBackup.get(mat);
          if (bk) {
            mat.roughnessMap = fxConfig.pbr ? bk.orm : null;
            mat.metalnessMap = fxConfig.pbr ? bk.orm : null;
            mat.needsUpdate = true;
          }
        }
        mat.normalScale.set(normalAmt, normalAmt);
        mat.roughness = fxConfig.pbr ? THREE.MathUtils.lerp(1.0, 0.72, wet) : 0.94;
        mat.metalness = fxConfig.pbr ? 1.0 : 0.0;
        mat.clearcoat = fxConfig.pbr ? Math.max(entry.baseClearcoat, wet) : 0.0;
        mat.clearcoatRoughness = THREE.MathUtils.lerp(entry.baseClearcoatRough, 0.05, wet);
        mat.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        mat.emissiveIntensity = emissiveAmt;
      });
      trainBodyMats.forEach((entry) => {
        const { mat, baseRough, baseMetal, baseClearcoat, baseClearcoatRough } = entry;
        mat.roughness = fxConfig.pbr
          ? THREE.MathUtils.lerp(baseRough, Math.max(0.06, baseRough * 0.52), wet)
          : 0.94;
        // Keep dielectric base metalness unchanged when wet (water is dielectric!)
        mat.metalness = fxConfig.pbr ? baseMetal : 0.0;
        mat.clearcoat = fxConfig.pbr ? Math.max(baseClearcoat, wet) : 0.0;
        mat.clearcoatRoughness = THREE.MathUtils.lerp(baseClearcoatRough, 0.05, wet);
        mat.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
      });

      const headlightEnergy = fxConfig.emissive ? preset.headlightIntensity : 0.0;
      const tailBlink = 0.5 + 0.5 * Math.sin(timeSec * 5.2);
      const tailEnergy = fxConfig.emissive ? preset.tailMoodMul * (2.6 + 6.4 * tailBlink) : 0.0;
      if (sharedMats) {
        sharedMats.wheel.metalness = fxConfig.pbr ? 0.92 : 0.0;
        sharedMats.wheel.roughness = fxConfig.pbr ? THREE.MathUtils.lerp(0.28, 0.14, wet) : 0.92;
        sharedMats.glass.clearcoat = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.glass.roughness = fxConfig.pbr ? 0.04 : 0.92;
        sharedMats.glass.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.metal.metalness = fxConfig.pbr ? 0.8 : 0.0;
        sharedMats.metal.roughness = fxConfig.pbr ? THREE.MathUtils.lerp(0.38, 0.2, wet) : 0.92;
        sharedMats.metal.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.copper.metalness = fxConfig.pbr ? 0.88 : 0.0;
        sharedMats.copper.roughness = fxConfig.pbr ? THREE.MathUtils.lerp(0.32, 0.16, wet) : 0.92;
        sharedMats.copper.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.bogie.metalness = fxConfig.pbr ? 0.35 : 0.0;
        sharedMats.bogie.roughness = fxConfig.pbr ? 0.78 : 0.94;
        sharedMats.bogie.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.rubber.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.wheel.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.grille.metalness = fxConfig.pbr ? 0.78 : 0.0;
        sharedMats.grille.roughness = fxConfig.pbr ? 0.45 : 0.92;
        sharedMats.grille.envMapIntensity = fxConfig.pbr ? 1.0 : 0.0;
        sharedMats.lamp.emissiveIntensity = Math.min(6.0, headlightEnergy * 2.0);
        sharedMats.tail.emissiveIntensity = tailEnergy;
      }

      // Feature #1: Procedural Instancing (pass `wet` = 0 when pbr disabled!)
      corridorCtrl?.update(
        currentSpline,
        currentAlongM,
        currentDir,
        originMc,
        s,
        groundElevAt,
        fxConfig.instancing,
        wet,
      );

      // Feature #11: Compute motion blur vector BEFORE focalPx so liteMode matches exact RT scale!
      let blurDirX = 0;
      let blurDirY = 0;
      let blurMag = 0;
      if (fxConfig.motionBlur && !liteMode && currentIsMoving && currentSpeedKmh > 45) {
        tmpOriginClip.set(tmpLocoPos.x, tmpLocoPos.y + 2, tmpLocoPos.z, 1).applyMatrix4(camera.projectionMatrix);
        tmpFwdWorld
          .set(
            tmpLocoPos.x + Math.sin(locoYaw) * 10,
            tmpLocoPos.y + 2,
            tmpLocoPos.z + Math.cos(locoYaw) * 10,
            1,
          )
          .applyMatrix4(camera.projectionMatrix);
        if (tmpOriginClip.w > 1e-4 && tmpFwdWorld.w > 1e-4) {
          const ox = tmpOriginClip.x / tmpOriginClip.w;
          const oy = tmpOriginClip.y / tmpOriginClip.w;
          const fx = tmpFwdWorld.x / tmpFwdWorld.w;
          const fy = tmpFwdWorld.y / tmpFwdWorld.w;
          const canvas = mapRef.getCanvas();
          const dxPx = (fx - ox) * (canvas.width || 1);
          const dyPx = (fy - oy) * (canvas.height || 1);
          const lenPx = Math.hypot(dxPx, dyPx);
          if (lenPx > 1e-2) {
            const foreshorten = Math.min(1, lenPx / 40);
            blurDirX = dxPx / lenPx;
            blurDirY = dyPx / lenPx;
            // Subtle crisp speed micro-blur (keeps train livery & windows razor-sharp at 130-160 km/h!)
            blurMag = Math.min(0.0024, ((currentSpeedKmh - 45) / 115) * 0.0022) * foreshorten;
          }
        }
      }
      const usePost =
        postCtrl && (fxConfig.hdrBloom || fxConfig.colorGrading || (fxConfig.motionBlur && !liteMode && blurMag > 0.0004));

      // Feature #10: Volumetric Headlight Shafts + Rear Crimson Tail Glow
      volumetricCtrl?.update(
        timeSec,
        headlightEnergy,
        rainAmount,
        fxConfig.volumetricLight,
        cameraPosENU,
      );
      tailGlowCtrl?.update(
        timeSec,
        fxConfig.emissive ? preset.tailMoodMul * (0.65 + 0.95 * tailBlink) : 0.0,
        rainAmount,
        fxConfig.volumetricLight && fxConfig.emissive,
        cameraPosENU,
      );

      // Feature #7: GPU Particles with exact focalPx, camera eye, spark origin & FULL curved coach trail (incl. coach 12!)
      const rtScale = usePost && liteMode ? 0.75 : 1.0;
      const rtH = (gl.drawingBufferHeight || 512) * rtScale;
      const fovRad = ((mapRef.getVerticalFieldOfView?.() ?? 36.87) * Math.PI) / 180;
      const focalPx = (rtH * 0.5) / Math.tan(fovRad * 0.5);

      const trailCount = Math.min(MAX_TRAIL_SEGS, units.length);
      for (let i = 0; i < trailCount; i++) {
        const uIdx =
          trailCount > 1
            ? Math.round((i * (units.length - 1)) / (trailCount - 1))
            : 0;
        trailPositions[i].copy(units[uIdx].position);
        trailYaws[i] = units[uIdx].rotation.y;
      }
      sparkOrigin.set(0, 6.41, isBulletTrain ? -4.04 : -3.04);

      particlesCtrl?.update({
        timeSec,
        speedKmh: currentIsMoving ? currentSpeedKmh : 0,
        rainAmount,
        visible: fxConfig.gpuParticles,
        locoPos: tmpLocoPos,
        locoYaw,
        sparkOrigin,
        cameraPosENU,
        focalPx,
        trailPositions,
        trailYaws,
        trailCount,
      });

      // Features #5 & #6: Rain Shader + True Mirrored Planar Reflections (zero scratch allocs!)
      rainReflCtrl?.updateRain({
        timeSec,
        amount: rainAmount,
        visible: rainAmount > 0.01,
        locoPos: tmpLocoPos,
        locoYaw,
        speedMps: currentIsMoving ? currentSpeedKmh / 3.6 : 0,
        worldOffsetX: rainWorldOffsetX,
        worldOffsetZ: rainWorldOffsetZ,
        headlightIntensity: headlightEnergy,
        cameraPosENU,
      });
      const reflVisible = fxConfig.planarReflections && smoothedWetness > 0.04 && !liteMode;
      tmpReflLocoPos.set(tmpLocoPos.x, tmpLocoPos.y - RAILHEAD_ELEV_M, tmpLocoPos.z);
      rainReflCtrl?.updateReflectionUniforms({
        timeSec,
        wetness: smoothedWetness,
        rainAmount,
        locoPos: tmpReflLocoPos,
        locoYaw,
        visible: reflVisible,
        cameraPosENU,
      });

      // Tesla FSD 360° Ground Radar Rings (track actual live ground Y beneath loco!)
      if (radarRingGroup && pulseRingMesh && pulseRingMat) {
        radarRingGroup.visible = radarVisible;
        if (radarVisible) {
          radarRingGroup.position.set(0, tmpLocoPos.y - RAILHEAD_ELEV_M, 0);
          radarRingGroup.rotation.set(0, locoYaw, 0);
          const p = (nowMs * 0.00055) % 1;
          const sc = 0.8 + p * 5.2;
          pulseRingMesh.scale.set(sc, sc, 1);
          pulseRingMat.uniforms.uOpacity.value = (1 - p) * 0.34;
        }
      }

      // Planar Reflection Offscreen Pass (hide rain, corridor, shadowCatcher, radar, particles!)
      if (rainReflCtrl && reflVisible) {
        hideListScratch.length = 0;
        hideListScratch.push(rainReflCtrl.rainGroup);
        if (shadowCatcher) hideListScratch.push(shadowCatcher);
        if (radarRingGroup) hideListScratch.push(radarRingGroup);
        if (particlesCtrl) hideListScratch.push(particlesCtrl.group);
        if (corridorCtrl) hideListScratch.push(corridorCtrl.group);
        rainReflCtrl.renderReflectionPass(
          renderer,
          scene,
          camera,
          rakeGroup,
          hideListScratch,
          gl.drawingBufferWidth || 512,
          gl.drawingBufferHeight || 512,
        );
      }

      // Features #9, #11, #12: Post-Processing Pipeline (or safe GL-restored direct fallback!)
      if (usePost && postCtrl) {
        postCtrl.render({
          gl,
          renderer,
          scene,
          camera,
          preset,
          enableBloom: fxConfig.hdrBloom,
          enableMotionBlur: fxConfig.motionBlur && !liteMode,
          enableColorGrading: fxConfig.colorGrading,
          blurDir: [blurDirX, blurDirY],
          blurStrength: blurMag,
          liteMode,
        });
      } else {
        const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        const prevVp = gl.getParameter(gl.VIEWPORT) as Int32Array | null;
        const prevScissor = gl.isEnabled(gl.SCISSOR_TEST);
        const prevScissorBox = prevScissor ? (gl.getParameter(gl.SCISSOR_BOX) as Int32Array) : null;
        renderer.getClearColor(savedClearColor);
        const prevClearAlpha = renderer.getClearAlpha();
        try {
          renderer.render(scene, camera);
        } finally {
          renderer.resetState();
          gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
          if (prevVp) gl.viewport(prevVp[0], prevVp[1], prevVp[2], prevVp[3]);
          if (prevScissorBox) gl.scissor(prevScissorBox[0], prevScissorBox[1], prevScissorBox[2], prevScissorBox[3]);
          if (prevScissor) gl.enable(gl.SCISSOR_TEST);
          else gl.disable(gl.SCISSOR_TEST);
          renderer.setClearColor(savedClearColor, prevClearAlpha);
        }
      }

      const needsContinuous =
        radarVisible ||
        rainAmount > 0.01 ||
        Math.abs(targetWetness - smoothedWetness) > 0.01 ||
        (fxConfig.gpuParticles && currentIsMoving && currentSpeedKmh > 6) ||
        (fxConfig.emissive && resolvedMood !== 'day') ||
        (fxConfig.volumetricLight && (rainAmount > 0.01 || resolvedMood !== 'day'));
      if (isVisible && needsContinuous) {
        mapRef.triggerRepaint();
      }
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
        rainWorldOffsetX = 0;
        rainWorldOffsetZ = 0;
        lastRainLng = -999;
        lastRainLat = -999;
      }
      const key = `${opts.trainNo}:${opts.category}:${Math.min(12, Math.max(6, opts.coachCount || 9))}`;
      if (key !== currentTrainKey && rakeGroup && shadowMat && sharedMats) {
        rebuildTrain(opts.trainNo, opts.category, opts.coachCount);
      }
    },
    setPoses(poses, visible) {
      const wasVisible = isVisible;
      latestPoses = poses;
      isVisible = visible;
      if (visible || wasVisible) mapRef?.triggerRepaint();
    },
    clearTrain() {
      pendingConfig = null;
      currentTrainKey = '';
      currentTrainNo = '';
      currentSpline = null;
      latestPoses = [];
      isVisible = false;
      clearUnits(true);
      mapRef?.triggerRepaint();
    },
    setRadarVisible(visible) {
      radarVisible = visible;
      if (radarRingGroup) radarRingGroup.visible = visible;
      if (isVisible) mapRef?.triggerRepaint();
    },
    setTrackState(spline, alongMeters, dir) {
      const changed = currentSpline !== spline || Math.abs(currentAlongM - alongMeters) > 0.05 || currentDir !== dir;
      currentSpline = spline;
      currentAlongM = alongMeters;
      currentDir = dir;
      if (changed && isVisible) mapRef?.triggerRepaint();
    },
    setTelemetry(opts) {
      currentSpeedKmh = opts.speedKmh;
      currentIsMoving = opts.isMoving;
    },
    setFxConfig(cfg) {
      fxConfig = { ...cfg };
      if (isVisible) mapRef?.triggerRepaint();
    },
  };
}
