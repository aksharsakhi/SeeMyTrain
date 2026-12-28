import * as THREE from 'three';
import type { TrainClassGroup } from '../types/railway';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export interface TrainLivery {
  bodyHex: string;
  stripeHex: string;
  accentHex: string;
  roofHex: string;
  locoBodyHex: string;
  locoStripeHex: string;
  glowColor: string;
  isBullet: boolean;
}

export function getTrainLivery(category: TrainClassGroup): TrainLivery {
  switch (category) {
    case 'vande_bharat':
      return {
        bodyHex: '#f4f7fb',
        stripeHex: '#0b2545',
        accentHex: '#f97316',
        roofHex: '#cbd5e1',
        locoBodyHex: '#f8fafc',
        locoStripeHex: '#f97316',
        glowColor: '#fde68a',
        isBullet: true,
      };
    case 'rajdhani':
      return {
        bodyHex: '#c81e2f',
        stripeHex: '#e2e8f0',
        accentHex: '#fbbf24',
        roofHex: '#64748b',
        locoBodyHex: '#f8fafc',
        locoStripeHex: '#c81e2f',
        glowColor: '#fef3c7',
        isBullet: false,
      };
    case 'shatabdi':
      return {
        bodyHex: '#e5ebf2',
        stripeHex: '#1d4ed8',
        accentHex: '#f59e0b',
        roofHex: '#64748b',
        locoBodyHex: '#f8fafc',
        locoStripeHex: '#1d4ed8',
        glowColor: '#fef3c7',
        isBullet: false,
      };
    case 'suburban':
      return {
        bodyHex: '#f1f0f7',
        stripeHex: '#6d28d9',
        accentHex: '#eab308',
        roofHex: '#64748b',
        locoBodyHex: '#f1f0f7',
        locoStripeHex: '#6d28d9',
        glowColor: '#fef9c3',
        isBullet: false,
      };
    case 'passenger':
      return {
        bodyHex: '#1d4ed8',
        stripeHex: '#93c5fd',
        accentHex: '#facc15',
        roofHex: '#475569',
        locoBodyHex: '#f8fafc',
        locoStripeHex: '#c81e2f',
        glowColor: '#fde68a',
        isBullet: false,
      };
    case 'special':
      return {
        bodyHex: '#c2410c',
        stripeHex: '#e2e8f0',
        accentHex: '#facc15',
        roofHex: '#64748b',
        locoBodyHex: '#f8fafc',
        locoStripeHex: '#c2410c',
        glowColor: '#ffedd5',
        isBullet: false,
      };
    default:
      return {
        bodyHex: '#b91c2c',
        stripeHex: '#e2e8f0',
        accentHex: '#38bdf8',
        roofHex: '#5c6b7e',
        locoBodyHex: '#f8fafc',
        locoStripeHex: '#c81e2f',
        glowColor: '#fde68a',
        isBullet: false,
      };
  }
}

/** Crisp 512x160 procedural locomotive livery (4× less VRAM than 1024x320, ultra fast on phones) */
export function createLocoTexture(category: TrainClassGroup, trainNo: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  const liv = getTrainLivery(category);

  if (liv.isBullet) {
    const bodyGrad = ctx.createLinearGradient(0, 0, 0, 160);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.6, '#eef2f7');
    bodyGrad.addColorStop(1, '#cfd8e3');
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(0, 0, 512, 160);

    ctx.fillStyle = '#091224';
    ctx.fillRect(0, 32, 512, 48);
    for (let i = 0; i < 8; i++) {
      const wx = 55 + i * 51;
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(wx, 37, 41, 38);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.fillRect(wx, 37, 41, 9);
    }

    ctx.fillStyle = '#0b2545';
    ctx.fillRect(0, 86, 512, 20);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 108, 512, 12);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(0, 122, 512, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 132, 512, 28);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 14px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`VANDE BHARAT · ${trainNo}`, 256, 101);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, 160);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.65, '#e8eef5');
    bg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 160);

    ctx.fillStyle = liv.locoStripeHex;
    ctx.fillRect(0, 96, 512, 26);
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 122, 512, 9);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 132, 512, 28);

    // Ventilation louvers
    for (let x = 115; x < 395; x += 24) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(x, 19, 18, 22);
    }

    // Cab doors & windows
    [34, 443].forEach((dx) => {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.strokeRect(dx, 28, 35, 98);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(dx + 7, 36, 21, 27);
    });
    [77, 408].forEach((wx) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(wx, 34, 27, 29);
    });

    ctx.fillStyle = '#0f2952';
    ctx.font = '900 24px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('INDIAN RAILWAYS', 256, 78);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 14px monospace';
    ctx.fillText(`WAP-7 · ${trainNo}`, 256, 114);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Shared coach texture — ONE texture reused across all coaches of the train (10× faster & less VRAM!) */
export function createCoachTexture(
  category: TrainClassGroup,
  trainNo: string,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 144);
  const liv = getTrainLivery(category);

  const grad = ctx.createLinearGradient(0, 0, 0, 144);
  grad.addColorStop(0, liv.bodyHex);
  grad.addColorStop(0.72, liv.bodyHex);
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 144);

  ctx.fillStyle = liv.stripeHex;
  ctx.fillRect(0, 96, 512, 30);
  ctx.fillStyle = liv.accentHex;
  ctx.fillRect(0, 90, 512, 6);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 126, 512, 18);

  // Entry doors
  [10, 473].forEach((dx) => {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
    ctx.fillRect(dx, 18, 29, 106);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(dx + 7, 30, 15, 32);
  });

  // Train number stencil
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(222, 102, 68, 18);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(trainNo, 256, 115);

  // Crisp glowing panoramic windows
  const numWins = liv.isBullet || category === 'shatabdi' ? 10 : 8;
  const startX = 56;
  const span = 400;
  const step = span / numWins;
  const winW = step - 9;

  for (let i = 0; i < numWins; i++) {
    const wx = startX + i * step;
    ctx.fillStyle = '#0b1426';
    ctx.fillRect(wx - 2, 34, winW + 4, 44);
    const wg = ctx.createLinearGradient(0, 36, 0, 76);
    wg.addColorStop(0, '#fef9c3');
    wg.addColorStop(0.65, liv.glowColor);
    wg.addColorStop(1, '#f59e0b');
    ctx.fillStyle = wg;
    ctx.fillRect(wx, 36, winW, 40);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(wx, 36, winW, 9);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createGroundShadowTexture(): THREE.CanvasTexture {
  // Square canvas so radial gradient fades softly to 0 alpha on ALL 4 edges (no hard dark border!)
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
