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
  windowTint: string;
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
        windowTint: '#0f172a',
        glowColor: '#fde68a',
        isBullet: true,
      };
    case 'rajdhani':
      return {
        bodyHex: '#a61c2b',
        stripeHex: '#dfe6ee',
        accentHex: '#f59e0b',
        roofHex: '#4b5563',
        locoBodyHex: '#eef2f6',
        locoStripeHex: '#b91c1c',
        windowTint: '#0c1628',
        glowColor: '#ffedd5',
        isBullet: false,
      };
    case 'shatabdi':
      return {
        bodyHex: '#e5ebf2',
        stripeHex: '#1d4ed8',
        accentHex: '#f59e0b',
        roofHex: '#64748b',
        locoBodyHex: '#f1f5f9',
        locoStripeHex: '#1d4ed8',
        windowTint: '#0b1629',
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
        windowTint: '#0f172a',
        glowColor: '#fef9c3',
        isBullet: false,
      };
    case 'passenger':
      return {
        bodyHex: '#1e3a8a',
        stripeHex: '#93c5fd',
        accentHex: '#facc15',
        roofHex: '#475569',
        locoBodyHex: '#eef2f6',
        locoStripeHex: '#b91c1c',
        windowTint: '#091120',
        glowColor: '#fde68a',
        isBullet: false,
      };
    case 'special':
      return {
        bodyHex: '#9a3412',
        stripeHex: '#e2e8f0',
        accentHex: '#facc15',
        roofHex: '#4b5563',
        locoBodyHex: '#eef2f6',
        locoStripeHex: '#c2410c',
        windowTint: '#0c1628',
        glowColor: '#ffedd5',
        isBullet: false,
      };
    default:
      // Superfast / Express iconic LHB crimson & metallic grey
      return {
        bodyHex: '#9e1c2b',
        stripeHex: '#cfd8e3',
        accentHex: '#38bdf8',
        roofHex: '#4f5b6b',
        locoBodyHex: '#eef2f6',
        locoStripeHex: '#c81e2f',
        windowTint: '#0b1629',
        glowColor: '#fde68a',
        isBullet: false,
      };
  }
}

export function createLocoTexture(category: TrainClassGroup, trainNo: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 320);
  const liv = getTrainLivery(category);

  if (liv.isBullet) {
    // Vande Bharat metallic pearl white + continuous navy glass band + saffron accent
    const bodyGrad = ctx.createLinearGradient(0, 0, 0, 320);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.55, '#eef2f7');
    bodyGrad.addColorStop(1, '#cfd8e3');
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(0, 0, 1024, 320);

    // Continuous aerodynamic window band
    ctx.fillStyle = '#091224';
    ctx.fillRect(0, 62, 1024, 96);
    // Warm subtle window panes inside band
    for (let i = 0; i < 8; i++) {
      const wx = 110 + i * 102;
      const wg = ctx.createLinearGradient(0, 72, 0, 148);
      wg.addColorStop(0, 'rgba(254, 243, 199, 0.92)');
      wg.addColorStop(1, 'rgba(245, 158, 11, 0.72)');
      ctx.fillStyle = wg;
      ctx.fillRect(wx, 72, 82, 76);
      // Mullion reflection
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.fillRect(wx, 72, 82, 18);
    }

    // Navy & Saffron aerodynamic stripes
    ctx.fillStyle = '#0b2545';
    ctx.fillRect(0, 170, 1024, 38);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 212, 1024, 22);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(0, 238, 1024, 12);
    // Dark lower skirt fairing
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 260, 1024, 60);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 26px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`VANDE BHARAT EXPRESS  ·  ${trainNo}`, 512, 198);
  } else {
    // Authentic WAP-7 Indian Railways Electric Locomotive
    const bg = ctx.createLinearGradient(0, 0, 0, 320);
    bg.addColorStop(0, '#f8fafc');
    bg.addColorStop(0.65, '#e8eef5');
    bg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 320);

    // Subtle horizontal body corrugations
    ctx.fillStyle = 'rgba(15, 23, 42, 0.05)';
    for (let y = 12; y < 190; y += 16) {
      ctx.fillRect(0, y, 1024, 2);
    }

    // Crimson WAP-7 signature waist belt + navy pinstripe
    ctx.fillStyle = liv.locoStripeHex;
    ctx.fillRect(0, 194, 1024, 52);
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 246, 1024, 18);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 264, 1024, 56);

    // Machine-room upper ventilation louvers
    for (let x = 230; x < 790; x += 48) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(x, 38, 36, 46);
      ctx.fillStyle = '#1e293b';
      for (let ly = 44; ly < 80; ly += 8) {
        ctx.fillRect(x + 4, ly, 28, 3);
      }
    }

    // Left & right cab doors + windows
    [68, 886].forEach((dx) => {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 4;
      ctx.strokeRect(dx, 56, 70, 198);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(dx + 14, 72, 42, 54);
      ctx.fillStyle = 'rgba(148, 197, 255, 0.25)';
      ctx.fillRect(dx + 18, 76, 14, 46);
      // Chrome vertical handrail
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(dx - 8, 92, 4, 130);
    });

    // Side cab windows
    [154, 816].forEach((wx) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(wx, 68, 54, 58);
    });

    // Crisp authentic typography
    ctx.fillStyle = '#0f2952';
    ctx.font = '900 50px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('INDIAN RAILWAYS', 512, 160);

    // Loco number plate
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 28px "JetBrains Mono", monospace';
    ctx.fillText(`WAP-7  ·  ${30200 + (parseInt(trainNo, 10) || 100) % 750}`, 512, 230);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createCoachTexture(
  category: TrainClassGroup,
  coachCode: string,
  trainNo: string,
  emissive = false,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 288);
  const liv = getTrainLivery(category);

  if (!emissive) {
    // Base paint with subtle vertical curvature shading
    const grad = ctx.createLinearGradient(0, 0, 0, 288);
    grad.addColorStop(0, liv.bodyHex);
    grad.addColorStop(0.7, liv.bodyHex);
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 288);

    // Subtle LHB stainless steel / side seam lines
    ctx.fillStyle = liv.stripeHex;
    ctx.fillRect(0, 194, 1024, 58);
    ctx.fillStyle = liv.accentHex;
    ctx.fillRect(0, 184, 1024, 10);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 252, 1024, 36);

    // Entry doors both ends
    [22, 944].forEach((dx) => {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
      ctx.fillRect(dx, 36, 58, 212);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(dx + 14, 62, 30, 62);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.3)';
      ctx.fillRect(dx + 18, 66, 10, 54);
    });

    // Destination/Coach number board
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(450, 206, 124, 34);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(coachCode || 'LHB', 512, 231);

    // Train number stencil
    ctx.fillStyle =
      category === 'rajdhani' || category === 'express' || category === 'superfast' || category === 'special'
        ? '#0f172a'
        : '#f8fafc';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(trainNo, 148, 230);
    ctx.fillText(trainNo, 876, 230);
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 1024, 288);
  }

  // Panoramic coach windows
  const numWins = liv.isBullet || category === 'shatabdi' ? 10 : 8;
  const startX = 112;
  const span = 800;
  const step = span / numWins;
  const winW = step - 18;

  for (let i = 0; i < numWins; i++) {
    const wx = startX + i * step;
    if (emissive) {
      const lit = (i * 11 + coachCode.charCodeAt(0)) % 7 !== 0;
      if (lit) {
        const wg = ctx.createLinearGradient(0, 74, 0, 152);
        wg.addColorStop(0, '#fef9c3');
        wg.addColorStop(0.55, liv.glowColor);
        wg.addColorStop(1, '#f59e0b');
        ctx.fillStyle = wg;
        ctx.fillRect(wx, 74, winW, 78);
      }
    } else {
      ctx.fillStyle = '#0b1426';
      ctx.fillRect(wx - 4, 70, winW + 8, 86);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(wx, 74, winW, 78);
      // Tinted upper glare reflection
      ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(wx, 74, winW, 20);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createGroundShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 256);
  const g = ctx.createRadialGradient(64, 128, 10, 64, 128, 120);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  g.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  return new THREE.CanvasTexture(c);
}
