import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import {
  TRAIN_CATEGORY_META,
  type CameraMode,
  type LiveMapTrain,
  type MapStyleMode,
  type TrainClassGroup,
  type TrainRouteData,
} from '../types/railway';
import { MOOD_PRESETS, resolveMood, type FxConfig } from '../types/fx';
import {
  COACH_LENGTH_M,
  COUPLER_GAP_M,
  createRealTrainCustomLayer,
  LOCO_LENGTH_M,
  type RealTrainLayerController,
} from '../engine/trainLayer';
import {
  buildTangentLine,
  haversineMeters,
  offsetLngLat,
  TrackSpline,
  type TrackPose,
} from '../utils/geoTrack';

interface RealMapEngineProps {
  trains: LiveMapTrain[];
  trainsFetchedAt: number;
  activeCategories: Set<TrainClassGroup>;
  onlyLiveGps: boolean;
  selectedTrainNo: string | null;
  selectedTrainLive: {
    trainNo: string;
    lat: number;
    lng: number;
    bearing: number | null;
    speedKmh: number;
    isMovingLive: boolean;
    category: TrainClassGroup;
    coachCount: number;
  } | null;
  selectedRoute: TrainRouteData | null;
  cameraMode: CameraMode;
  mapStyle: MapStyleMode;
  showRadarOverlay: boolean;
  showBuildings3D: boolean;
  hasSelectedTrain: boolean;
  fxConfig: FxConfig;
  resetSignal: number;
  onPickTrain: (train: LiveMapTrain) => void;
}

const ZOOM_3D_HANDOFF = 14.4;
const ESRI_SATELLITE_TILES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
];
const TERRARIUM_DEM_TILES = [
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
];
const LOKO_RAIL_TILES = ['https://lokox.devh.in/api/v1/map/tiles/{z}/{x}/{y}.pbf'];

function buildMapStyle(
  mode: MapStyleMode,
  showBuildings3D: boolean,
  includeTerrain = false,
): StyleSpecification {
  const isSat = mode === 'satellite';
  const isStreet = mode === 'street';

  const sources: StyleSpecification['sources'] = {
    openmaptiles: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
    },
    'loko-rail': {
      type: 'vector',
      tiles: LOKO_RAIL_TILES,
      minzoom: 7,
      maxzoom: 16,
    },
  };

  if (isSat) {
    sources.satellite = {
      type: 'raster',
      tiles: ESRI_SATELLITE_TILES,
      tileSize: 256,
      maxzoom: 18,
      attribution: '© Esri · Maxar · Earthstar Geographics',
    };
    sources['terrain-dem'] = {
      type: 'raster-dem',
      tiles: TERRARIUM_DEM_TILES,
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 13,
    };
  }

  const layers: StyleSpecification['layers'] = [
    {
      id: 'bg',
      type: 'background',
      paint: {
        'background-color': isSat ? '#071426' : isStreet ? '#dce6f2' : '#05122b',
      },
    },
  ];

  if (isSat) {
    layers.push({
      id: 'satellite-base',
      type: 'raster',
      source: 'satellite',
      paint: {
        'raster-brightness-max': 0.98,
        'raster-contrast': 0.1,
      },
    });
  } else {
    layers.push(
      {
        id: 'landcover-wood',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['==', ['get', 'class'], 'wood'],
        paint: {
          'fill-color': isStreet ? '#cfe4c9' : '#092238',
          'fill-opacity': 0.72,
        },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: { 'fill-color': isStreet ? '#93c5fd' : '#040c1f' },
      },
      {
        id: 'landuse-residential',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial']]],
        paint: {
          'fill-color': isStreet ? '#e5e7eb' : '#0a1f42',
          'fill-opacity': 0.52,
        },
      },
    );
  }

  layers.push(
    {
      id: 'admin-borders',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'boundary',
      filter: ['<=', ['get', 'admin_level'], 4],
      paint: {
        'line-color': isSat
          ? 'rgba(255,255,255,0.26)'
          : isStreet
            ? 'rgba(71,85,105,0.32)'
            : 'rgba(125,211,252,0.22)',
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 9, 1.4],
        'line-dasharray': [3, 2],
      },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary', 'secondary']]],
      paint: {
        'line-color': isSat
          ? 'rgba(226,232,240,0.22)'
          : isStreet
            ? 'rgba(255,255,255,0.85)'
            : 'rgba(148,197,255,0.14)',
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 16, 2.8],
      },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 7,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      paint: {
        'line-color': isSat
          ? 'rgba(251,191,36,0.34)'
          : isStreet
            ? '#f8fafc'
            : 'rgba(96,165,250,0.25)',
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.6, 14, 2.6, 17, 4.6],
      },
    },
    {
      id: 'osm-rail-base',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 5,
      filter: ['==', ['get', 'class'], 'rail'],
      paint: {
        'line-color': isSat
          ? 'rgba(226,232,240,0.28)'
          : isStreet
            ? '#475569'
            : 'rgba(148,197,255,0.26)',
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.65, 13, 2.1, 17, 1.3],
      },
    },
    {
      id: 'loko-tracks',
      type: 'line',
      source: 'loko-rail',
      'source-layer': 'tracks',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': isSat ? '#fb923c' : isStreet ? '#0f172a' : '#38bdf8',
        'line-opacity': isSat
          ? ['interpolate', ['linear'], ['zoom'], 7, 0.68, 14, 0.4, 17, 0.2]
          : isStreet
            ? 0.6
            : 0.42,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.85, 14, 1.8, 17, 1.5],
      },
    },
  );

  if (showBuildings3D) {
    layers.push({
      id: 'buildings-3d',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 13.5,
      filter: [
        'all',
        ['!', ['has', 'hide_3d']],
        ['>=', ['coalesce', ['get', 'render_height'], 0], 5],
      ],
      paint: {
        'fill-extrusion-color': isSat
          ? '#94a3b8'
          : isStreet
            ? '#cbd5e1'
            : [
                'interpolate',
                ['linear'],
                ['coalesce', ['get', 'render_height'], 8],
                0,
                '#102854',
                25,
                '#1d4485',
                60,
                '#2d63b8',
              ],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': isSat ? 0.36 : isStreet ? 0.72 : 0.78,
      },
    });
  }

  layers.push({
    id: 'place-labels',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'place',
    filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village']]],
    layout: {
      'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
      'text-font': ['Noto Sans Regular'],
      'text-size': [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        ['match', ['get', 'class'], 'city', 11, 0],
        7,
        ['match', ['get', 'class'], 'city', 13, 'town', 10, 0],
        12,
        ['match', ['get', 'class'], 'city', 15, 'town', 12, 10],
      ],
      'text-max-width': 8,
    },
    paint: {
      'text-color': isStreet ? '#0f172a' : '#f1f5f9',
      'text-halo-color': isStreet ? 'rgba(255,255,255,0.9)' : 'rgba(5,12,30,0.88)',
      'text-halo-width': 1.4,
    },
  });

  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources,
    layers,
    ...(includeTerrain && isSat ? { terrain: { source: 'terrain-dem', exaggeration: 1.0 } } : {}),
  };
}

function createTrainIconCanvas(hexColor: string, isSelected: boolean): ImageData {
  const size = isSelected ? 64 : 44;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  if (isSelected) {
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 30);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.85)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.fill();
  }

  const w = isSelected ? 18 : 13;
  const h = isSelected ? 34 : 25;
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.save();
  ctx.shadowColor = isSelected ? '#38bdf8' : 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = isSelected ? 12 : 4;
  ctx.fillStyle = hexColor;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = isSelected ? 2.4 : 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#071124';
  ctx.beginPath();
  ctx.roundRect(x + 2.5, y + 4.5, w - 5, h * 0.24, 2);
  ctx.fill();

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(cx - w * 0.24, y + 2.6, isSelected ? 1.8 : 1.2, 0, Math.PI * 2);
  ctx.arc(cx + w * 0.24, y + 2.6, isSelected ? 1.8 : 1.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(x + 3, y + h * 0.4, w - 6, h * 0.42);

  return ctx.getImageData(0, 0, size, size);
}

function addTrainIcons(map: maplibregl.Map) {
  (Object.keys(TRAIN_CATEGORY_META) as TrainClassGroup[]).forEach((cat) => {
    const id = `train-icon-${cat}`;
    if (!map.hasImage(id)) {
      map.addImage(id, createTrainIconCanvas(TRAIN_CATEGORY_META[cat].color, false), {
        pixelRatio: 2,
      });
    }
  });
  if (!map.hasImage('train-icon-selected')) {
    map.addImage('train-icon-selected', createTrainIconCanvas('#38bdf8', true), {
      pixelRatio: 2,
    });
  }
}

export function RealMapEngine({
  trains,
  trainsFetchedAt,
  activeCategories,
  onlyLiveGps,
  selectedTrainNo,
  selectedTrainLive,
  selectedRoute,
  cameraMode,
  mapStyle,
  showRadarOverlay,
  showBuildings3D,
  hasSelectedTrain,
  fxConfig,
  resetSignal,
  onPickTrain,
}: RealMapEngineProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const trainLayerRef = useRef<RealTrainLayerController | null>(null);
  const [styleLoadedCount, setStyleLoadedCount] = useState(0);
  const styleReadyRef = useRef(false);

  // Refs keeping latest values inside MapLibre callbacks & rAF loop
  const onPickTrainRef = useRef(onPickTrain);
  onPickTrainRef.current = onPickTrain;
  const mapStyleRef = useRef(mapStyle);
  mapStyleRef.current = mapStyle;
  const showBuildings3DRef = useRef(showBuildings3D);
  showBuildings3DRef.current = showBuildings3D;
  const pendingStyleSwapRef = useRef(false);
  const trainsRef = useRef<LiveMapTrain[]>(trains);
  trainsRef.current = trains;
  const trainsFetchedAtRef = useRef(trainsFetchedAt);
  trainsFetchedAtRef.current = trainsFetchedAt;
  const activeCategoriesRef = useRef(activeCategories);
  activeCategoriesRef.current = activeCategories;
  const onlyLiveGpsRef = useRef(onlyLiveGps);
  onlyLiveGpsRef.current = onlyLiveGps;
  const selectedTrainNoRef = useRef(selectedTrainNo);
  selectedTrainNoRef.current = selectedTrainNo;
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
  const showRadarRef = useRef(showRadarOverlay);
  showRadarRef.current = showRadarOverlay;

  const trainsMapRef = useRef<Map<string, LiveMapTrain>>(new Map());
  useEffect(() => {
    const m = new Map<string, LiveMapTrain>();
    trains.forEach((t) => m.set(t.trainNo, t));
    trainsMapRef.current = m;
  }, [trains]);

  // Multi-touch gesture tracking (ONLY real user input — e.originalEvent check prevents programmatic transitions blocking follow!)
  const activeGesturesRef = useRef<Set<string>>(new Set());
  const followPausedRef = useRef(false);
  const farFlyActiveRef = useRef(false);
  const cameraAnimRef = useRef<{
    active: boolean;
    startMs: number;
    durationMs: number;
    startZoom: number;
    startPitch: number;
    startBearing: number;
    targetZoom: number;
    targetPitch: number;
    targetBearingOffset: number;
    lookOffsetM: number;
  }>({
    active: false,
    startMs: 0,
    durationMs: 650,
    startZoom: 17.5,
    startPitch: 62,
    startBearing: 0,
    targetZoom: 17.5,
    targetPitch: 62,
    targetBearingOffset: 20,
    lookOffsetM: -10,
  });
  const orbitAngleRef = useRef(0);
  const lastJumpRef = useRef<{ lng: number; lat: number; zoom: number; pitch: number; bearing: number }>({
    lng: 0,
    lat: 0,
    zoom: 0,
    pitch: 0,
    bearing: 0,
  });
  const splineRef = useRef<TrackSpline | null>(null);
  const splineTrainNoRef = useRef<string | null>(null);
  const splineIsRouteRef = useRef(false);
  const tangentAnchorRef = useRef<{ lng: number; lat: number; bearing: number } | null>(null);
  const alongMetersRef = useRef(0);
  const directionSignRef = useRef<1 | -1>(1);
  const liveSpeedRef = useRef(0);
  const liveBearingRef = useRef<number | null>(null);
  const liveTrainNoRef = useRef<string | null>(null);
  const liveMovingRef = useRef(false);
  const lastFsdAlongRef = useRef(-9999);
  const lastTickMsRef = useRef(Date.now());
  const lastSent3DRef = useRef<{ along: number; visible: boolean; radar: boolean }>({
    along: -9999,
    visible: false,
    radar: true,
  });
  const lastFlyKeyRef = useRef('');
  const posesPoolRef = useRef<TrackPose[]>(
    Array.from({ length: 13 }, () => ({ lng: 0, lat: 0, bearing: 0 })),
  );

  const buildLiveTrainsGeoJson = () => {
    const elapsedSec = Math.max(0, Math.min(180, (Date.now() - trainsFetchedAtRef.current) / 1000));
    const cats = activeCategoriesRef.current;
    const onlyGps = onlyLiveGpsRef.current;
    const selNo = selectedTrainNoRef.current;

    const features = [];
    for (const t of trainsRef.current) {
      if (!cats.has(t.category) || (onlyGps && !t.isLive)) continue;
      let lng = t.lng;
      let lat = t.lat;
      if (t.speed > 2 && elapsedSec > 0.2) {
        [lng, lat] = offsetLngLat(t.lng, t.lat, t.bearing, ((t.speed * 1000) / 3600) * elapsedSec);
      }
      features.push({
        type: 'Feature' as const,
        properties: {
          trainNo: t.trainNo,
          category: t.category,
          bearing: t.bearing,
          speed: t.speed,
          selected: selNo === t.trainNo ? 1 : 0,
          label: selNo === t.trainNo ? `${t.trainNo} · ${t.speed} km/h` : t.trainNo,
        },
        geometry: { type: 'Point' as const, coordinates: [lng, lat] },
      });
    }
    return { type: 'FeatureCollection' as const, features };
  };

  // Sync TrackSpline (strictly verifies route matches selectedTrainLive.trainNo!)
  useEffect(() => {
    if (!selectedTrainLive) {
      splineRef.current = null;
      splineTrainNoRef.current = null;
      splineIsRouteRef.current = false;
      tangentAnchorRef.current = null;
      liveTrainNoRef.current = null;
      liveSpeedRef.current = 0;
      liveMovingRef.current = false;
      trainLayerRef.current?.clearTrain();
      lastSent3DRef.current.visible = false;
      const fsdSrc = mapRef.current?.getSource('fsd-trajectory') as maplibregl.GeoJSONSource | undefined;
      fsdSrc?.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const { trainNo, lat, lng, bearing, speedKmh, isMovingLive, category, coachCount } =
      selectedTrainLive;
    const isNewTrain = liveTrainNoRef.current !== trainNo;
    liveTrainNoRef.current = trainNo;
    liveSpeedRef.current = speedKmh;
    liveBearingRef.current = bearing;
    liveMovingRef.current = isMovingLive;

    const matchingRoute =
      selectedRoute &&
      selectedRoute.trainNumber === trainNo &&
      selectedRoute.coordinates.length >= 2
        ? selectedRoute
        : null;

    if (matchingRoute) {
      const needBuild =
        !splineIsRouteRef.current || splineTrainNoRef.current !== trainNo || !splineRef.current;
      if (needBuild) {
        const sp = new TrackSpline(matchingRoute.coordinates);
        splineRef.current = sp;
        splineTrainNoRef.current = trainNo;
        splineIsRouteRef.current = true;
        tangentAnchorRef.current = null;
        const proj = sp.projectDistance(lng, lat);
        alongMetersRef.current = proj;
        directionSignRef.current = sp.detectDirection(proj, bearing);
        lastFsdAlongRef.current = -9999;
        lastSent3DRef.current.along = -9999;
      } else if (splineRef.current) {
        const sp = splineRef.current;
        const proj = sp.projectDistance(lng, lat);
        if (Math.abs(proj - alongMetersRef.current) > 400) {
          alongMetersRef.current = proj;
          directionSignRef.current = sp.detectDirection(proj, bearing);
          lastFsdAlongRef.current = -9999;
          lastSent3DRef.current.along = -9999;
        }
      }
    } else {
      const prev = tangentAnchorRef.current;
      const bVal = bearing ?? 0;
      const bearingChanged = prev ? Math.abs(prev.bearing - bVal) > 5 : true;
      const movedFar = prev ? haversineMeters(prev.lng, prev.lat, lng, lat) > 100 : true;
      if (isNewTrain || !splineRef.current || splineIsRouteRef.current || bearingChanged || movedFar) {
        splineRef.current = new TrackSpline(buildTangentLine(lng, lat, bVal, 4000));
        splineTrainNoRef.current = trainNo;
        splineIsRouteRef.current = false;
        tangentAnchorRef.current = { lng, lat, bearing: bVal };
        alongMetersRef.current = 4000;
        directionSignRef.current = 1;
        lastFsdAlongRef.current = -9999;
        lastSent3DRef.current.along = -9999;
      }
    }

    trainLayerRef.current?.configureTrain({ trainNo, category, coachCount });
    trainLayerRef.current?.setTelemetry({ speedKmh, isMoving: isMovingLive });
    trainLayerRef.current?.setTrackState(splineRef.current, alongMetersRef.current, directionSignRef.current);
  }, [selectedRoute, selectedTrainLive]);

  const fxConfigRef = useRef(fxConfig);
  fxConfigRef.current = fxConfig;

  useEffect(() => {
    trainLayerRef.current?.setFxConfig(fxConfig);
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    // Grade ONLY the satellite basemap layer UNDERNEATH our 3D train (zero veil over bloom/headlights!)
    try {
      if (map.getLayer('satellite-base')) {
        const mood = resolveMood(fxConfig.mood);
        const preset = MOOD_PRESETS[mood];
        const useBasemapMood =
          cameraMode !== 'map' &&
          hasSelectedTrain &&
          mapStyle === 'satellite' &&
          fxConfig.colorGrading;
        map.setPaintProperty(
          'satellite-base',
          'raster-brightness-max',
          useBasemapMood ? preset.basemapBrightnessMax : 0.98,
        );
        map.setPaintProperty(
          'satellite-base',
          'raster-saturation',
          useBasemapMood ? preset.basemapSaturation : 0.0,
        );
        map.setPaintProperty(
          'satellite-base',
          'raster-contrast',
          useBasemapMood ? preset.basemapContrast : 0.1,
        );
      }
    } catch {
      // ignore if style is mid-swap
    }
  }, [fxConfig, cameraMode, hasSelectedTrain, mapStyle, styleLoadedCount]);

  useEffect(() => {
    trainLayerRef.current?.setRadarVisible(showRadarOverlay);
    lastFsdAlongRef.current = -9999;
    lastSent3DRef.current.radar = showRadarOverlay;
  }, [showRadarOverlay]);

  const routeLineGeoJson = useMemo(() => {
    if (
      !selectedRoute ||
      selectedRoute.trainNumber !== selectedTrainNo ||
      selectedRoute.coordinates.length < 2
    ) {
      return { type: 'FeatureCollection' as const, features: [] };
    }
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'LineString' as const, coordinates: selectedRoute.coordinates },
        },
      ],
    };
  }, [selectedRoute, selectedTrainNo]);

  const routeStopsGeoJson = useMemo(() => {
    if (!selectedRoute || selectedRoute.trainNumber !== selectedTrainNo) {
      return { type: 'FeatureCollection' as const, features: [] };
    }
    return {
      type: 'FeatureCollection' as const,
      features: selectedRoute.stops
        .filter((s) => s.is_stop)
        .map((s) => ({
          type: 'Feature' as const,
          properties: { code: s.code, name: s.name, platform: s.platform ?? '' },
          geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
        })),
    };
  }, [selectedRoute, selectedTrainNo]);

  // Initialize MapLibre GL ONCE
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = new maplibregl.Map({
      container: el,
      style: buildMapStyle(mapStyleRef.current, showBuildings3D, false),
      center: [78.9629, 22.5937],
      zoom: 4.75,
      pitch: 16,
      bearing: 0,
      minZoom: 3.5,
      maxZoom: 19,
      maxPitch: 78,
      canvasContextAttributes: { antialias: true },
      attributionControl: false,
    });

    // Place navigation control top-right so bottom HUD never covers it on mobile!
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

    const ctrl = createRealTrainCustomLayer('seemytrain-3d-rake');
    trainLayerRef.current = ctrl;

    const attachDynamicLayers = () => {
      if (pendingStyleSwapRef.current) {
        pendingStyleSwapRef.current = false;
        styleReadyRef.current = false;
        try {
          if (map.getTerrain()) map.setTerrain(null);
          if (map.getLayer('seemytrain-3d-rake')) map.removeLayer('seemytrain-3d-rake');
        } catch {
          // ignore
        }
        map.setStyle(buildMapStyle(mapStyleRef.current, showBuildings3DRef.current, false), {
          diff: false,
        });
        return;
      }

      styleReadyRef.current = true;
      lastFsdAlongRef.current = -9999;
      lastSent3DRef.current.along = -9999;
      addTrainIcons(map);

      try {
        if (mapStyleRef.current === 'satellite' && map.getSource('terrain-dem')) {
          map.setTerrain({ source: 'terrain-dem', exaggeration: 1.0 });
        } else if (map.getTerrain()) {
          map.setTerrain(null);
        }
      } catch {
        // ignore if style projection isn't ready
      }

      try {
        const isRadar = mapStyleRef.current === 'radar';
        const m = resolveMood(fxConfigRef.current.mood);
        const isNight = !isRadar && m === 'night' && cameraModeRef.current !== 'map';
        map.setSky({
          'sky-color': isRadar ? '#040b1f' : isNight ? '#050c1f' : '#2b6cb0',
          'sky-horizon-blend': 0.55,
          'horizon-color': isRadar ? '#0f2858' : isNight ? '#132852' : '#b7d5f6',
          'horizon-fog-blend': 0.45,
          'fog-color': isRadar ? '#081838' : isNight ? '#09152e' : '#c8ddf5',
          'fog-ground-blend': 0.25,
        });
        if (map.getLayer('satellite-base') && cameraModeRef.current !== 'map' && fxConfigRef.current.colorGrading) {
          const p = MOOD_PRESETS[m];
          map.setPaintProperty('satellite-base', 'raster-brightness-max', p.basemapBrightnessMax);
          map.setPaintProperty('satellite-base', 'raster-saturation', p.basemapSaturation);
          map.setPaintProperty('satellite-base', 'raster-contrast', p.basemapContrast);
        }
      } catch {
        // ignore if unsupported
      }

      if (!map.getSource('selected-route')) {
        map.addSource('selected-route', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'selected-route-glow',
          type: 'line',
          source: 'selected-route',
          paint: {
            'line-color': '#38bdf8',
            'line-width': 8,
            'line-opacity': 0.26,
            'line-blur': 3,
          },
        });
        map.addLayer({
          id: 'selected-route-core',
          type: 'line',
          source: 'selected-route',
          paint: { 'line-color': '#7dd3fc', 'line-width': 2.8 },
        });
      }

      if (!map.getSource('fsd-trajectory')) {
        map.addSource('fsd-trajectory', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'fsd-trajectory-glow',
          type: 'line',
          source: 'fsd-trajectory',
          paint: {
            'line-color': '#38bdf8',
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 5, 17, 15],
            'line-opacity': 0.34,
            'line-blur': 3,
          },
        });
        map.addLayer({
          id: 'fsd-trajectory-core',
          type: 'line',
          source: 'fsd-trajectory',
          paint: {
            'line-color': '#7dd3fc',
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.2, 17, 5.2],
            'line-opacity': 0.92,
          },
        });
      }

      if (!map.getSource('selected-stops')) {
        map.addSource('selected-stops', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'selected-stops-dots',
          type: 'circle',
          source: 'selected-stops',
          maxzoom: ZOOM_3D_HANDOFF,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 13, 5.5],
            'circle-color': '#f8fafc',
            'circle-stroke-color': '#0284c7',
            'circle-stroke-width': 2,
          },
        });
        map.addLayer({
          id: 'selected-stops-labels',
          type: 'symbol',
          source: 'selected-stops',
          minzoom: 6,
          maxzoom: ZOOM_3D_HANDOFF,
          layout: {
            'text-field': ['get', 'code'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 10,
            'text-offset': [0, 1.3],
          },
          paint: {
            'text-color': '#f8fafc',
            'text-halo-color': 'rgba(2, 6, 23, 0.9)',
            'text-halo-width': 1.4,
          },
        });
      }

      if (!map.getSource('live-trains')) {
        map.addSource('live-trains', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'live-trains-symbols',
          type: 'symbol',
          source: 'live-trains',
          maxzoom: ZOOM_3D_HANDOFF,
          layout: {
            'icon-image': [
              'case',
              ['==', ['get', 'selected'], 1],
              'train-icon-selected',
              ['concat', 'train-icon-', ['get', 'category']],
            ],
            'icon-rotate': ['get', 'bearing'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              4,
              ['case', ['==', ['get', 'selected'], 1], 1.0, 0.48],
              7,
              ['case', ['==', ['get', 'selected'], 1], 1.2, 0.72],
              11,
              ['case', ['==', ['get', 'selected'], 1], 1.35, 1.0],
              14,
              1.12,
            ],
            'symbol-sort-key': ['case', ['==', ['get', 'selected'], 1], 1000, 1],
          },
        });
        map.addLayer({
          id: 'live-trains-selected-label',
          type: 'symbol',
          source: 'live-trains',
          filter: ['==', ['get', 'selected'], 1],
          maxzoom: ZOOM_3D_HANDOFF,
          layout: {
            'text-field': ['get', 'label'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 11,
            'text-offset': [0, -2.1],
          },
          paint: {
            'text-color': '#e0f2fe',
            'text-halo-color': 'rgba(3, 105, 161, 0.95)',
            'text-halo-width': 2,
          },
        });
      }

      if (!map.getLayer('seemytrain-3d-rake')) {
        map.addLayer(ctrl.layer);
      }

      setStyleLoadedCount((c) => c + 1);
    };

    map.on('style.load', attachDynamicLayers);

    // Wide 18px mobile-friendly tap hit-box picking nearest train icon
    map.on('click', (e) => {
      if (!styleReadyRef.current || !map.getLayer('live-trains-symbols')) return;
      const r = 18;
      const features = map.queryRenderedFeatures(
        [
          [e.point.x - r, e.point.y - r],
          [e.point.x + r, e.point.y + r],
        ],
        { layers: ['live-trains-symbols'] },
      );
      if (!features.length) return;
      let bestNo = '';
      let bestDist = Infinity;
      for (const f of features) {
        if (f.geometry.type !== 'Point') continue;
        const px = map.project(f.geometry.coordinates as [number, number]);
        const d = Math.hypot(px.x - e.point.x, px.y - e.point.y);
        if (d < bestDist && f.properties?.trainNo) {
          bestDist = d;
          bestNo = String(f.properties.trainNo);
        }
      }
      const picked = trainsMapRef.current.get(bestNo);
      if (picked) onPickTrainRef.current(picked);
    });

    let lastHoverCheck = 0;
    map.on('mousemove', (e) => {
      if (map.isMoving() || !styleReadyRef.current || !map.getLayer('live-trains-symbols')) return;
      const now = performance.now();
      if (now - lastHoverCheck < 80) return;
      lastHoverCheck = now;
      const hit = map.queryRenderedFeatures(
        [
          [e.point.x - 10, e.point.y - 10],
          [e.point.x + 10, e.point.y + 10],
        ],
        { layers: ['live-trains-symbols'] },
      );
      map.getCanvas().style.cursor = hit.length > 0 ? 'pointer' : '';
    });

    const g = activeGesturesRef.current;
    map.on('dragstart', (e) => {
      if (e.originalEvent) {
        g.add('drag');
        farFlyActiveRef.current = false;
        if (cameraModeRef.current !== 'map') followPausedRef.current = true;
      }
    });
    map.on('dragend', () => g.delete('drag'));
    map.on('rotatestart', (e) => {
      if (e.originalEvent) g.add('rotate');
    });
    map.on('rotateend', () => g.delete('rotate'));
    map.on('pitchstart', (e) => {
      if (e.originalEvent) g.add('pitch');
    });
    map.on('pitchend', () => g.delete('pitch'));
    map.on('zoomstart', (e) => {
      if (e.originalEvent) g.add('zoom');
    });
    map.on('zoomend', () => g.delete('zoom'));
    map.on('webglcontextlost', () => {
      styleReadyRef.current = false;
    });
    map.on('moveend', () => {
      if (farFlyActiveRef.current) {
        farFlyActiveRef.current = false;
      }
    });

    mapRef.current = map;
    return () => {
      // Explicit removeLayer avoids MapLibre v5 Style._remove() skipping customLayer.onRemove()!
      try {
        if (map.getTerrain()) map.setTerrain(null);
        if (map.getLayer('seemytrain-3d-rake')) map.removeLayer('seemytrain-3d-rake');
      } catch {
        // ignore
      }
      map.remove();
      mapRef.current = null;
      trainLayerRef.current = null;
      styleReadyRef.current = false;
      pendingStyleSwapRef.current = false;
      splineRef.current = null;
      splineTrainNoRef.current = null;
      splineIsRouteRef.current = false;
      tangentAnchorRef.current = null;
      liveTrainNoRef.current = null;
      lastFlyKeyRef.current = '';
      lastFsdAlongRef.current = -9999;
      activeGesturesRef.current.clear();
      followPausedRef.current = false;
      farFlyActiveRef.current = false;
      cameraAnimRef.current.active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Safe style switching: queues swap if previous style is still loading so setTerrain(null)
  // always succeeds before setStyle() replaces the Style instance (avoids MapLibre v5 shaderPreludeCode crash!)
  const isFirstStyleRef = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isFirstStyleRef.current) {
      isFirstStyleRef.current = false;
      return;
    }
    if (!styleReadyRef.current) {
      pendingStyleSwapRef.current = true;
      return;
    }
    pendingStyleSwapRef.current = false;
    styleReadyRef.current = false;
    try {
      if (map.getTerrain()) map.setTerrain(null);
      if (map.getLayer('seemytrain-3d-rake')) map.removeLayer('seemytrain-3d-rake');
    } catch {
      // ignore
    }
    map.setStyle(buildMapStyle(mapStyle, showBuildings3D, false), { diff: false });
  }, [mapStyle, showBuildings3D]);

  // Populate live trains once per style/data/filter update
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedCount === 0 || !styleReadyRef.current) return;
    const s = map.getSource('live-trains') as maplibregl.GeoJSONSource | undefined;
    s?.setData(buildLiveTrainsGeoJson());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trains, trainsFetchedAt, activeCategories, onlyLiveGps, selectedTrainNo, styleLoadedCount]);

  // Smooth real-speed movement for ALL ~2,900 live trains on India Radar Map
  useEffect(() => {
    const id = window.setInterval(() => {
      const map = mapRef.current;
      if (!map || !styleReadyRef.current || document.hidden) return;
      if (map.getZoom() >= ZOOM_3D_HANDOFF || trainsRef.current.length === 0) return;
      const s = map.getSource('live-trains') as maplibregl.GeoJSONSource | undefined;
      s?.setData(buildLiveTrainsGeoJson());
    }, 1200);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update route & stop markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedCount === 0 || !styleReadyRef.current) return;
    const s = map.getSource('selected-route') as maplibregl.GeoJSONSource | undefined;
    s?.setData(routeLineGeoJson);
    const st = map.getSource('selected-stops') as maplibregl.GeoJSONSource | undefined;
    st?.setData(routeStopsGeoJson);
  }, [routeLineGeoJson, routeStopsGeoJson, styleLoadedCount]);

  // Fly to selected train cleanly (waits for styleReadyRef + re-orients once real route arrives!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current || !selectedTrainLive) return;

    const hasRealRoute =
      Boolean(selectedRoute) && selectedRoute?.trainNumber === selectedTrainLive.trainNo;
    const flyKey = `${selectedTrainLive.trainNo}:${cameraMode}:${hasRealRoute ? 'r' : 't'}`;
    if (lastFlyKeyRef.current === flyKey) return;
    lastFlyKeyRef.current = flyKey;

    if (cameraMode === 'map') {
      map.flyTo({
        center: [selectedTrainLive.lng, selectedTrainLive.lat],
        zoom: Math.max(map.getZoom(), 7.8),
        pitch: 16,
        bearing: 0,
        padding: { top: 72, bottom: 220, left: 0, right: 0 },
        speed: 1.6,
        essential: true,
      });
      return;
    }

    const sp = splineRef.current;
    const pose = sp
      ? sp.sampleAt(
          alongMetersRef.current,
          selectedTrainLive.bearing ?? 0,
          directionSignRef.current,
        )
      : {
          lng: selectedTrainLive.lng,
          lat: selectedTrainLive.lat,
          bearing: selectedTrainLive.bearing ?? 0,
        };

    const preset: Record<
      Exclude<CameraMode, 'map'>,
      { zoom: number; pitch: number; bearingOffset: number; lookOffsetM: number }
    > = {
      chase: { zoom: 17.5, pitch: 63, bearingOffset: 20, lookOffsetM: -10 },
      front: { zoom: 18.0, pitch: 72, bearingOffset: 0, lookOffsetM: 22 },
      side: { zoom: 17.5, pitch: 64, bearingOffset: 84, lookOffsetM: -20 },
      orbit: { zoom: 17.2, pitch: 60, bearingOffset: 28, lookOffsetM: -16 },
      aerial: { zoom: 16.0, pitch: 44, bearingOffset: 16, lookOffsetM: -12 },
      closeup: { zoom: 18.2, pitch: 62, bearingOffset: 38, lookOffsetM: -4 },
    };

    const cfg = preset[cameraMode];
    followPausedRef.current = false;

    const targetBearing = (pose.bearing + cfg.bearingOffset + 360) % 360;
    if (cameraMode === 'orbit') orbitAngleRef.current = targetBearing;

    const curCenter = map.getCenter();
    const distToTrain = haversineMeters(curCenter.lng, curCenter.lat, pose.lng, pose.lat);
    const curZoom = map.getZoom();

    // If far away or zoomed way out, flyTo into the corridor first; otherwise smoothly lerp angle/zoom while LOCKED onto the live moving train every frame!
    if (distToTrain > 2500 || curZoom < 13.0) {
      cameraAnimRef.current = {
        active: false,
        startMs: Date.now(),
        durationMs: 650,
        startZoom: cfg.zoom,
        startPitch: cfg.pitch,
        startBearing: targetBearing,
        targetZoom: cfg.zoom,
        targetPitch: cfg.pitch,
        targetBearingOffset: cfg.bearingOffset,
        lookOffsetM: cfg.lookOffsetM,
      };
      farFlyActiveRef.current = true;
      const lookPose = sp
        ? sp.sampleAt(
            alongMetersRef.current + directionSignRef.current * cfg.lookOffsetM,
            pose.bearing,
            directionSignRef.current,
          )
        : pose;
      map.flyTo({
        center: [lookPose.lng, lookPose.lat],
        zoom: cfg.zoom,
        pitch: cfg.pitch,
        bearing: targetBearing,
        padding: { top: 108, bottom: 238, left: 0, right: 0 },
        speed: 1.65,
        curve: 1.25,
        essential: true,
      });
    } else {
      farFlyActiveRef.current = false;
      map.stop();
      cameraAnimRef.current = {
        active: true,
        startMs: Date.now(),
        durationMs: 650,
        startZoom: curZoom,
        startPitch: map.getPitch(),
        startBearing: map.getBearing(),
        targetZoom: cfg.zoom,
        targetPitch: cfg.pitch,
        targetBearingOffset: cfg.bearingOffset,
        lookOffsetM: cfg.lookOffsetM,
      };
    }
  }, [
    cameraMode,
    selectedTrainLive?.trainNo,
    selectedRoute?.trainNumber,
    styleLoadedCount,
  ]);

  // Explicit India overview reset (works reliably even during setStyle transition!)
  useEffect(() => {
    if (resetSignal === 0) return;
    lastFlyKeyRef.current = '';
    followPausedRef.current = false;
    farFlyActiveRef.current = false;
    cameraAnimRef.current.active = false;
    const map = mapRef.current;
    if (!map) return;
    map.stop();
    map.easeTo({
      center: [78.9629, 22.5937],
      zoom: 4.75,
      pitch: 16,
      bearing: 0,
      padding: { top: 0, bottom: 0, left: 0, right: 0 },
      duration: 850,
    });
  }, [resetSignal]);

  // Clear lastFlyKey when deselected
  useEffect(() => {
    if (!selectedTrainNo) {
      lastFlyKeyRef.current = '';
      followPausedRef.current = false;
      farFlyActiveRef.current = false;
      cameraAnimRef.current.active = false;
    }
  }, [selectedTrainNo]);

  // Real-time 3D curved-track animation loop (wall-clock safe, zero idle repaint storm, zero GC!)
  useEffect(() => {
    let rafId = 0;
    lastTickMsRef.current = Date.now();

    const onVisibility = () => {
      if (!document.hidden) {
        // Resync wall clock gently after tab resumes
        lastTickMsRef.current = Date.now();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      const nowWall = Date.now();
      // Clamp dt to 0.5s so slow devices never teleport the train out of camera frame!
      const dt = Math.max(0, Math.min(0.5, (nowWall - lastTickMsRef.current) / 1000));
      lastTickMsRef.current = nowWall;

      const map = mapRef.current;
      const ctrl = trainLayerRef.current;
      const sp = splineRef.current;
      if (
        document.hidden ||
        !map ||
        !ctrl ||
        !sp ||
        !liveTrainNoRef.current ||
        !styleReadyRef.current
      ) {
        return;
      }

      const mode = cameraModeRef.current;
      const zoom = map.getZoom();
      const show3D = zoom >= ZOOM_3D_HANDOFF;

      // Advance smoothly at real speed only if train is genuinely live & moving
      const mps = liveMovingRef.current ? (liveSpeedRef.current * 1000) / 3600 : 0;
      if (mps > 0.2) {
        alongMetersRef.current += directionSignRef.current * mps * dt;
      }

      if (!show3D) {
        if (lastSent3DRef.current.visible) {
          lastSent3DRef.current.visible = false;
          ctrl.setPoses([], false);
          const fsdSrc = map.getSource('fsd-trajectory') as maplibregl.GeoJSONSource | undefined;
          fsdSrc?.setData({ type: 'FeatureCollection', features: [] });
        }
        return;
      }

      // Only push new poses & trigger repaint when moved or radar toggled (stops 60Hz stationary sampleAt churn!)
      const changed =
        !lastSent3DRef.current.visible ||
        Math.abs(alongMetersRef.current - lastSent3DRef.current.along) > 0.08 ||
        lastSent3DRef.current.radar !== showRadarRef.current;

      const dir = directionSignRef.current;
      const fallbackBearing = liveBearingRef.current ?? 0;
      const poses = posesPoolRef.current;

      if (changed) {
        const locoPose = sp.sampleAt(alongMetersRef.current, fallbackBearing, dir);
        poses[0].lng = locoPose.lng;
        poses[0].lat = locoPose.lat;
        poses[0].bearing = locoPose.bearing;

        let backDist = LOCO_LENGTH_M / 2 + COUPLER_GAP_M + COACH_LENGTH_M / 2;
        for (let i = 1; i < poses.length; i++) {
          const p = sp.sampleAt(alongMetersRef.current - dir * backDist, locoPose.bearing, dir);
          poses[i].lng = p.lng;
          poses[i].lat = p.lat;
          poses[i].bearing = p.bearing;
          backDist += COACH_LENGTH_M + COUPLER_GAP_M;
        }

        lastSent3DRef.current.along = alongMetersRef.current;
        lastSent3DRef.current.visible = true;
        lastSent3DRef.current.radar = showRadarRef.current;
        ctrl.setTrackState(sp, alongMetersRef.current, dir);
        ctrl.setTelemetry({ speedKmh: liveSpeedRef.current, isMoving: liveMovingRef.current });
        ctrl.setPoses(poses, true);

        // Update FSD trajectory only when train moved >= 18m (avoids WebWorker storms!)
        if (Math.abs(alongMetersRef.current - lastFsdAlongRef.current) >= 18) {
          lastFsdAlongRef.current = alongMetersRef.current;
          const src = map.getSource('fsd-trajectory') as maplibregl.GeoJSONSource | undefined;
          if (src) {
            if (showRadarRef.current) {
              const ahead = sp.sliceGeoJSON(
                alongMetersRef.current,
                alongMetersRef.current + dir * 650,
                28,
              );
              src.setData({
                type: 'FeatureCollection',
                features:
                  ahead.length >= 2
                    ? [
                        {
                          type: 'Feature',
                          properties: {},
                          geometry: { type: 'LineString', coordinates: ahead },
                        },
                      ]
                    : [],
              });
            } else {
              src.setData({ type: 'FeatureCollection', features: [] });
            }
          }
        }
      }

      // Zero-lag live-target 3D camera lock (stays centered even at 160 km/h on slow phones!)
      if (
        mode !== 'map' &&
        !farFlyActiveRef.current &&
        !followPausedRef.current &&
        activeGesturesRef.current.size === 0
      ) {
        const anim = cameraAnimRef.current;
        const lookPose = sp.sampleAt(
          alongMetersRef.current + dir * anim.lookOffsetM,
          fallbackBearing,
          dir,
        );

        let nextZoom = map.getZoom();
        let nextPitch = map.getPitch();
        let nextBearing = map.getBearing();
        let isAnimating = false;

        if (anim.active) {
          const rawT = Math.min(1, (nowWall - anim.startMs) / Math.max(1, anim.durationMs));
          const eased = 1 - Math.pow(1 - rawT, 3);
          nextZoom = anim.startZoom + (anim.targetZoom - anim.startZoom) * eased;
          nextPitch = anim.startPitch + (anim.targetPitch - anim.startPitch) * eased;
          const rawTargetB = (poses[0].bearing + anim.targetBearingOffset + 360) % 360;
          const deltaB = ((rawTargetB - anim.startBearing + 540) % 360) - 180;
          nextBearing = (anim.startBearing + deltaB * eased + 360) % 360;
          isAnimating = true;
          if (rawT >= 1) {
            anim.active = false;
            if (mode === 'orbit') orbitAngleRef.current = rawTargetB;
          }
        } else if (mode === 'orbit') {
          orbitAngleRef.current = (orbitAngleRef.current + dt * 11) % 360;
          nextBearing = orbitAngleRef.current;
          isAnimating = true;
        } else if (mode === 'front' && mps > 0.5) {
          // Gently track curves in Cab view
          const curB = map.getBearing();
          const deltaB = ((poses[0].bearing - curB + 540) % 360) - 180;
          nextBearing = (curB + deltaB * Math.min(1, dt * 3.5) + 360) % 360;
        }

        const prev = lastJumpRef.current;
        const movedPx = haversineMeters(prev.lng, prev.lat, lookPose.lng, lookPose.lat) > 0.08;
        const angChanged = Math.abs(((nextBearing - prev.bearing + 540) % 360) - 180) > 0.08;
        const zoomChanged = Math.abs(nextZoom - prev.zoom) > 0.002;
        const pitchChanged = Math.abs(nextPitch - prev.pitch) > 0.08;

        if (isAnimating || movedPx || angChanged || zoomChanged || pitchChanged) {
          lastJumpRef.current = {
            lng: lookPose.lng,
            lat: lookPose.lat,
            zoom: nextZoom,
            pitch: nextPitch,
            bearing: nextBearing,
          };
          map.jumpTo({
            center: [lookPose.lng, lookPose.lat],
            zoom: nextZoom,
            pitch: nextPitch,
            bearing: nextBearing,
            padding: { top: 108, bottom: 238, left: 0, right: 0 },
          });
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div className={`relative w-full h-full ${hasSelectedTrain ? 'smt-has-card' : ''}`}>
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
