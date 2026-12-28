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
import {
  COACH_LENGTH_M,
  COUPLER_GAP_M,
  createRealTrainCustomLayer,
  LOCO_LENGTH_M,
  type RealTrainLayerController,
} from '../engine/trainLayer';
import { buildTangentLine, TrackSpline, type TrackPose } from '../utils/geoTrack';

interface RealMapEngineProps {
  trains: LiveMapTrain[];
  activeCategories: Set<TrainClassGroup>;
  onlyLiveGps: boolean;
  selectedTrainNo: string | null;
  selectedTrainLive: {
    trainNo: string;
    lat: number;
    lng: number;
    bearing: number;
    speedKmh: number;
    category: TrainClassGroup;
    coachCodes: string[];
  } | null;
  selectedRoute: TrainRouteData | null;
  cameraMode: CameraMode;
  mapStyle: MapStyleMode;
  showRadarOverlay: boolean;
  showBuildings3D: boolean;
  onPickTrain: (train: LiveMapTrain) => void;
}

const ESRI_SATELLITE_TILES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
];
const TERRARIUM_DEM_TILES = [
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
];
const LOKO_RAIL_TILES = ['https://lokox.devh.in/api/v1/map/tiles/{z}/{x}/{y}.pbf'];

function buildMapStyle(mode: MapStyleMode, showBuildings3D: boolean): StyleSpecification {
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
      minzoom: 5,
      maxzoom: 16,
    },
    'terrain-dem': {
      type: 'raster-dem',
      tiles: TERRARIUM_DEM_TILES,
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 14,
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
        'raster-brightness-max': 0.96,
        'raster-contrast': 0.14,
        'raster-saturation': 0.08,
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
          'fill-opacity': 0.75,
        },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'fill-color': isStreet ? '#93c5fd' : '#040c1f',
        },
      },
      {
        id: 'landuse-residential',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial']]],
        paint: {
          'fill-color': isStreet ? '#e5e7eb' : '#0a1f42',
          'fill-opacity': 0.55,
        },
      },
    );
  }

  // Country & state borders
  layers.push({
    id: 'admin-borders',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'boundary',
    filter: ['<=', ['get', 'admin_level'], 4],
    paint: {
      'line-color': isSat
        ? 'rgba(255,255,255,0.28)'
        : isStreet
          ? 'rgba(71,85,105,0.35)'
          : 'rgba(125,211,252,0.22)',
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 9, 1.4],
      'line-dasharray': [3, 2],
    },
  });

  // Roads
  layers.push({
    id: 'roads-minor',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 10,
    filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary', 'secondary']]],
    paint: {
      'line-color': isSat
        ? 'rgba(226,232,240,0.24)'
        : isStreet
          ? 'rgba(255,255,255,0.85)'
          : 'rgba(148,197,255,0.14)',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 16, 3.2],
    },
  });

  layers.push({
    id: 'roads-major',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 6,
    filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
    paint: {
      'line-color': isSat
        ? 'rgba(251,191,36,0.38)'
        : isStreet
          ? '#f8fafc'
          : 'rgba(96,165,250,0.26)',
      'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 14, 2.8, 17, 5.2],
    },
  });

  // OpenMapTiles railways (subtle guide at regional zoom; fades back at street zoom so HD satellite rails shine!)
  layers.push({
    id: 'osm-rail-base',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 6,
    filter: ['==', ['get', 'class'], 'rail'],
    paint: {
      'line-color': isSat ? 'rgba(203,213,225,0.28)' : isStreet ? '#475569' : 'rgba(148,197,255,0.24)',
      'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 13, 2.2, 17, 1.4],
    },
  });

  // REAL Loko physical Indian Railways tracks vector layer!
  layers.push({
    id: 'loko-tracks',
    type: 'line',
    source: 'loko-rail',
    'source-layer': 'tracks',
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
    },
    paint: {
      'line-color': isSat ? '#fb923c' : isStreet ? '#0f172a' : '#38bdf8',
      'line-opacity': isSat
        ? ['interpolate', ['linear'], ['zoom'], 6, 0.72, 14, 0.45, 17, 0.2]
        : isStreet
          ? 0.65
          : 0.42,
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.55, 9, 1.15, 14, 2.0, 17, 1.6],
    },
  });

  // REAL 3D EXTRUDED OPENSTREETMAP BUILDINGS (cleanly filtered & subtle so station yards stay clear!)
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

  // City / town / station labels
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
  };
}

/** Generate crisp rotated GPU train sprite icon for a train category */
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
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.75)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sleek train body pointing UP (bearing = 0° North)
  const w = isSelected ? 18 : 13;
  const h = isSelected ? 34 : 25;
  const rx = 5;
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.save();
  ctx.shadowColor = isSelected ? '#38bdf8' : 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = isSelected ? 12 : 5;
  ctx.fillStyle = hexColor;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = isSelected ? 2.4 : 1.5;

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rx);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Windshield + twin headlights
  ctx.fillStyle = '#071124';
  ctx.beginPath();
  ctx.roundRect(x + 2.5, y + 4.5, w - 5, h * 0.24, 2);
  ctx.fill();

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(cx - w * 0.24, y + 2.6, isSelected ? 1.8 : 1.2, 0, Math.PI * 2);
  ctx.arc(cx + w * 0.24, y + 2.6, isSelected ? 1.8 : 1.2, 0, Math.PI * 2);
  ctx.fill();

  // Roof highlight stripe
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
  activeCategories,
  onlyLiveGps,
  selectedTrainNo,
  selectedTrainLive,
  selectedRoute,
  cameraMode,
  mapStyle,
  showRadarOverlay,
  showBuildings3D,
  onPickTrain,
}: RealMapEngineProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const trainLayerRef = useRef<RealTrainLayerController | null>(null);
  const [styleLoadedCount, setStyleLoadedCount] = useState(0);

  const onPickTrainRef = useRef(onPickTrain);
  onPickTrainRef.current = onPickTrain;

  const trainsMapRef = useRef<Map<string, LiveMapTrain>>(new Map());
  useEffect(() => {
    const m = new Map<string, LiveMapTrain>();
    trains.forEach((t) => m.set(t.trainNo, t));
    trainsMapRef.current = m;
  }, [trains]);

  // Camera tracking state
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
  const userInteractingRef = useRef(false);
  const userYawOffsetRef = useRef(0);
  const orbitAngleRef = useRef(0);
  const splineRef = useRef<TrackSpline | null>(null);
  const alongMetersRef = useRef(0);
  const liveSpeedRef = useRef(0);
  const liveBearingRef = useRef(0);
  const liveTrainNoRef = useRef<string | null>(null);
  const showRadarRef = useRef(showRadarOverlay);
  showRadarRef.current = showRadarOverlay;

  // Build real physical curved TrackSpline when route arrives
  useEffect(() => {
    if (selectedRoute && selectedRoute.coordinates.length >= 2) {
      const sp = new TrackSpline(selectedRoute.coordinates);
      splineRef.current = sp;
      if (selectedTrainLive) {
        alongMetersRef.current = sp.projectDistance(selectedTrainLive.lng, selectedTrainLive.lat);
      }
    } else if (selectedTrainLive) {
      const tang = buildTangentLine(
        selectedTrainLive.lng,
        selectedTrainLive.lat,
        selectedTrainLive.bearing,
        1500,
      );
      splineRef.current = new TrackSpline(tang);
      alongMetersRef.current = 1500;
    } else {
      splineRef.current = null;
    }
  }, [selectedRoute, selectedTrainLive?.trainNo]);

  // Re-sync GPS anchor when live status updates
  useEffect(() => {
    if (!selectedTrainLive) {
      liveTrainNoRef.current = null;
      trainLayerRef.current?.setPoses([], false);
      return;
    }
    liveTrainNoRef.current = selectedTrainLive.trainNo;
    liveSpeedRef.current = selectedTrainLive.speedKmh;
    liveBearingRef.current = selectedTrainLive.bearing;

    if (splineRef.current) {
      alongMetersRef.current = splineRef.current.projectDistance(
        selectedTrainLive.lng,
        selectedTrainLive.lat,
      );
    }

    trainLayerRef.current?.configureTrain({
      trainNo: selectedTrainLive.trainNo,
      category: selectedTrainLive.category,
      coachCodes: selectedTrainLive.coachCodes,
    });
  }, [selectedTrainLive]);

  useEffect(() => {
    trainLayerRef.current?.setRadarVisible(showRadarOverlay);
  }, [showRadarOverlay]);

  useEffect(() => {
    trainLayerRef.current?.setNightMode(mapStyle === 'radar');
  }, [mapStyle]);

  // GeoJSON for ALL ~2,900+ real live trains across India
  const trainsGeoJson = useMemo(() => {
    return {
      type: 'FeatureCollection' as const,
      features: trains
        .filter((t) => activeCategories.has(t.category) && (!onlyLiveGps || t.isLive))
        .map((t) => ({
          type: 'Feature' as const,
          properties: {
            trainNo: t.trainNo,
            category: t.category,
            bearing: t.bearing,
            speed: t.speed,
            delayMins: t.delayMins,
            isLive: t.isLive ? 1 : 0,
            selected: selectedTrainNo === t.trainNo ? 1 : 0,
            label:
              selectedTrainNo === t.trainNo
                ? `${t.trainNo} · ${t.speed} km/h`
                : t.trainNo,
          },
          geometry: {
            type: 'Point' as const,
            coordinates: [t.lng, t.lat],
          },
        })),
    };
  }, [trains, activeCategories, onlyLiveGps, selectedTrainNo]);

  // Route GeoJSON (physical curved LineString + stops)
  const routeLineGeoJson = useMemo(() => {
    if (!selectedRoute || selectedRoute.coordinates.length < 2) {
      return { type: 'FeatureCollection' as const, features: [] };
    }
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'LineString' as const,
            coordinates: selectedRoute.coordinates,
          },
        },
      ],
    };
  }, [selectedRoute]);

  const routeStopsGeoJson = useMemo(() => {
    if (!selectedRoute) return { type: 'FeatureCollection' as const, features: [] };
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
  }, [selectedRoute]);

  // Initialize MapLibre GL map ONCE
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = new maplibregl.Map({
      container: el,
      style: buildMapStyle(mapStyle, showBuildings3D),
      center: [78.9629, 22.5937],
      zoom: 4.75,
      pitch: 24,
      bearing: 0,
      minZoom: 3.5,
      maxZoom: 19,
      maxPitch: 80,
      canvasContextAttributes: { antialias: true },
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

    const ctrl = createRealTrainCustomLayer('seemytrain-3d-rake');
    trainLayerRef.current = ctrl;

    const attachDynamicLayers = () => {
      addTrainIcons(map);

      // Enable true 1:1 3D DEM terrain + atmospheric horizon sky!
      if (map.getSource('terrain-dem')) {
        map.setTerrain({ source: 'terrain-dem', exaggeration: 1.0 });
      }
      try {
        map.setSky({
          'sky-color': mapStyle === 'radar' ? '#040b1f' : '#2b6cb0',
          'sky-horizon-blend': 0.55,
          'horizon-color': mapStyle === 'radar' ? '#0f2858' : '#b7d5f6',
          'horizon-fog-blend': 0.45,
          'fog-color': mapStyle === 'radar' ? '#081838' : '#c8ddf5',
          'fog-ground-blend': 0.28,
        });
      } catch {
        // ignore if sky not supported on GPU
      }

      // Selected train full physical curved route glow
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
            'line-width': 9,
            'line-opacity': 0.28,
            'line-blur': 4,
          },
        });
        map.addLayer({
          id: 'selected-route-core',
          type: 'line',
          source: 'selected-route',
          paint: {
            'line-color': '#7dd3fc',
            'line-width': 3.2,
          },
        });
      }

      // Tesla FSD forward path ribbon painted right along the curved track ahead!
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
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 5, 17, 16],
            'line-opacity': 0.32,
            'line-blur': 3,
          },
        });
        map.addLayer({
          id: 'fsd-trajectory-core',
          type: 'line',
          source: 'fsd-trajectory',
          paint: {
            'line-color': '#7dd3fc',
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.2, 17, 5.5],
            'line-opacity': 0.9,
          },
        });
      }

      // Route stops (hide close-up so station dot never covers the 3D train!)
      if (!map.getSource('selected-stops')) {
        map.addSource('selected-stops', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'selected-stops-dots',
          type: 'circle',
          source: 'selected-stops',
          maxzoom: 14.2,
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
          maxzoom: 14.2,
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

      // ALL 2,900+ live running trains via GPU symbol layer (60 FPS even on mobile!)
      if (!map.getSource('live-trains')) {
        map.addSource('live-trains', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'live-trains-symbols',
          type: 'symbol',
          source: 'live-trains',
          maxzoom: 15.2,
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
              ['case', ['==', ['get', 'selected'], 1], 0.95, 0.42],
              7,
              ['case', ['==', ['get', 'selected'], 1], 1.15, 0.65],
              11,
              ['case', ['==', ['get', 'selected'], 1], 1.35, 0.95],
              14,
              1.1,
            ],
            'symbol-sort-key': ['case', ['==', ['get', 'selected'], 1], 1000, 1],
          },
        });
        map.addLayer({
          id: 'live-trains-selected-label',
          type: 'symbol',
          source: 'live-trains',
          filter: ['==', ['get', 'selected'], 1],
          maxzoom: 15.0,
          layout: {
            'text-field': ['get', 'label'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 11,
            'text-offset': [0, -2.0],
          },
          paint: {
            'text-color': '#e0f2fe',
            'text-halo-color': 'rgba(3, 105, 161, 0.95)',
            'text-halo-width': 2,
          },
        });
      }

      // Mount real 3D Three.js articulated train custom layer on top!
      if (!map.getLayer('seemytrain-3d-rake')) {
        map.addLayer(ctrl.layer);
      }

      setStyleLoadedCount((c) => c + 1);
    };

    map.on('style.load', attachDynamicLayers);

    // Register click/hover handlers once on map instance
    map.on('click', 'live-trains-symbols', (e) => {
      const feat = e.features?.[0];
      const no = feat?.properties?.trainNo ? String(feat.properties.trainNo) : '';
      const t = trainsMapRef.current.get(no);
      if (t) onPickTrainRef.current(t);
    });
    map.on('mouseenter', 'live-trains-symbols', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'live-trains-symbols', () => {
      map.getCanvas().style.cursor = '';
    });

    // Pause auto-follow when user drags/rotates/zooms
    const onStart = () => {
      userInteractingRef.current = true;
    };
    const onEnd = () => {
      userInteractingRef.current = false;
    };
    map.on('dragstart', onStart);
    map.on('dragend', onEnd);
    map.on('rotatestart', onStart);
    map.on('rotateend', onEnd);
    map.on('pitchstart', onStart);
    map.on('pitchend', onEnd);

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      trainLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch map style (Satellite 3D / Dark Radar / Street 3D) cleanly
  const isFirstStyleRef = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isFirstStyleRef.current) {
      isFirstStyleRef.current = false;
      return;
    }
    map.setStyle(buildMapStyle(mapStyle, showBuildings3D));
  }, [mapStyle, showBuildings3D]);

  // Push GeoJSON updates cleanly after style load
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedCount === 0) return;
    const s = map.getSource('live-trains') as maplibregl.GeoJSONSource | undefined;
    s?.setData(trainsGeoJson);
  }, [trainsGeoJson, styleLoadedCount]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedCount === 0) return;
    const s = map.getSource('selected-route') as maplibregl.GeoJSONSource | undefined;
    s?.setData(routeLineGeoJson);
    const st = map.getSource('selected-stops') as maplibregl.GeoJSONSource | undefined;
    st?.setData(routeStopsGeoJson);
  }, [routeLineGeoJson, routeStopsGeoJson, styleLoadedCount]);

  // Fly seamlessly to camera preset whenever user switches CameraMode or selects a train in 3D mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedCount === 0) return;

    userYawOffsetRef.current = 0;

    if (cameraMode === 'map' || !selectedTrainLive) {
      map.easeTo({
        center: selectedTrainLive
          ? [selectedTrainLive.lng, selectedTrainLive.lat]
          : [78.9629, 22.5937],
        zoom: selectedTrainLive ? 6.2 : 4.75,
        pitch: 24,
        bearing: 0,
        duration: 1100,
      });
      return;
    }

    const sp = splineRef.current;
    const pose = sp
      ? sp.sampleAt(alongMetersRef.current, selectedTrainLive.bearing)
      : {
          lng: selectedTrainLive.lng,
          lat: selectedTrainLive.lat,
          bearing: selectedTrainLive.bearing,
        };

    const preset: Record<Exclude<CameraMode, 'map'>, { zoom: number; pitch: number; bearingOffset: number }> = {
      chase: { zoom: 16.9, pitch: 60, bearingOffset: 24 },
      front: { zoom: 17.8, pitch: 70, bearingOffset: 0 },
      side: { zoom: 16.8, pitch: 58, bearingOffset: 78 },
      orbit: { zoom: 16.7, pitch: 58, bearingOffset: 30 },
      aerial: { zoom: 15.5, pitch: 40, bearingOffset: 18 },
      closeup: { zoom: 17.9, pitch: 56, bearingOffset: 44 },
    };

    const cfg = preset[cameraMode];
    map.flyTo({
      center: [pose.lng, pose.lat],
      zoom: cfg.zoom,
      pitch: cfg.pitch,
      bearing: (pose.bearing + cfg.bearingOffset) % 360,
      padding: { top: 96, bottom: 185, left: 0, right: 0 },
      speed: 1.45,
      curve: 1.35,
      essential: true,
    });
  }, [cameraMode, selectedTrainLive?.trainNo, styleLoadedCount]);

  // Real-time curved-track animation loop (moves smoothly at REAL reported speed along physical tracks!)
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let fsdTick = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const map = mapRef.current;
      const ctrl = trainLayerRef.current;
      const sp = splineRef.current;

      if (!map || !ctrl || !sp || !liveTrainNoRef.current) return;

      // Advance smoothly along real physical curved track at real speed (m/s)!
      const mps = (liveSpeedRef.current * 1000) / 3600;
      if (mps > 0.2) {
        alongMetersRef.current = Math.min(
          sp.totalMeters,
          alongMetersRef.current + mps * dt,
        );
      }

      // Compute independent curve-aligned pose for loco + every coach!
      const poses: TrackPose[] = [];
      const locoPose = sp.sampleAt(alongMetersRef.current, liveBearingRef.current);
      poses.push(locoPose);

      let backOffset = LOCO_LENGTH_M / 2 + COUPLER_GAP_M + COACH_LENGTH_M / 2;
      for (let i = 0; i < 12; i++) {
        poses.push(sp.sampleAt(alongMetersRef.current - backOffset, locoPose.bearing));
        backOffset += COACH_LENGTH_M + COUPLER_GAP_M;
      }

      const show3D = cameraModeRef.current !== 'map' || map.getZoom() >= 14.5;
      ctrl.setPoses(poses, show3D);

      // Update Tesla FSD forward trajectory ribbon (~8 Hz to keep GPU effortless)
      fsdTick += dt;
      if (fsdTick >= 0.12) {
        fsdTick = 0;
        const src = map.getSource('fsd-trajectory') as maplibregl.GeoJSONSource | undefined;
        if (src) {
          if (showRadarRef.current && show3D) {
            const ahead = sp.sliceGeoJSON(
              alongMetersRef.current,
              alongMetersRef.current + 650,
              22,
            );
            src.setData({
              type: 'FeatureCollection',
              features:
                ahead.length >= 2
                  ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ahead } }]
                  : [],
            });
          } else {
            src.setData({ type: 'FeatureCollection', features: [] });
          }
        }
      }

      // Gentle camera follow in 3D modes (only when user isn't dragging!)
      const mode = cameraModeRef.current;
      if (mode !== 'map' && !userInteractingRef.current && !map.isMoving()) {
        if (mode === 'orbit') {
          orbitAngleRef.current = (orbitAngleRef.current + dt * 11) % 360;
          map.jumpTo({
            center: [locoPose.lng, locoPose.lat],
            bearing: orbitAngleRef.current,
          });
        } else if (mps > 0.5) {
          map.setCenter([locoPose.lng, locoPose.lat]);
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
