export type FxMood = 'auto' | 'day' | 'golden' | 'storm' | 'night';
export type ResolvedFxMood = 'day' | 'golden' | 'storm' | 'night';
export type FxQuality = 'auto' | 'high' | 'lite';

export interface FxConfig {
  mood: FxMood;
  quality: FxQuality;
  instancing: boolean;
  pbr: boolean;
  normalAlphaShadow: boolean;
  ibl: boolean;
  rain: boolean;
  planarReflections: boolean;
  gpuParticles: boolean;
  emissive: boolean;
  hdrBloom: boolean;
  volumetricLight: boolean;
  motionBlur: boolean;
  colorGrading: boolean;
}

export const DEFAULT_FX_CONFIG: FxConfig = {
  mood: 'auto',
  quality: 'auto',
  instancing: true,
  pbr: true,
  normalAlphaShadow: true,
  ibl: true,
  rain: false,
  planarReflections: true,
  gpuParticles: true,
  emissive: true,
  hdrBloom: true,
  volumetricLight: true,
  motionBlur: true,
  colorGrading: true,
};

/** Resolve 'auto' mood from real Indian Standard Time (IST = UTC+5:30) */
export function resolveMood(mood: FxMood): ResolvedFxMood {
  if (mood !== 'auto') return mood;
  const now = new Date();
  const istMin = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
  if (istMin >= 360 && istMin < 990) return 'day'; // 06:00 – 16:30
  if (istMin >= 990 && istMin < 1140) return 'golden'; // 16:30 – 19:00
  return 'night'; // 19:00 – 06:00
}

export interface MoodPreset {
  sunColor: string;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  iblIntensity: number;
  windowEmissive: number;
  headlightIntensity: number;
  tailMoodMul: number;
  bloomStrength: number;
  bloomThreshold: number;
  exposure: number;
  gradeLift: [number, number, number];
  gradeGamma: [number, number, number];
  gradeGain: [number, number, number];
  saturation: number;
  contrast: number;
  /** Applied directly to MapLibre's satellite-base raster layer UNDERNEATH the 3D train so HDR glow stays crisp! */
  basemapBrightnessMax: number;
  basemapSaturation: number;
  basemapContrast: number;
}

export const MOOD_PRESETS: Record<ResolvedFxMood, MoodPreset> = {
  day: {
    sunColor: '#fff5e0',
    sunIntensity: 2.25,
    sunDir: [0.58, 0.72, 0.38],
    hemiSky: '#a8d4ff',
    hemiGround: '#595046',
    hemiIntensity: 0.92,
    iblIntensity: 1.0,
    windowEmissive: 0.12,
    headlightIntensity: 0.55,
    tailMoodMul: 0.45,
    bloomStrength: 0.24,
    bloomThreshold: 1.25,
    exposure: 1.02,
    gradeLift: [0.0, 0.0, 0.008],
    gradeGamma: [1.0, 1.0, 1.0],
    gradeGain: [1.03, 1.01, 0.98],
    saturation: 1.08,
    contrast: 1.05,
    basemapBrightnessMax: 0.98,
    basemapSaturation: 0.05,
    basemapContrast: 0.1,
  },
  golden: {
    sunColor: '#ffcf96',
    sunIntensity: 2.15,
    sunDir: [-0.72, 0.34, 0.6],
    hemiSky: '#f5a97f',
    hemiGround: '#3d3145',
    hemiIntensity: 0.85,
    iblIntensity: 1.0,
    windowEmissive: 1.05,
    headlightIntensity: 1.45,
    tailMoodMul: 0.72,
    bloomStrength: 0.42,
    bloomThreshold: 1.08,
    exposure: 1.02,
    gradeLift: [0.01, 0.003, 0.02],
    gradeGamma: [1.01, 0.99, 0.97],
    gradeGain: [1.06, 0.99, 0.92],
    saturation: 1.12,
    contrast: 1.06,
    basemapBrightnessMax: 0.76,
    basemapSaturation: 0.1,
    basemapContrast: 0.12,
  },
  storm: {
    sunColor: '#b7d0f2',
    sunIntensity: 1.05,
    sunDir: [0.35, 0.84, 0.4],
    hemiSky: '#607799',
    hemiGround: '#1e2736',
    hemiIntensity: 0.88,
    iblIntensity: 0.9,
    windowEmissive: 1.65,
    headlightIntensity: 2.2,
    tailMoodMul: 0.88,
    bloomStrength: 0.62,
    bloomThreshold: 0.88,
    exposure: 1.04,
    gradeLift: [0.0, 0.012, 0.028],
    gradeGamma: [0.96, 1.0, 1.04],
    gradeGain: [0.92, 0.98, 1.07],
    saturation: 0.92,
    contrast: 1.12,
    basemapBrightnessMax: 0.4,
    basemapSaturation: -0.35,
    basemapContrast: 0.18,
  },
  night: {
    sunColor: '#8db4ff',
    sunIntensity: 0.68,
    sunDir: [-0.4, 0.65, -0.64],
    hemiSky: '#243a68',
    hemiGround: '#0a101f',
    hemiIntensity: 0.56,
    iblIntensity: 0.72,
    windowEmissive: 2.15,
    headlightIntensity: 2.55,
    tailMoodMul: 1.0,
    bloomStrength: 0.72,
    bloomThreshold: 0.82,
    exposure: 1.06,
    gradeLift: [0.0, 0.008, 0.03],
    gradeGamma: [0.98, 1.0, 1.05],
    gradeGain: [0.94, 0.99, 1.08],
    saturation: 1.12,
    contrast: 1.12,
    basemapBrightnessMax: 0.24,
    basemapSaturation: -0.25,
    basemapContrast: 0.12,
  },
};
