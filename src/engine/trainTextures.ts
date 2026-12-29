/**
 * Physically Based Rendering (PBR) procedural texture suite (POT dimensions for WebGL1+2 safety!):
 *  - Color/Albedo map (SRGBColorSpace) with dark reflective glass albedo so emissive toggles cleanly!
 *  - Normalized Sobel tangent-space Normal map (NoColorSpace, aspect-corrected, anisotropy 4)
 *  - Single packed ORM DataTexture (R=1 AO, G=Roughness, B=Metalness, A=255 -> 50% less VRAM!)
 *  - Emissive map (SRGBColorSpace) with crisp LED glyphs (never solid glowing bricks!)
 *  - Radial ground contact AO shadow texture + symmetric perforated metallic grille alphaMap
 */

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
  stripeMetal: number;
  accentHex: string;
  accentMetal: number;
  roofHex: string;
  locoBodyHex: string;
  locoStripeHex: string;
  glowColor: string;
  isBullet: boolean;
}

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  ormMap: THREE.DataTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function getTrainLivery(category: TrainClassGroup): TrainLivery {
  switch (category) {
    case 'vande_bharat':
      return {
        bodyHex: '#f4f7fb',
        stripeHex: '#0b2545',
        stripeMetal: 0.08,
        accentHex: '#f97316',
        accentMetal: 0.06,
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
        stripeMetal: 0.78,
        accentHex: '#fbbf24',
        accentMetal: 0.82,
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
        stripeMetal: 0.08,
        accentHex: '#f59e0b',
        accentMetal: 0.72,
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
        stripeMetal: 0.06,
        accentHex: '#eab308',
        accentMetal: 0.65,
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
        stripeMetal: 0.12,
        accentHex: '#facc15',
        accentMetal: 0.6,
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
        stripeMetal: 0.7,
        accentHex: '#facc15',
        accentMetal: 0.78,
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
        stripeMetal: 0.75,
        accentHex: '#38bdf8',
        accentMetal: 0.5,
        roofHex: '#5c6b7e',
        locoBodyHex: '#f8fafc',
        locoStripeHex: '#c81e2f',
        glowColor: '#fde68a',
        isBullet: false,
      };
  }
}

/** Normalized 3x3 Sobel height-to-normal DataTexture with world-aspect slope correction */
function heightToNormalTexture(
  height: Float32Array,
  w: number,
  h: number,
  strengthX: number,
  strengthY: number,
): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  const sample = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    return height[cy * w + cx];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      // Divide Sobel sum by 8 for proper unit derivative scale before applying strength
      const dx = ((tr + 2 * r + br - (tl + 2 * l + bl)) / 8) * strengthX;
      const dy = ((bl + 2 * b + br - (tl + 2 * t + tr)) / 8) * strengthY;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);

      const i = (y * w + x) * 4;
      data[i] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

/** Packed ORM texture: R = AO (1.0), G = Roughness, B = Metalness, A = 255 (cuts VRAM by 50%!) */
function makeOrmDataTexture(rough: Float32Array, metal: Float32Array, w: number, h: number): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    data[o] = 255;
    data[o + 1] = Math.round(Math.max(0, Math.min(1, rough[i])) * 255);
    data[o + 2] = Math.round(Math.max(0, Math.min(1, metal[i])) * 255);
    data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

function makeRectSetter(w: number, h: number) {
  return (arr: Float32Array, x0: number, y0: number, rw: number, rh: number, val: number) => {
    const xMin = Math.max(0, Math.floor(x0));
    const yMin = Math.max(0, Math.floor(y0));
    const xMax = Math.min(w, Math.ceil(x0 + rw));
    const yMax = Math.min(h, Math.ceil(y0 + rh));
    for (let y = yMin; y < yMax; y++) {
      for (let x = xMin; x < xMax; x++) {
        arr[y * w + x] = val;
      }
    }
  };
}

function paintDarkTintedGlass(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const gg = ctx.createLinearGradient(0, y, 0, y + h);
  gg.addColorStop(0, '#0a1628');
  gg.addColorStop(0.45, '#172b47');
  gg.addColorStop(1, '#091220');
  ctx.fillStyle = gg;
  ctx.fillRect(x, y, w, h);
  // Subtle diagonal sky specular reflection streak
  ctx.fillStyle = 'rgba(186, 230, 253, 0.14)';
  ctx.fillRect(x + 2, y + 3, w - 4, 4);
}

/**
 * Full POT 512x128 PBR texture suite for locomotive sides.
 */
export function createLocoPbrTextures(category: TrainClassGroup, trainNo: string): PbrTextureSet {
  const w = 512;
  const h = 128;
  const [c, ctx] = makeCanvas(w, h);
  const [ec, ectx] = makeCanvas(w, h);
  const height = new Float32Array(w * h);
  const rough = new Float32Array(w * h);
  const metal = new Float32Array(w * h);
  const setRect = makeRectSetter(w, h);
  const liv = getTrainLivery(category);

  // Dielectric painted aluminum/steel base
  height.fill(0.55);
  rough.fill(0.3);
  metal.fill(0.05);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  if (liv.isBullet) {
    const bodyGrad = ctx.createLinearGradient(0, 0, 0, h);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.6, '#eef2f7');
    bodyGrad.addColorStop(1, '#c8d3e0');
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle aluminum panel seams
    for (let x = 64; x < w; x += 64) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
      ctx.fillRect(x, 0, 1, 106);
      setRect(height, x, 0, 1, 106, 0.3);
    }

    // Continuous dark tinted panoramic glass band
    ctx.fillStyle = '#060f1e';
    ctx.fillRect(0, 26, w, 38);
    setRect(height, 0, 26, w, 38, 0.32);

    for (let i = 0; i < 8; i++) {
      const wx = 55 + i * 51;
      paintDarkTintedGlass(ctx, wx, 30, 41, 30);
      setRect(height, wx, 30, 41, 30, 0.14);
      setRect(rough, wx, 30, 41, 30, 0.05);
      setRect(metal, wx, 30, 41, 30, 0.0); // dielectric glass!

      // Emissive warm cabin glow (1px inset, dimmed top tint strip)
      const eg = ectx.createLinearGradient(0, 31, 0, 59);
      eg.addColorStop(0, '#d6b662');
      eg.addColorStop(0.65, '#fcd34d');
      eg.addColorStop(1, '#b45309');
      ectx.fillStyle = eg;
      ectx.fillRect(wx + 1, 31, 39, 28);
      ectx.fillStyle = 'rgba(0, 0, 0, 0.32)';
      ectx.fillRect(wx + 1, 31, 39, 6);
    }

    // Navy & vivid saffron aerodynamic bands + crisp LED glyph nameplate
    ctx.fillStyle = '#0b2545';
    ctx.fillRect(0, 69, w, 16);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 86, w, 10);
    setRect(height, 0, 86, w, 10, 0.65);
    setRect(rough, 0, 86, w, 10, 0.25);
    setRect(metal, 0, 86, w, 10, 0.06);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(0, 97, w, 5);
    setRect(height, 0, 97, w, 5, 0.6);
    setRect(rough, 0, 97, w, 5, 0.24);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 104, w, 24);
    setRect(rough, 0, 104, w, 24, 0.85);
    setRect(metal, 0, 104, w, 24, 0.14);
    setRect(height, 0, 104, w, 24, 0.28);

    // Crisp dark bezel LED route nameplate (emit glyphs ONLY, never a solid block!)
    const label = `VANDE BHARAT · ${trainNo}`;
    ctx.font = '800 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bw = Math.min(250, Math.ceil(ctx.measureText(label).width) + 18);
    const bx = Math.round(256 - bw / 2);
    ctx.fillStyle = '#040a18';
    ctx.fillRect(bx, 70, bw, 14);
    setRect(rough, bx, 70, bw, 14, 0.06);
    setRect(metal, bx, 70, bw, 14, 0.0);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(label, 256, 77, bw - 8);

    ectx.font = ctx.font;
    ectx.textAlign = 'center';
    ectx.textBaseline = 'middle';
    ectx.fillStyle = '#60a5fa';
    ectx.fillText(label, 256, 77, bw - 8);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.64, '#e6edf5');
    bg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Corrugated steel side ribs (skip center text band y=44..72!)
    for (let y = 10; y < 42; y += 5) {
      setRect(height, 92, y, 328, 2, 0.62);
    }

    ctx.fillStyle = liv.locoStripeHex;
    ctx.fillRect(0, 77, w, 21);
    setRect(rough, 0, 77, w, 21, 0.26);
    setRect(metal, 0, 77, w, 21, 0.05);

    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 98, w, 7);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 106, w, 22);
    setRect(rough, 0, 106, w, 22, 0.86);
    setRect(metal, 0, 106, w, 22, 0.14);
    setRect(height, 0, 106, w, 22, 0.25);

    // Raised ventilation louvers with deep aligned slats
    for (let x = 115; x < 395; x += 24) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(x, 15, 18, 18);
      setRect(height, x, 15, 18, 18, 0.34);
      setRect(rough, x, 15, 18, 18, 0.5);
      setRect(metal, x, 15, 18, 18, 0.72);
      for (let sy = 17; sy < 32; sy += 4) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x + 1, sy, 16, 2);
        setRect(height, x + 1, sy, 16, 2, 0.12);
      }
    }

    // Cab doors & windows with full warm dome-to-console interior emissive gradient
    [34, 443].forEach((dx) => {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.strokeRect(dx, 22, 35, 78);
      setRect(height, dx, 22, 35, 78, 0.44);
      paintDarkTintedGlass(ctx, dx + 7, 29, 21, 22);
      setRect(height, dx + 7, 29, 21, 22, 0.16);
      setRect(rough, dx + 7, 29, 21, 22, 0.05);
      setRect(metal, dx + 7, 29, 21, 22, 0.0);

      const dg = ectx.createLinearGradient(0, 30, 0, 50);
      dg.addColorStop(0, 'rgba(253, 230, 138, 0.28)');
      dg.addColorStop(0.55, 'rgba(253, 230, 138, 0.72)');
      dg.addColorStop(1, 'rgba(56, 189, 248, 0.48)');
      ectx.fillStyle = dg;
      ectx.fillRect(dx + 8, 30, 19, 20);
    });
    [77, 408].forEach((wx) => {
      paintDarkTintedGlass(ctx, wx, 27, 27, 23);
      setRect(height, wx, 27, 27, 23, 0.16);
      setRect(rough, wx, 27, 27, 23, 0.05);
      setRect(metal, wx, 27, 27, 23, 0.0);

      const cg = ectx.createLinearGradient(0, 28, 0, 49);
      cg.addColorStop(0, 'rgba(254, 243, 199, 0.32)');
      cg.addColorStop(0.6, 'rgba(253, 230, 138, 0.85)');
      cg.addColorStop(1, 'rgba(217, 119, 6, 0.4)');
      ectx.fillStyle = cg;
      ectx.fillRect(wx + 1, 28, 25, 21);
    });

    // Metallic chrome rivet trims
    for (let x = 20; x < w - 20; x += 32) {
      setRect(height, x, 75, 2, 2, 0.85);
      setRect(metal, x, 75, 2, 2, 0.9);
    }

    ctx.fillStyle = '#0f2952';
    ctx.font = '900 22px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('INDIAN RAILWAYS', 256, 58);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px monospace';
    ctx.fillText(`WAP-7 · ${trainNo}`, 256, 88);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  // Aspect-corrected normalized Sobel (loco 20.5m x 2.95m vs 512x128 -> Y 1.74x wider in meters)
  const normalMap = heightToNormalTexture(height, w, h, 3.6, 6.2);
  const ormMap = makeOrmDataTexture(rough, metal, w, h);

  return {
    map,
    normalMap,
    ormMap,
    emissiveMap,
    dispose() {
      map.dispose();
      emissiveMap.dispose();
      normalMap.dispose();
      ormMap.dispose();
    },
  };
}

/**
 * Shared POT 512x128 PBR texture suite for passenger coaches.
 */
export function createCoachPbrTextures(category: TrainClassGroup, trainNo: string): PbrTextureSet {
  const w = 512;
  const h = 128;
  const [c, ctx] = makeCanvas(w, h);
  const [ec, ectx] = makeCanvas(w, h);
  const height = new Float32Array(w * h);
  const rough = new Float32Array(w * h);
  const metal = new Float32Array(w * h);
  const setRect = makeRectSetter(w, h);
  const liv = getTrainLivery(category);

  // Dielectric painted lacquer base
  height.fill(0.56);
  rough.fill(0.28);
  metal.fill(0.04);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, liv.bodyHex);
  grad.addColorStop(0.75, liv.bodyHex);
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stainless steel lower side fluting (only in bare mid band y=74..84, NEVER bleeding into stripe/LED!)
  for (let y = 74; y <= 82; y += 4) {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(44, y, 424, 1);
    setRect(height, 44, y, 424, 1, 0.72);
    setRect(metal, 44, y, 424, 1, 0.65);
  }

  // Painted or brushed stainless stripe
  ctx.fillStyle = liv.stripeHex;
  ctx.fillRect(0, 86, w, 26);
  setRect(height, 0, 86, w, 26, 0.56);
  setRect(rough, 0, 86, w, 26, liv.stripeMetal > 0.4 ? 0.28 : 0.26);
  setRect(metal, 0, 86, w, 26, liv.stripeMetal);

  // Accent pin-stripe (gold metallic on Rajdhani, painted saffron on Vande Bharat!)
  ctx.fillStyle = liv.accentHex;
  ctx.fillRect(0, 80, w, 5);
  setRect(height, 0, 80, w, 5, 0.62);
  setRect(rough, 0, 80, w, 5, liv.accentMetal > 0.4 ? 0.22 : 0.26);
  setRect(metal, 0, 80, w, 5, liv.accentMetal);

  // Matte underframe skirt
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 112, w, 16);
  setRect(rough, 0, 112, w, 16, 0.86);
  setRect(metal, 0, 112, w, 16, 0.14);
  setRect(height, 0, 112, w, 16, 0.24);

  // Panel vertical seams
  for (let x = 44; x < 470; x += 48) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.08)';
    ctx.fillRect(x, 6, 1, 106);
    setRect(height, x, 6, 1, 106, 0.3);
  }

  // Entry doors
  [10, 473].forEach((dx) => {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.3)';
    ctx.fillRect(dx, 16, 29, 94);
    setRect(height, dx, 16, 29, 94, 0.36);
    paintDarkTintedGlass(ctx, dx + 7, 26, 15, 29);
    setRect(height, dx + 7, 26, 15, 29, 0.16);
    setRect(rough, dx + 7, 26, 15, 29, 0.04);
    setRect(metal, dx + 7, 26, 15, 29, 0.0);
    ectx.fillStyle = '#fde68a';
    ectx.fillRect(dx + 8, 30, 13, 21);
  });

  // Crisp LED destination/number board (smooth glass bezel, emits ONLY digits!)
  ctx.fillStyle = '#07101f';
  ctx.fillRect(220, 91, 72, 16);
  setRect(height, 220, 91, 72, 16, 0.56);
  setRect(rough, 220, 91, 72, 16, 0.06);
  setRect(metal, 220, 91, 72, 16, 0.0);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 11px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(trainNo, 256, 99);

  ectx.fillStyle = '#f59e0b';
  ectx.font = '800 11px monospace';
  ectx.textAlign = 'center';
  ectx.textBaseline = 'middle';
  ectx.fillText(trainNo, 256, 99);

  // Recessed panoramic windows (dark reflective albedo + dielectric glass PBR + emissive interior glow!)
  const numWins = liv.isBullet || category === 'shatabdi' ? 10 : 8;
  const startX = 56;
  const span = 400;
  const step = span / numWins;
  const winW = step - 9;

  for (let i = 0; i < numWins; i++) {
    const wx = startX + i * step;
    ctx.fillStyle = '#08111f';
    ctx.fillRect(wx - 2, 30, winW + 4, 39);
    setRect(height, wx - 2, 30, winW + 4, 39, 0.25);

    paintDarkTintedGlass(ctx, wx, 32, winW, 35);
    setRect(height, wx, 32, winW, 35, 0.14);
    setRect(rough, wx, 32, winW, 35, 0.05);
    setRect(metal, wx, 32, winW, 35, 0.0); // dielectric glass!

    // Subtle curtain/interior lighting variation per window
    const dim = i % 3 === 0 ? 0.65 : i % 5 === 0 ? 0.45 : 1.0;
    const eg = ectx.createLinearGradient(0, 33, 0, 66);
    eg.addColorStop(0, `rgba(214, 182, 98, ${dim * 0.72})`);
    eg.addColorStop(0.55, `rgba(252, 211, 77, ${dim * 0.95})`);
    eg.addColorStop(1, `rgba(217, 119, 6, ${dim * 0.6})`);
    ectx.fillStyle = eg;
    ectx.fillRect(wx + 1, 33, winW - 2, 33);
    ectx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ectx.fillRect(wx + 1, 33, winW - 2, 6);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  const normalMap = heightToNormalTexture(height, w, h, 3.6, 7.2);
  const ormMap = makeOrmDataTexture(rough, metal, w, h);

  return {
    map,
    normalMap,
    ormMap,
    emissiveMap,
    dispose() {
      map.dispose();
      emissiveMap.dispose();
      normalMap.dispose();
      ormMap.dispose();
    },
  };
}

/** Soft radial contact AO shadow texture (bound as `map`, NOT `alphaMap`, since RGB is black) */
export function createGroundShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.2)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Symmetric perforated metallic louver grille cutout alphaMap (Feature #3) */
export function createGrilleAlphaTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 64, 6);
  ctx.fillRect(0, 58, 64, 6);
  ctx.fillRect(0, 0, 6, 64);
  ctx.fillRect(58, 0, 6, 64);
  // Symmetric rectangular horizontal slats + vertical brace
  for (let y = 11; y <= 51; y += 8) {
    ctx.fillRect(4, y, 56, 3);
  }
  ctx.fillRect(30, 4, 4, 56);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}
