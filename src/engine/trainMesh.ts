import * as THREE from 'three';
import type { TrainDef } from '../types/railway';
import {
  createCoachPalette,
  createCoachSideTexture,
  createLocoSideTexture,
} from './trainTextures';

export interface BuiltTrain {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  headlightMeshes: THREE.Mesh[];
  headlightCones: THREE.Mesh[];
  headlightSpots: THREE.SpotLight[];
  coachEmissiveMaterials: THREE.MeshStandardMaterial[];
  pantographs: THREE.Object3D[];
  totalLength: number;
  locoLength: number;
  dispose: () => void;
}

const WHEEL_MAT = new THREE.MeshStandardMaterial({
  color: '#64748b',
  metalness: 0.85,
  roughness: 0.25,
});

const BOGIE_MAT = new THREE.MeshStandardMaterial({
  color: '#1e293b',
  metalness: 0.55,
  roughness: 0.55,
});

const COUPLER_MAT = new THREE.MeshStandardMaterial({
  color: '#0f172a',
  metalness: 0.4,
  roughness: 0.7,
});

const GLASS_MAT = new THREE.MeshStandardMaterial({
  color: '#0b1426',
  metalness: 0.9,
  roughness: 0.12,
});

const METAL_DARK = new THREE.MeshStandardMaterial({
  color: '#334155',
  metalness: 0.75,
  roughness: 0.35,
});

function createBogie(zOffset: number, wheelsOut: THREE.Object3D[]): THREE.Group {
  const b = new THREE.Group();
  b.position.set(0, 0.5, zOffset);

  // Side frames
  const frameGeo = new THREE.BoxGeometry(0.18, 0.42, 3.1);
  const leftFrame = new THREE.Mesh(frameGeo, BOGIE_MAT);
  leftFrame.position.set(-0.98, 0, 0);
  const rightFrame = new THREE.Mesh(frameGeo, BOGIE_MAT);
  rightFrame.position.set(0.98, 0, 0);
  b.add(leftFrame, rightFrame);

  // Cross bolster
  const bolster = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.32, 0.8), BOGIE_MAT);
  bolster.position.set(0, 0.18, 0);
  b.add(bolster);

  // Two wheelsets
  const axleGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.9, 10);
  axleGeo.rotateZ(Math.PI / 2);
  const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.16, 16);
  wheelGeo.rotateZ(Math.PI / 2);

  [-0.95, 0.95].forEach((wz) => {
    const wheelset = new THREE.Group();
    wheelset.position.set(0, -0.04, wz);
    const axle = new THREE.Mesh(axleGeo, WHEEL_MAT);
    const wl = new THREE.Mesh(wheelGeo, WHEEL_MAT);
    wl.position.x = -0.84;
    const wr = new THREE.Mesh(wheelGeo, WHEEL_MAT);
    wr.position.x = 0.84;
    wheelset.add(axle, wl, wr);
    b.add(wheelset);
    wheelsOut.push(wheelset);
  });

  return b;
}

function createPantograph(yBase: number): THREE.Group {
  const p = new THREE.Group();
  p.position.set(0, yBase, 0);
  const copper = new THREE.MeshStandardMaterial({
    color: '#c2410c',
    metalness: 0.7,
    roughness: 0.35,
  });
  // Base insulators
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 1.4), METAL_DARK);
  p.add(base);
  // Lower arm
  const arm1 = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.65, 8), copper);
  arm1.position.set(0, 0.65, -0.35);
  arm1.rotation.x = 0.68;
  p.add(arm1);
  // Upper arm
  const arm2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 8), copper);
  arm2.position.set(0, 1.55, -0.32);
  arm2.rotation.x = -0.7;
  p.add(arm2);
  // Carbon contact collector bar touching OHE contact wire (top ~y=5.95)
  const collector = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.24), METAL_DARK);
  collector.position.set(0, 2.05, 0.18);
  p.add(collector);
  return p;
}

/**
 * Builds a complete, highly detailed procedural Indian Railways train rake
 * pointing forward along **+Z**.
 */
export function buildIndianTrain(train: TrainDef, maxCoaches = 6): BuiltTrain {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const headlightMeshes: THREE.Mesh[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const headlightSpots: THREE.SpotLight[] = [];
  const coachEmissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const pantographs: THREE.Object3D[] = [];
  const disposableTextures: THREE.Texture[] = [];

  const isVB = train.loco === 'VB-SET';
  const isEMU = train.loco === 'EMU';
  const pal = createCoachPalette(train.category);

  const locoLength = isVB ? 17.5 : 16.2;
  const coachLength = 15.2;
  const gap = 0.72;
  const bodyWidth = 3.05;
  const bodyHeight = 2.95;
  const bodyCenterY = 2.38;

  // ── LEAD LOCOMOTIVE / VB DRIVING CAR (Front faces +Z) ──
  const locoGroup = new THREE.Group();
  locoGroup.position.set(0, 0, 0);

  const locoSideTex = createLocoSideTexture(train.loco, train.number);
  disposableTextures.push(locoSideTex);

  const locoSideMat = new THREE.MeshStandardMaterial({
    map: locoSideTex,
    roughness: 0.35,
    metalness: 0.25,
  });

  const locoRoofMat = new THREE.MeshStandardMaterial({
    color: isVB ? '#cbd5e1' : train.loco === 'WDG-4D' ? '#1e293b' : '#94a3b8',
    roughness: 0.45,
    metalness: 0.3,
  });

  const locoBodyColor =
    isVB ? '#f1f5f9' : train.loco === 'WDG-4D' ? '#1e3a5f' : '#edf2f7';
  const locoFrontMat = new THREE.MeshStandardMaterial({
    color: locoBodyColor,
    roughness: 0.32,
    metalness: 0.25,
  });

  const locoMaterials = [
    locoSideMat, // +X
    locoSideMat, // -X
    locoRoofMat, // +Y
    BOGIE_MAT,   // -Y
    locoFrontMat, // +Z
    locoFrontMat, // -Z
  ];

  const mainLocoLen = isVB ? locoLength - 3.6 : locoLength;
  const mainLoco = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth, bodyHeight, mainLocoLen),
    locoMaterials,
  );
  mainLoco.position.set(0, bodyCenterY, isVB ? -1.8 : 0);
  mainLoco.castShadow = true;
  mainLoco.receiveShadow = true;
  locoGroup.add(mainLoco);

  // Underframe chassis
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(2.65, 0.55, locoLength - 1.2),
    BOGIE_MAT,
  );
  chassis.position.set(0, 1.0, isVB ? -1.0 : 0);
  locoGroup.add(chassis);

  // Vande Bharat aerodynamic bullet nose!
  if (isVB) {
    const noseShape = new THREE.Shape();
    noseShape.moveTo(0, 0);
    noseShape.lineTo(3.8, 0.25);
    noseShape.quadraticCurveTo(3.95, 1.05, 1.85, 2.35);
    noseShape.lineTo(0, 2.95);
    noseShape.closePath();

    const noseGeo = new THREE.ExtrudeGeometry(noseShape, {
      depth: bodyWidth - 0.08,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.12,
      bevelSegments: 4,
    });
    // Orient so profile extends toward +Z
    noseGeo.translate(0, 0, -(bodyWidth - 0.08) / 2);
    noseGeo.rotateY(-Math.PI / 2);

    const nose = new THREE.Mesh(noseGeo, locoFrontMat);
    nose.position.set(0, bodyCenterY - bodyHeight / 2, mainLocoLen / 2 - 1.85);
    nose.castShadow = true;
    locoGroup.add(nose);

    // Flush black panoramic cockpit windshield
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(bodyWidth - 0.35, 1.05, 1.9),
      GLASS_MAT,
    );
    visor.position.set(0, 3.0, locoLength / 2 - 2.3);
    visor.rotation.x = 0.52;
    locoGroup.add(visor);

    // Saffron aerodynamic nose stripe
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(bodyWidth + 0.02, 0.24, 3.1),
      new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.3 }),
    );
    stripe.position.set(0, 1.55, locoLength / 2 - 2.2);
    locoGroup.add(stripe);

    // Sleek LED headlight bar
    const ledMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const ledL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.12), ledMat);
    ledL.position.set(-0.92, 1.88, locoLength / 2 - 0.12);
    const ledR = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.12), ledMat);
    ledR.position.set(0.92, 1.88, locoLength / 2 - 0.12);
    locoGroup.add(ledL, ledR);
    headlightMeshes.push(ledL, ledR);
  } else {
    // Classic WAP-7 / WAP-5 / WDG-4D cab front details
    const frontZ = locoLength / 2;

    // Crimson face belt
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(bodyWidth + 0.04, 0.58, 0.16),
      new THREE.MeshStandardMaterial({
        color: train.loco === 'EMU' ? '#7c3aed' : train.loco === 'WDG-4D' ? '#f59e0b' : '#c81e2f',
        roughness: 0.35,
      }),
    );
    belt.position.set(0, 1.65, frontZ);
    locoGroup.add(belt);

    // Twin front cab windshields
    [-0.7, 0.7].forEach((wx) => {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.72, 0.14), GLASS_MAT);
      win.position.set(wx, 2.95, frontZ + 0.02);
      locoGroup.add(win);
    });

    // Cowcatcher / cattle guard
    const cow = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.5, 0.75), BOGIE_MAT);
    cow.position.set(0, 0.65, frontZ + 0.12);
    cow.rotation.x = -0.35;
    locoGroup.add(cow);

    // Red buffers
    [-0.92, 0.92].forEach((bx) => {
      const buf = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.42, 12), METAL_DARK);
      buf.rotation.x = Math.PI / 2;
      buf.position.set(bx, 1.15, frontZ + 0.25);
      locoGroup.add(buf);
    });

    // Glowing twin headlights + top center beam!
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' });
    const topLamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.14), lampMat);
    topLamp.position.set(0, 3.62, frontZ + 0.04);
    const hlL = new THREE.Mesh(new THREE.CircleGeometry(0.16, 14), lampMat);
    hlL.position.set(-0.98, 1.65, frontZ + 0.1);
    const hlR = new THREE.Mesh(new THREE.CircleGeometry(0.16, 14), lampMat);
    hlR.position.set(0.98, 1.65, frontZ + 0.1);
    locoGroup.add(topLamp, hlL, hlR);
    headlightMeshes.push(topLamp, hlL, hlR);

    // Roof AC / Resistor boxes
    for (let rz = -4.2; rz <= 4.2; rz += 2.8) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, 1.5), METAL_DARK);
      box.position.set(0, bodyCenterY + bodyHeight / 2 + 0.14, rz);
      locoGroup.add(box);
    }
  }

  // Volumetric headlight cone (visible especially at dusk/night!)
  const coneGeo = new THREE.ConeGeometry(4.2, 26, 20, 1, true);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({
    color: '#fef9c3',
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.position.set(0, 1.8, locoLength / 2 + 13);
  cone.rotation.x = 0.07;
  locoGroup.add(cone);
  headlightCones.push(cone);

  // Real dynamic spotlight casting light down the rails
  const spot = new THREE.SpotLight('#fff7d6', 8, 95, Math.PI / 7, 0.55, 1.4);
  spot.position.set(0, 2.9, locoLength / 2 + 0.2);
  spot.target.position.set(0, 0.2, locoLength / 2 + 32);
  locoGroup.add(spot, spot.target);
  headlightSpots.push(spot);

  // Pantograph on electric locomotives
  if (train.loco !== 'WDG-4D') {
    const panto = createPantograph(bodyCenterY + bodyHeight / 2 + 0.05);
    panto.position.z = isVB ? -3.4 : -2.2;
    locoGroup.add(panto);
    pantographs.push(panto);
  }

  // Bogies
  locoGroup.add(createBogie(locoLength / 2 - 3.6, wheels));
  locoGroup.add(createBogie(-locoLength / 2 + 3.4, wheels));
  group.add(locoGroup);

  // ── PASSENGER COACHES ──
  const numCoaches = Math.min(maxCoaches, train.coaches.length);
  let cursorZ = -locoLength / 2 - gap - coachLength / 2;

  const coachRoofMat = new THREE.MeshStandardMaterial({
    color: pal.roof,
    roughness: 0.5,
    metalness: 0.28,
  });
  const coachEndMat = new THREE.MeshStandardMaterial({
    color: pal.body,
    roughness: 0.42,
    metalness: 0.2,
  });

  for (let i = 0; i < numCoaches; i++) {
    const coachCode = train.coaches[i] ?? `S${i + 1}`;
    const cGroup = new THREE.Group();
    cGroup.position.set(0, 0, cursorZ);

    // Inter-coach gangway bellows
    const gangway = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 2.45, gap + 0.25),
      COUPLER_MAT,
    );
    gangway.position.set(0, 2.25, coachLength / 2 + gap / 2);
    cGroup.add(gangway);

    const sideTex = createCoachSideTexture(train.category, coachCode, train.number, false);
    const emTex = createCoachSideTexture(train.category, coachCode, train.number, true);
    disposableTextures.push(sideTex, emTex);

    const sideMat = new THREE.MeshStandardMaterial({
      map: sideTex,
      emissive: new THREE.Color('#ffeed0'),
      emissiveMap: emTex,
      emissiveIntensity: 0.9,
      roughness: 0.36,
      metalness: 0.24,
    });
    coachEmissiveMaterials.push(sideMat);

    const coachMats = [
      sideMat,
      sideMat,
      coachRoofMat,
      BOGIE_MAT,
      coachEndMat,
      coachEndMat,
    ];

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(bodyWidth, bodyHeight - 0.12, coachLength),
      coachMats,
    );
    body.position.set(0, bodyCenterY - 0.06, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    cGroup.add(body);

    // Curved roof crown
    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(bodyWidth - 0.4, 0.26, coachLength - 0.1),
      coachRoofMat,
    );
    crown.position.set(0, bodyCenterY + bodyHeight / 2 - 0.02, 0);
    cGroup.add(crown);

    // Roof AC pods
    [-4.2, 4.2].forEach((az) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 2.1), METAL_DARK);
      pod.position.set(0, bodyCenterY + bodyHeight / 2 + 0.15, az);
      cGroup.add(pod);
    });

    // Underframe battery box
    const under = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.52, 5.2), BOGIE_MAT);
    under.position.set(0, 1.0, 0);
    cGroup.add(under);

    // Red tail lamp / LV indicator on final coach
    if (i === numCoaches - 1) {
      const tailMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
      const tailLamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), tailMat);
      tailLamp.position.set(0, 2.15, -coachLength / 2 - 0.08);
      cGroup.add(tailLamp);
      // Tail glow
      const tailGlow = new THREE.PointLight('#ef4444', 4, 14);
      tailGlow.position.set(0, 2.15, -coachLength / 2 - 0.8);
      cGroup.add(tailGlow);
    }

    // Second pantograph on EMU or VB middle coach
    if ((isVB && i === 1) || (isEMU && i === 2)) {
      const p2 = createPantograph(bodyCenterY + bodyHeight / 2 + 0.05);
      cGroup.add(p2);
      pantographs.push(p2);
    }

    cGroup.add(createBogie(coachLength / 2 - 2.6, wheels));
    cGroup.add(createBogie(-coachLength / 2 + 2.6, wheels));

    group.add(cGroup);
    cursorZ -= coachLength + gap;
  }

  const totalLength = locoLength / 2 - (cursorZ + (coachLength + gap) / 2);

  return {
    group,
    wheels,
    headlightMeshes,
    headlightCones,
    headlightSpots,
    coachEmissiveMaterials,
    pantographs,
    totalLength,
    locoLength,
    dispose: () => {
      disposableTextures.forEach((t) => t.dispose());
    },
  };
}
