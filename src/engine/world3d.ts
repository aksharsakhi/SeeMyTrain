import * as THREE from 'three';
import type { AtmosphereMode, CameraMode, LiveTrainSnapshot, TrainDef } from '../types/railway';
import { buildIndianTrain, type BuiltTrain } from './trainMesh';
import {
  createBallastTexture,
  createStationBoardTexture,
  createTerrainTexture,
} from './trainTextures';
import { resolveAtmosphere } from '../utils/telemetry';

export interface World3DOptions {
  container: HTMLElement;
  train: TrainDef;
  isHero?: boolean;
  cameraMode: CameraMode;
  atmosphere: AtmosphereMode;
  showRadarOverlay: boolean;
}

const LOOP_LENGTH = 560; // seamless scrolling track segment length (meters)
const TRACK_SPACING = 5.4; // dual track center-to-center spacing (m)
const OHE_Y = 5.95; // contact wire height above railhead

export class TrainWorld3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private animId: number | null = null;
  private lastTime = 0;

  private builtTrain: BuiltTrain | null = null;
  private oncomingTrain: BuiltTrain | null = null;
  private oncomingZ = 220;
  private oncomingCooldown = 6;
  private currentTrainNo = '';

  // Scrolling track/world pools
  private ballastTex: THREE.CanvasTexture;
  private terrainTex: THREE.CanvasTexture;
  private sleepers: THREE.InstancedMesh;
  private sleeperCount = 240;
  private oheMasts: THREE.Group[] = [];
  private sceneryProps: THREE.Group[] = [];
  private signals: { group: THREE.Group; green: THREE.Mesh; yellow: THREE.Mesh; red: THREE.Mesh }[] = [];
  private stationGroup: THREE.Group;
  private stationBoardMat: THREE.MeshBasicMaterial;
  private stationBoardTex: THREE.CanvasTexture | null = null;
  private stationLampMats: THREE.MeshBasicMaterial[] = [];
  private stationLights: THREE.PointLight[] = [];
  private currentBoardStation = '';
  private stationZ = 9999; // parked offscreen unless approaching/at station

  // City night glow windows
  private buildingWindowMats: THREE.MeshBasicMaterial[] = [];

  // Tesla FSD / 360° Radar overlay
  private radarGroup: THREE.Group;
  private radarPulseRing: THREE.Mesh;
  private trajectoryRibbon: THREE.Mesh;

  // Atmosphere & Lighting
  private skyMat: THREE.ShaderMaterial;
  private sunDisc: THREE.Mesh;
  private moonDisc: THREE.Mesh;
  private stars: THREE.Points;
  private hemiLight: THREE.HemisphereLight;
  private dirLight: THREE.DirectionalLight;
  private ambientLight: THREE.AmbientLight;
  private fog: THREE.FogExp2;

  // Live state
  private cameraMode: CameraMode = 'chase';
  private atmosphere: AtmosphereMode = 'auto';
  private showRadarOverlay = true;
  private isHero = false;
  private snapshot: LiveTrainSnapshot | null = null;
  private speedKmh = 95;
  private targetSpeedKmh = 95;
  private worldScroll = 0;
  private elapsedClock = 0;

  // Interactive 360° orbit controls state
  private userYaw = 0;
  private userPitch = 0;
  private userZoom = 1.0;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pinchDist = 0;
  private camPos = new THREE.Vector3(-14, 7.5, -24);
  private camLook = new THREE.Vector3(0, 2.5, 8);
  private autoOrbitAngle = 0.65;

  constructor(opts: World3DOptions) {
    this.container = opts.container;
    this.cameraMode = opts.cameraMode;
    this.atmosphere = opts.atmosphere;
    this.showRadarOverlay = opts.showRadarOverlay;
    this.isHero = Boolean(opts.isHero);

    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !this.isMobile();
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#0d1c3d', 0.0042);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(this.isHero ? 44 : 48, w / h, 0.25, 1100);
    this.camera.position.copy(this.camPos);

    // ── SKY DOME SHADER ──
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#061029') },
        midColor: { value: new THREE.Color('#132d64') },
        horizonColor: { value: new THREE.Color('#274c8c') },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          float t1 = smoothstep(-0.08, 0.25, h);
          float t2 = smoothstep(0.22, 0.85, h);
          vec3 col = mix(horizonColor, midColor, t1);
          col = mix(col, topColor, t2);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(780, 24, 16), this.skyMat);
    this.scene.add(sky);

    // Sun & Moon
    this.sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(22, 24),
      new THREE.MeshBasicMaterial({ color: '#fef08a', fog: false }),
    );
    this.sunDisc.position.set(140, 110, 420);
    this.scene.add(this.sunDisc);

    this.moonDisc = new THREE.Mesh(
      new THREE.CircleGeometry(14, 24),
      new THREE.MeshBasicMaterial({ color: '#e2e8f0', fog: false }),
    );
    this.moonDisc.position.set(-160, 140, -320);
    this.scene.add(this.moonDisc);

    // Starfield
    const starPositions = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const r = 520 + Math.random() * 140;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.48;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi) + 25;
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#f8fafc', size: 1.8, transparent: true, opacity: 0.75, fog: false }),
    );
    this.scene.add(this.stars);

    // ── LIGHTS ──
    this.hemiLight = new THREE.HemisphereLight('#93c5fd', '#1e293b', 0.9);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight('#475569', 0.45);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight('#fff7ed', 1.65);
    this.dirLight.position.set(45, 70, 55);
    this.dirLight.castShadow = !this.isMobile();
    if (this.dirLight.castShadow) {
      this.dirLight.shadow.mapSize.width = 1024;
      this.dirLight.shadow.mapSize.height = 1024;
      this.dirLight.shadow.camera.near = 10;
      this.dirLight.shadow.camera.far = 220;
      const d = 75;
      this.dirLight.shadow.camera.left = -d;
      this.dirLight.shadow.camera.right = d;
      this.dirLight.shadow.camera.top = d;
      this.dirLight.shadow.camera.bottom = -d;
    }
    this.scene.add(this.dirLight);

    // ── TERRAIN & DUAL BALLASTED TRACKS ──
    this.ballastTex = createBallastTexture();
    this.terrainTex = createTerrainTexture();

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400),
      new THREE.MeshStandardMaterial({
        map: this.terrainTex,
        color: '#203c32',
        roughness: 0.96,
        metalness: 0.02,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.55;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Subtle distant horizon hills (360° ring!)
    this.buildHorizonHills();

    // Dual track gravel embankment
    const ballastMat = new THREE.MeshStandardMaterial({
      map: this.ballastTex,
      roughness: 0.95,
      metalness: 0.04,
    });
    const embankment = new THREE.Mesh(
      new THREE.BoxGeometry(14.5, 0.72, LOOP_LENGTH + 180),
      ballastMat,
    );
    embankment.position.set(TRACK_SPACING / 2, -0.36, 0);
    embankment.receiveShadow = true;
    this.scene.add(embankment);

    // Concrete sleepers (InstancedMesh for crisp 60 FPS!)
    const sleeperGeo = new THREE.BoxGeometry(2.65, 0.16, 0.34);
    const sleeperMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.88 });
    this.sleepers = new THREE.InstancedMesh(sleeperGeo, sleeperMat, this.sleeperCount * 2);
    this.sleepers.receiveShadow = true;
    this.scene.add(this.sleepers);
    this.updateSleepers(0);

    // Steel rails (2 tracks x 2 rails)
    const railMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.88,
      roughness: 0.24,
    });
    const railGeo = new THREE.BoxGeometry(0.11, 0.16, LOOP_LENGTH + 180);
    [0, TRACK_SPACING].forEach((tx) => {
      [-0.84, 0.84].forEach((ox) => {
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(tx + ox, 0.08, 0);
        this.scene.add(rail);
      });
    });

    // Overhead Electrification (OHE) contact & catenary wires
    const wireMat = new THREE.MeshBasicMaterial({ color: '#334155' });
    [0, TRACK_SPACING].forEach((tx) => {
      const contact = new THREE.Mesh(
        new THREE.BoxGeometry(0.035, 0.035, LOOP_LENGTH + 180),
        wireMat,
      );
      contact.position.set(tx, OHE_Y, 0);
      const catenary = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.03, LOOP_LENGTH + 180),
        wireMat,
      );
      catenary.position.set(tx, OHE_Y + 0.85, 0);
      this.scene.add(contact, catenary);
    });

    // OHE Portal Masts
    this.buildOHEMasts();

    // Colour-light Railway Signals
    this.buildSignals();

    // Rich 360° countryside (trees, buildings, utility poles, bushes)
    this.buildScenery();

    // 3D Indian Railway Station (dynamically glides in when approaching/stopped!)
    const st = this.buildStation();
    this.stationGroup = st.group;
    this.stationBoardMat = st.boardMat;
    this.stationGroup.position.set(0, 0, this.stationZ);
    this.scene.add(this.stationGroup);

    // ── TESLA FSD / 360° RADAR AWARENESS OVERLAY ──
    const radar = this.buildRadarOverlay();
    this.radarGroup = radar.group;
    this.radarPulseRing = radar.pulseRing;
    this.trajectoryRibbon = radar.ribbon;
    this.radarGroup.visible = this.showRadarOverlay;
    this.scene.add(this.radarGroup);

    // Build primary train
    this.setTrain(opts.train);

    // Build passing oncoming train on opposite track
    this.buildOncomingTrain();

    // Attach pointer & resize listeners
    this.bindEvents();

    // Kick off render loop
    this.lastTime = performance.now();
    this.applyAtmosphere(this.atmosphere, 1170);
    this.loop(this.lastTime);
  }

  private isMobile(): boolean {
    return typeof window !== 'undefined' && window.innerWidth < 768;
  }

  private buildHorizonHills() {
    const hillMat = new THREE.MeshStandardMaterial({
      color: '#11262c',
      roughness: 1,
      metalness: 0,
    });
    const count = 24;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const dist = 360 + (i % 3) * 45;
      const r = 65 + (i % 4) * 28;
      const h = 24 + (i % 5) * 14;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), hillMat);
      hill.position.set(Math.cos(ang) * dist, h / 2 - 4, Math.sin(ang) * dist);
      hill.scale.set(1.6, 1, 1.1);
      this.scene.add(hill);
    }
  }

  private buildOHEMasts() {
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      metalness: 0.72,
      roughness: 0.4,
    });
    const mastCount = 12;
    const spacing = LOOP_LENGTH / mastCount;
    for (let i = 0; i < mastCount; i++) {
      const g = new THREE.Group();
      const z = -LOOP_LENGTH / 2 + i * spacing;
      g.position.set(0, 0, z);

      // Left & right upright H-masts
      const poleL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 7.6, 0.24), steelMat);
      poleL.position.set(-3.1, 3.6, 0);
      const poleR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 7.6, 0.24), steelMat);
      poleR.position.set(TRACK_SPACING + 3.1, 3.6, 0);

      // Overhead portal crossbeam spanning both tracks
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(TRACK_SPACING + 6.5, 0.22, 0.22),
        steelMat,
      );
      beam.position.set(TRACK_SPACING / 2, 7.05, 0);

      // Dropper insulators holding the contact wire
      [0, TRACK_SPACING].forEach((tx) => {
        const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.15, 6), steelMat);
        drop.position.set(tx, OHE_Y + 0.55, 0);
        g.add(drop);
      });

      g.add(poleL, poleR, beam);
      this.scene.add(g);
      this.oheMasts.push(g);
    }
  }

  private buildSignals() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.6 });
    const headMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.6 });
    [-120, 145].forEach((z) => {
      const g = new THREE.Group();
      g.position.set(-2.35, 0, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 5.2, 8), poleMat);
      pole.position.y = 2.6;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.35, 0.35), headMat);
      head.position.y = 5.1;

      const green = new THREE.Mesh(
        new THREE.CircleGeometry(0.13, 12),
        new THREE.MeshBasicMaterial({ color: '#22c55e' }),
      );
      green.position.set(0, 5.45, -0.19);
      green.rotation.y = Math.PI;

      const yellow = new THREE.Mesh(
        new THREE.CircleGeometry(0.13, 12),
        new THREE.MeshBasicMaterial({ color: '#334155' }),
      );
      yellow.position.set(0, 5.1, -0.19);
      yellow.rotation.y = Math.PI;

      const red = new THREE.Mesh(
        new THREE.CircleGeometry(0.13, 12),
        new THREE.MeshBasicMaterial({ color: '#334155' }),
      );
      red.position.set(0, 4.75, -0.19);
      red.rotation.y = Math.PI;

      g.add(pole, head, green, yellow, red);
      this.scene.add(g);
      this.signals.push({ group: g, green, yellow, red });
    });
  }

  private buildScenery() {
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3525', roughness: 0.95 });
    const leafColors = ['#1f5f3d', '#2d6a4f', '#1b4332', '#3f6212', '#265c3a'];
    const buildingColors = ['#334155', '#3f4a5a', '#475569', '#3b3f4a', '#2c3e50'];

    const propCount = this.isMobile() ? 52 : 84;
    for (let i = 0; i < propCount; i++) {
      const g = new THREE.Group();
      const side = i % 2 === 0 ? -1 : 1;
      const distX =
        side < 0
          ? -12 - Math.random() * 95
          : TRACK_SPACING + 12 + Math.random() * 95;
      const z = -LOOP_LENGTH / 2 + (i / propCount) * LOOP_LENGTH + (Math.random() - 0.5) * 14;
      g.position.set(distX, -0.5, z);

      const isBuilding = Math.abs(distX) > 38 && i % 5 === 0;
      if (isBuilding) {
        const bw = 6 + Math.random() * 10;
        const bd = 6 + Math.random() * 10;
        const bh = 6 + Math.random() * 20;
        const bMat = new THREE.MeshStandardMaterial({
          color: buildingColors[i % buildingColors.length],
          roughness: 0.85,
        });
        const box = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bMat);
        box.position.y = bh / 2;
        g.add(box);

        // Glowing night window dots on buildings
        const wMat = new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.75 });
        this.buildingWindowMats.push(wMat);
        const rows = Math.max(1, Math.floor(bh / 4));
        for (let r = 0; r < rows; r++) {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.65, 0.5, bd + 0.08), wMat);
          strip.position.y = 2.4 + r * 3.8;
          g.add(strip);
        }
      } else {
        // Stylized lush Indian tree (matches Screenshot 1 aesthetic but richer!)
        const scale = 0.85 + Math.random() * 1.15;
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28 * scale, 0.42 * scale, 3.0 * scale, 6),
          trunkMat,
        );
        trunk.position.y = 1.5 * scale;
        g.add(trunk);

        const lMat = new THREE.MeshStandardMaterial({
          color: leafColors[i % leafColors.length],
          roughness: 0.88,
          flatShading: true,
        });
        const canopy1 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.4 * scale, 0), lMat);
        canopy1.position.y = 4.2 * scale;
        canopy1.scale.set(1.25, 0.82, 1.15);
        g.add(canopy1);

        if (i % 3 === 0) {
          const canopy2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.7 * scale, 0), lMat);
          canopy2.position.set(1.1 * scale, 3.6 * scale, 0.6 * scale);
          g.add(canopy2);
        }
      }

      this.scene.add(g);
      this.sceneryProps.push(g);
    }
  }

  private buildStation(): { group: THREE.Group; boardMat: THREE.MeshBasicMaterial } {
    const g = new THREE.Group();
    const platLen = 130;
    const platMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.88 });
    const plat = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.15, platLen), platMat);
    plat.position.set(-7.1, 0.4, 0);
    plat.receiveShadow = true;
    g.add(plat);

    // Yellow safety tactile line along edge
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.05, platLen),
      new THREE.MeshBasicMaterial({ color: '#facc15' }),
    );
    line.position.set(-2.75, 1.0, 0);
    g.add(line);

    // Blue corrugated platform canopy roof
    const canopyMat = new THREE.MeshStandardMaterial({
      color: '#1e40af',
      metalness: 0.4,
      roughness: 0.5,
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.25, 86), canopyMat);
    canopy.position.set(-6.4, 4.9, 0);
    g.add(canopy);

    // Steel pillars + warm platform lights
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.5 });
    for (let pz = -36; pz <= 36; pz += 18) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.9, 8), pillarMat);
      pillar.position.set(-5.8, 2.9, pz);
      g.add(pillar);

      const lampMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
      this.stationLampMats.push(lampMat);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.26), lampMat);
      lamp.position.set(-5.8, 4.72, pz);
      g.add(lamp);

      if (pz === -18 || pz === 18) {
        const pl = new THREE.PointLight('#fde68a', 6, 30);
        pl.position.set(-5.5, 4.4, pz);
        g.add(pl);
        this.stationLights.push(pl);
      }
    }

    // Authentic Indian Railways yellow station name boards!
    const boardTex = createStationBoardTexture('NEW DELHI', 'NDLS');
    this.stationBoardTex = boardTex;
    const boardMat = new THREE.MeshBasicMaterial({ map: boardTex });
    [-32, 32].forEach((bz) => {
      const board = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.35, 0.18), boardMat);
      board.position.set(-4.9, 3.25, bz);
      board.rotation.y = Math.PI / 2;
      g.add(board);
    });

    // Station building behind platform
    const bldg = new THREE.Mesh(
      new THREE.BoxGeometry(8, 7.5, 44),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.8 }),
    );
    bldg.position.set(-15.5, 3.7, 0);
    g.add(bldg);

    // Foot overbridge (FOB) spanning both tracks!
    const fobDeck = new THREE.Mesh(
      new THREE.BoxGeometry(22, 0.55, 3.2),
      new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.6 }),
    );
    fobDeck.position.set(1.5, 8.2, 22);
    g.add(fobDeck);

    return { group: g, boardMat };
  }

  /** Tesla FSD / 360° Ground Awareness holographic overlay */
  private buildRadarOverlay(): {
    group: THREE.Group;
    pulseRing: THREE.Mesh;
    ribbon: THREE.Mesh;
  } {
    const g = new THREE.Group();

    // Concentric 360° proximity rings centered on the locomotive
    [16, 32, 52].forEach((radius, idx) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(radius - 0.14, radius, 64),
        new THREE.MeshBasicMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: idx === 0 ? 0.38 : idx === 1 ? 0.22 : 0.11,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.22, -6);
      g.add(ring);
    });

    // Expanding live pulse ring
    const pulseRing = new THREE.Mesh(
      new THREE.RingGeometry(9.6, 10.0, 64),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.set(0, 0.25, -4);
    g.add(pulseRing);

    // Tesla-style glowing forward trajectory lane on the rails ahead!
    const ribbon = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 76),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    ribbon.rotation.x = -Math.PI / 2;
    ribbon.position.set(0, 0.24, 46);
    g.add(ribbon);

    return { group: g, pulseRing, ribbon };
  }

  private buildOncomingTrain() {
    // Generic Express / Rajdhani rake rushing on opposite track (+X)
    this.oncomingTrain = buildIndianTrain(
      {
        number: '12952',
        name: 'Oncoming Express',
        shortName: 'Express',
        category: 'rajdhani',
        loco: 'WAP-7',
        maxSpeedKmh: 120,
        runDays: [0, 1, 2, 3, 4, 5, 6],
        zone: 'IR',
        pantry: true,
        coaches: ['EOG', 'A1', 'B1', 'B2'],
        stops: [],
      },
      4,
    );
    // Rotate 180° to travel in -Z toward us!
    this.oncomingTrain.group.rotation.y = Math.PI;
    this.oncomingTrain.group.position.set(TRACK_SPACING, 0, this.oncomingZ);
    this.oncomingTrain.headlightSpots.forEach((s) => (s.intensity = 3));
    this.scene.add(this.oncomingTrain.group);
  }

  private updateSleepers(offset: number) {
    const dummy = new THREE.Object3D();
    const step = LOOP_LENGTH / this.sleeperCount;
    let idx = 0;
    for (let t = 0; t < 2; t++) {
      const tx = t === 0 ? 0 : TRACK_SPACING;
      for (let i = 0; i < this.sleeperCount; i++) {
        let z = -LOOP_LENGTH / 2 + i * step - offset;
        z = ((((z + LOOP_LENGTH / 2) % LOOP_LENGTH) + LOOP_LENGTH) % LOOP_LENGTH) - LOOP_LENGTH / 2;
        dummy.position.set(tx, -0.02, z);
        dummy.updateMatrix();
        this.sleepers.setMatrixAt(idx++, dummy.matrix);
      }
    }
    this.sleepers.instanceMatrix.needsUpdate = true;
  }

  public setTrain(train: TrainDef) {
    if (this.currentTrainNo === train.number && this.builtTrain) return;
    if (this.builtTrain) {
      this.scene.remove(this.builtTrain.group);
      this.builtTrain.dispose();
    }
    this.builtTrain = buildIndianTrain(train, this.isHero ? 5 : 6);
    this.scene.add(this.builtTrain.group);
    this.currentTrainNo = train.number;
  }

  public updateSnapshot(snap: LiveTrainSnapshot) {
    this.snapshot = snap;
    this.targetSpeedKmh = this.isHero ? 105 : snap.speedKmh;

    // Update yellow station board text if next/current station changed
    const activeStop = snap.atStation ? snap.prevStop : snap.nextStop;
    if (activeStop && activeStop.code !== this.currentBoardStation) {
      this.currentBoardStation = activeStop.code;
      if (this.stationBoardTex) this.stationBoardTex.dispose();
      this.stationBoardTex = createStationBoardTexture(activeStop.name, activeStop.code);
      this.stationBoardMat.map = this.stationBoardTex;
      this.stationBoardMat.needsUpdate = true;
    }

    // Bring 3D station smoothly alongside train when stopped or approaching!
    if (snap.atStation) {
      this.stationZ = -18;
    } else if (snap.approachingStation) {
      const targetZ = Math.min(180, Math.max(-18, snap.distToNextKm * 45));
      this.stationZ += (targetZ - this.stationZ) * 0.08;
    } else {
      // Drift station away if far between stations
      if (this.stationZ < -260 || this.stationZ > 260) {
        this.stationZ = 9999;
      }
    }

    // Signal aspect colour update
    const aspect = snap.signalAspect;
    this.signals.forEach((s) => {
      (s.green.material as THREE.MeshBasicMaterial).color.set(aspect === 'green' ? '#22c55e' : '#1e293b');
      (s.yellow.material as THREE.MeshBasicMaterial).color.set(
        aspect === 'yellow' || aspect === 'double-yellow' ? '#facc15' : '#1e293b',
      );
      (s.red.material as THREE.MeshBasicMaterial).color.set(aspect === 'red' ? '#ef4444' : '#1e293b');
    });

    this.applyAtmosphere(this.atmosphere, snap.istMinute);
  }

  public setCameraMode(mode: CameraMode) {
    if (mode === 'map') return;
    this.cameraMode = mode;
    // Reset user orbit nudge smoothly when switching camera angle
    this.userYaw = 0;
    this.userPitch = 0;
    this.userZoom = 1.0;
  }

  public setAtmosphere(mode: AtmosphereMode) {
    this.atmosphere = mode;
    this.applyAtmosphere(mode, this.snapshot?.istMinute);
  }

  public setRadarOverlay(show: boolean) {
    this.showRadarOverlay = show;
    this.radarGroup.visible = show;
  }

  private applyAtmosphere(mode: AtmosphereMode, istMinute?: number) {
    const a = resolveAtmosphere(mode, istMinute);

    if (a.phase === 'day') {
      this.skyMat.uniforms.topColor.value.set('#1e5aa8');
      this.skyMat.uniforms.midColor.value.set('#4c94e0');
      this.skyMat.uniforms.horizonColor.value.set('#bad7f5');
      this.fog.color.set('#b8d4f0');
      this.fog.density = 0.0022;
      this.hemiLight.intensity = 1.45;
      this.dirLight.color.set('#fffbeb');
      this.dirLight.intensity = 2.0;
      this.stars.visible = false;
      this.sunDisc.visible = true;
      this.moonDisc.visible = false;
    } else if (a.phase === 'dawn') {
      this.skyMat.uniforms.topColor.value.set('#172554');
      this.skyMat.uniforms.midColor.value.set('#4338ca');
      this.skyMat.uniforms.horizonColor.value.set('#fb923c');
      this.fog.color.set('#58446e');
      this.fog.density = 0.0034;
      this.hemiLight.intensity = 0.95;
      this.dirLight.color.set('#fdba74');
      this.dirLight.intensity = 1.45;
      this.stars.visible = true;
      this.sunDisc.visible = true;
      this.moonDisc.visible = false;
    } else if (a.phase === 'dusk') {
      this.skyMat.uniforms.topColor.value.set('#0f1f4a');
      this.skyMat.uniforms.midColor.value.set('#283b84');
      this.skyMat.uniforms.horizonColor.value.set('#d97757');
      this.fog.color.set('#2a3560');
      this.fog.density = 0.0035;
      this.hemiLight.intensity = 0.85;
      this.dirLight.color.set('#fb923c');
      this.dirLight.intensity = 1.25;
      this.stars.visible = true;
      this.sunDisc.visible = true;
      this.moonDisc.visible = false;
    } else {
      // Rich deep twilight/night matching Screenshot 1!
      this.skyMat.uniforms.topColor.value.set('#04091a');
      this.skyMat.uniforms.midColor.value.set('#0d2254');
      this.skyMat.uniforms.horizonColor.value.set('#1e3d84');
      this.fog.color.set('#0f2049');
      this.fog.density = 0.0038;
      this.hemiLight.intensity = 0.62;
      this.dirLight.color.set('#93c5fd');
      this.dirLight.intensity = 0.72;
      this.stars.visible = true;
      this.sunDisc.visible = false;
      this.moonDisc.visible = true;
    }

    // Dynamic lights & window glow based on nightFactor
    if (this.builtTrain) {
      const em = 0.45 + a.nightFactor * 1.15;
      this.builtTrain.coachEmissiveMaterials.forEach((m) => (m.emissiveIntensity = em));
      this.builtTrain.headlightCones.forEach((c) => {
        (c.material as THREE.MeshBasicMaterial).opacity = 0.04 + a.nightFactor * 0.22;
      });
      this.builtTrain.headlightSpots.forEach((s) => {
        s.intensity = 2 + a.nightFactor * 16;
      });
    }

    this.stationLights.forEach((l) => (l.intensity = 1.5 + a.nightFactor * 10));
    this.buildingWindowMats.forEach((m) => (m.opacity = 0.12 + a.nightFactor * 0.78));
  }

  private bindEvents() {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';

    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('touchstart', this.onTouchStart, { passive: true });
    dom.addEventListener('touchmove', this.onTouchMove, { passive: false });
    window.addEventListener('resize', this.onResize);
  }

  private onPointerDown = (e: PointerEvent) => {
    if (this.isHero) return;
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDragging || this.isHero) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.userYaw -= dx * 0.0065;
    this.userPitch = Math.max(-0.45, Math.min(0.65, this.userPitch + dy * 0.005));
  };

  private onPointerUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.isHero) return;
    e.preventDefault();
    this.userZoom = Math.max(0.55, Math.min(2.2, this.userZoom + e.deltaY * 0.001));
  };

  private onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      this.pinchDist = Math.hypot(dx, dy);
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (this.isHero || e.touches.length !== 2) return;
    e.preventDefault();
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const d = Math.hypot(dx, dy);
    if (this.pinchDist > 0) {
      this.userZoom = Math.max(0.55, Math.min(2.2, this.userZoom * (this.pinchDist / d)));
    }
    this.pinchDist = d;
  };

  private onResize = () => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private loop = (now: number) => {
    this.animId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsedClock += dt;

    // Smooth speed transition
    this.speedKmh += (this.targetSpeedKmh - this.speedKmh) * Math.min(1, dt * 3.5);
    const metersPerSec = (this.speedKmh * 1000) / 3600;
    const dz = metersPerSec * dt;
    this.worldScroll += dz;

    // Scroll textures, sleepers, masts, signals & scenery
    this.ballastTex.offset.y -= dz * 0.085;
    this.terrainTex.offset.y -= dz * 0.02;
    this.updateSleepers(this.worldScroll);

    const wrapZ = (obj: THREE.Object3D, delta: number) => {
      obj.position.z -= delta;
      if (obj.position.z < -LOOP_LENGTH / 2) obj.position.z += LOOP_LENGTH;
      if (obj.position.z > LOOP_LENGTH / 2) obj.position.z -= LOOP_LENGTH;
    };

    this.oheMasts.forEach((m) => wrapZ(m, dz));
    this.sceneryProps.forEach((p) => wrapZ(p, dz));
    this.signals.forEach((s) => wrapZ(s.group, dz));

    // Scroll station when passing
    if (this.stationZ < 5000) {
      if (!this.snapshot?.atStation && !this.snapshot?.approachingStation) {
        this.stationZ -= dz;
      }
      this.stationGroup.position.z = this.stationZ;
    }

    // Rotate wheels & subtle authentic rail vibration sway
    if (this.builtTrain) {
      const wheelRot = dz / 0.46;
      this.builtTrain.wheels.forEach((w) => (w.rotation.x += wheelRot));
      const swayAmt = Math.min(1, this.speedKmh / 100);
      this.builtTrain.group.rotation.z = Math.sin(this.elapsedClock * 3.4) * 0.004 * swayAmt;
      this.builtTrain.group.position.y = Math.abs(Math.sin(this.elapsedClock * 9.5)) * 0.015 * swayAmt;
    }

    // Oncoming train rushing past on opposite track!
    if (this.oncomingTrain) {
      if (this.oncomingCooldown > 0) {
        this.oncomingCooldown -= dt;
        this.oncomingTrain.group.visible = false;
      } else {
        this.oncomingTrain.group.visible = true;
        const oncomingSpeed = 28; // m/s (~100 km/h)
        this.oncomingZ -= (metersPerSec + oncomingSpeed) * dt;
        this.oncomingTrain.group.position.z = this.oncomingZ;
        if (this.oncomingZ < -260) {
          this.oncomingZ = 280;
          this.oncomingCooldown = 9 + Math.random() * 12;
        }
      }
    }

    // Animate Tesla FSD 360° radar pulse ring
    if (this.showRadarOverlay) {
      const p = (this.elapsedClock * 0.65) % 1;
      const scale = 0.8 + p * 4.8;
      this.radarPulseRing.scale.set(scale, scale, 1);
      (this.radarPulseRing.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.5;
      const ribbonColor =
        this.snapshot?.signalAspect === 'red'
          ? '#ef4444'
          : this.snapshot?.signalAspect === 'yellow'
            ? '#facc15'
            : '#38bdf8';
      (this.trajectoryRibbon.material as THREE.MeshBasicMaterial).color.set(ribbonColor);
    }

    // Update camera smoothly based on active mode + 360° drag orbit
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);
  };

  private updateCamera(dt: number) {
    const tPos = new THREE.Vector3();
    const tLook = new THREE.Vector3();

    if (this.isHero) {
      const ang = -0.78 + Math.sin(this.elapsedClock * 0.18) * 0.24;
      const dist = 28;
      tPos.set(Math.sin(ang) * dist, 7.6 + Math.sin(this.elapsedClock * 0.22) * 0.9, -4 + Math.cos(ang) * dist);
      tLook.set(0, 2.3, -2);
    } else if (this.cameraMode === 'chase') {
      // Iconic Tesla / GTA 3rd-person follow cam with full 360° drag-to-orbit!
      const baseYaw = Math.PI + 0.36; // slightly right-rear quarter
      const yaw = baseYaw + this.userYaw;
      const dist = 26 * this.userZoom;
      const height = 7.4 + this.userPitch * 18;
      tPos.set(Math.sin(yaw) * dist, Math.max(2.2, height), -10 + Math.cos(yaw) * dist);
      tLook.set(0, 2.4, 8);
    } else if (this.cameraMode === 'side') {
      // Low dramatic side tracking shot (like Screenshot 1!)
      const yaw = Math.PI / 2 + 0.26 + this.userYaw;
      const dist = 22 * this.userZoom;
      tPos.set(Math.sin(yaw) * dist, Math.max(2.0, 5.2 + this.userPitch * 12), -6 + Math.cos(yaw) * dist);
      tLook.set(0, 2.2, -2);
    } else if (this.cameraMode === 'front') {
      // Driver cab POV looking straight down the catenary-lined rails!
      tPos.set(Math.sin(this.userYaw) * 0.8, 3.15 + this.userPitch * 1.5, 8.8);
      tLook.set(Math.sin(this.userYaw) * 28, 2.2 + this.userPitch * 18, 68);
    } else if (this.cameraMode === 'window') {
      // Passenger window seat POV looking across the landscape & opposite track
      tPos.set(1.62, 2.75, -18);
      tLook.set(22 + Math.sin(this.userYaw) * 14, 2.4 + this.userPitch * 12, -10 + Math.cos(this.userYaw) * 16);
    } else if (this.cameraMode === 'orbit') {
      if (!this.isDragging) this.autoOrbitAngle += dt * 0.28;
      const yaw = this.autoOrbitAngle + this.userYaw;
      const dist = 34 * this.userZoom;
      tPos.set(Math.sin(yaw) * dist, Math.max(3.5, 10.5 + this.userPitch * 22), -14 + Math.cos(yaw) * dist);
      tLook.set(0, 2.3, -10);
    } else if (this.cameraMode === 'aerial') {
      // High GTA-style bird's-eye overview showing the full rake, tracks & surroundings!
      const yaw = Math.PI + 0.55 + this.userYaw;
      const dist = 56 * this.userZoom;
      tPos.set(Math.sin(yaw) * dist, Math.max(18, 38 + this.userPitch * 25), -18 + Math.cos(yaw) * dist);
      tLook.set(0, 1.5, -12);
    }

    const lerpRate = Math.min(1, dt * (this.cameraMode === 'front' ? 12 : 5.5));
    this.camPos.lerp(tPos, lerpRate);
    this.camLook.lerp(tLook, lerpRate);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  public dispose() {
    if (this.animId !== null) cancelAnimationFrame(this.animId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('touchstart', this.onTouchStart);
    dom.removeEventListener('touchmove', this.onTouchMove);
    window.removeEventListener('resize', this.onResize);

    if (this.builtTrain) this.builtTrain.dispose();
    if (this.oncomingTrain) this.oncomingTrain.dispose();
    this.ballastTex.dispose();
    this.terrainTex.dispose();
    if (this.stationBoardTex) this.stationBoardTex.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
