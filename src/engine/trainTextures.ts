import * as THREE from 'three';
import type { LocoType, TrainCategory } from '../types/railway';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function createBallastTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#333a44';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 2.5;
    const shade = 38 + Math.floor(Math.random() * 52);
    ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
    ctx.fillRect(x, y, r, r);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 48);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTerrainTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#183028';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const sz = 2 + Math.random() * 8;
    const g = 38 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgba(${16 + Math.floor(Math.random() * 14)}, ${g}, ${28 + Math.floor(Math.random() * 16)}, 0.45)`;
    ctx.fillRect(x, y, sz, sz);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 28);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLocoSideTexture(loco: LocoType, trainNo: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 192);

  if (loco === 'VB-SET') {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, 512, 192);
    // Saffron & navy aerodynamic stripe
    ctx.fillStyle = '#0f2952';
    ctx.fillRect(0, 96, 512, 22);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 122, 512, 14);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(0, 140, 512, 8);
    // Dark lower skirt
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 158, 512, 34);
    // Continuous tinted window band
    ctx.fillStyle = '#0b1628';
    ctx.fillRect(18, 42, 476, 46);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 20px Inter, sans-serif';
    ctx.fillText('VANDE BHARAT EXPRESS', 135, 114);
  } else if (loco === 'WDG-4D') {
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 112, 512, 22);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 134, 512, 10);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 30px Inter, sans-serif';
    ctx.fillText('INDIAN RAILWAYS', 120, 90);
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`WDG-4D · ${trainNo}`, 160, 168);
  } else if (loco === 'EMU') {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = '#7c3aed';
    ctx.fillRect(0, 108, 512, 44);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 152, 512, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 164, 512, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px Inter, sans-serif';
    ctx.fillText('MUMBAI / SUBURBAN EMU', 110, 138);
  } else {
    // Classic WAP-7 / WAP-5 crisp white + crimson/navy belt (just like Screenshot 1!)
    ctx.fillStyle = '#edf2f7';
    ctx.fillRect(0, 0, 512, 192);
    // Subtle top bevel tint
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 512, 18);
    // Crimson/Red iconic WAP-7 band
    ctx.fillStyle = '#c81e2f';
    ctx.fillRect(0, 116, 512, 34);
    // Deep blue trim stripe
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 150, 512, 12);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 162, 512, 30);

    // Side louver vents
    ctx.fillStyle = '#475569';
    for (let x = 115; x < 395; x += 24) {
      for (let y = 34; y < 62; y += 6) {
        ctx.fillRect(x, y, 16, 3);
      }
    }

    // Cab doors
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, 44, 122);
    ctx.strokeRect(432, 36, 44, 122);
    // Small door windows
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(46, 48, 24, 30);
    ctx.fillRect(442, 48, 24, 30);

    // Bold Indian Railways text
    ctx.fillStyle = '#0f2952';
    ctx.font = '800 30px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('INDIAN RAILWAYS', 256, 98);

    // Loco code on red band
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`${loco}  ·  ${30100 + (Number(trainNo) % 850)}`, 256, 140);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCoachPalette(category: TrainCategory): {
  body: string;
  stripe: string;
  roof: string;
  accent: string;
  windowGlow: string;
} {
  switch (category) {
    case 'vande_bharat':
      return {
        body: '#f1f5f9',
        stripe: '#0f2952',
        roof: '#cbd5e1',
        accent: '#f97316',
        windowGlow: '#fde68a',
      };
    case 'shatabdi':
      return {
        body: '#e2e8f0',
        stripe: '#1d4ed8',
        roof: '#94a3b8',
        accent: '#f59e0b',
        windowGlow: '#fef08a',
      };
    case 'rajdhani':
      return {
        body: '#b91c1c',
        stripe: '#e2e8f0',
        roof: '#64748b',
        accent: '#fbbf24',
        windowGlow: '#ffedd5',
      };
    case 'suburban':
      return {
        body: '#ede9fe',
        stripe: '#6d28d9',
        roof: '#94a3b8',
        accent: '#f59e0b',
        windowGlow: '#fef9c3',
      };
    case 'passenger':
      return {
        body: '#1e40af',
        stripe: '#93c5fd',
        roof: '#64748b',
        accent: '#fbbf24',
        windowGlow: '#fde68a',
      };
    case 'special':
      return {
        body: '#c2410c',
        stripe: '#e2e8f0',
        roof: '#64748b',
        accent: '#facc15',
        windowGlow: '#ffedd5',
      };
    default:
      // Express / LHB iconic crimson + blue/grey
      return {
        body: '#a81c2b',
        stripe: '#cbd5e1',
        roof: '#526072',
        accent: '#38bdf8',
        windowGlow: '#fde68a',
      };
  }
}

export function createCoachSideTexture(
  category: TrainCategory,
  coachCode: string,
  trainNo: string,
  emissive = false,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  const pal = createCoachPalette(category);

  if (!emissive) {
    ctx.fillStyle = pal.body;
    ctx.fillRect(0, 0, 512, 160);

    // Lower grey/slate stripe
    ctx.fillStyle = pal.stripe;
    ctx.fillRect(0, 108, 512, 34);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, 102, 512, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 142, 512, 18);

    // Doors on both ends
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(10, 26, 30, 114);
    ctx.fillRect(472, 26, 30, 114);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(18, 42, 14, 34);
    ctx.fillRect(480, 42, 14, 34);

    // Coach number & train plate
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(216, 112, 80, 20);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${coachCode}`, 256, 127);

    ctx.fillStyle = category === 'rajdhani' || category === 'express' || category === 'special' ? '#f8fafc' : '#0f2952';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(trainNo, 70, 126);
    ctx.fillText(trainNo, 442, 126);
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 512, 160);
  }

  // Panoramic warm glowing windows
  const isVB = category === 'vande_bharat' || category === 'shatabdi';
  const numWindows = isVB ? 9 : 8;
  const startX = 56;
  const span = 400;
  const step = span / numWindows;
  const winW = step - 10;

  for (let i = 0; i < numWindows; i++) {
    const wx = startX + i * step;
    if (emissive) {
      // Slight variation across windows for realism
      const lit = (i * 7 + coachCode.charCodeAt(0)) % 9 !== 0;
      if (lit) {
        const g = ctx.createLinearGradient(0, 44, 0, 88);
        g.addColorStop(0, '#fef9c3');
        g.addColorStop(0.6, pal.windowGlow);
        g.addColorStop(1, '#f59e0b');
        ctx.fillStyle = g;
        ctx.fillRect(wx, 44, winW, 44);
      }
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(wx - 2, 42, winW + 4, 48);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(wx, 44, winW, 44);
      // Window glass tint divider
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.fillRect(wx, 44, winW, 10);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Authentic Indian Railways yellow station board with black frame! */
export function createStationBoardTexture(name: string, code: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 476, 124);

  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  const upper = name.toUpperCase();
  const fontSize = upper.length > 20 ? 28 : upper.length > 14 ? 36 : 44;
  ctx.font = `900 ${fontSize}px Inter, sans-serif`;
  ctx.fillText(upper, 256, 86, 448);

  ctx.font = '700 22px monospace';
  ctx.fillText(`CODE: ${code.toUpperCase()}`, 256, 126);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
