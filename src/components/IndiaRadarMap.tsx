import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Box, Layers, Navigation, X } from 'lucide-react';
import {
  CATEGORY_LIST,
  CATEGORY_META,
  type LiveTrainSnapshot,
  type TrainCategory,
  type TrainDef,
} from '../types/railway';
import { STATIONS } from '../data/stations';
import { TRAINS } from '../data/trains';
import { computeLiveSnapshot } from '../utils/telemetry';

interface IndiaRadarMapProps {
  selectedTrain: TrainDef | null;
  onSelectTrain: (train: TrainDef) => void;
  onEnter3D: (train: TrainDef) => void;
  onClose?: () => void;
}

const DARK_RASTER_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'carto-dark': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors · © CARTO',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#061229' },
    },
    {
      id: 'carto-dark-layer',
      type: 'raster',
      source: 'carto-dark',
      paint: {
        'raster-opacity': 0.92,
        'raster-hue-rotate': 195,
        'raster-saturation': 0.25,
        'raster-brightness-max': 0.95,
        'raster-contrast': 0.15,
      },
    },
  ],
};

function makeTrainMarkerElement(snap: LiveTrainSnapshot, isSelected: boolean): HTMLButtonElement {
  const meta = CATEGORY_META[snap.train.category];
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'group relative flex items-center justify-center focus:outline-none cursor-pointer';
  btn.style.width = isSelected ? '48px' : '32px';
  btn.style.height = isSelected ? '48px' : '32px';

  btn.innerHTML = `
    ${
      isSelected
        ? `<span style="position:absolute;inset:-4px;border-radius:9999px;border:2px solid #38bdf8;background:rgba(56,189,248,0.2);box-shadow:0 0 22px rgba(56,189,248,0.75);"></span>`
        : ''
    }
    <div style="transform: rotate(${Math.round(snap.heading)}deg); transition: transform 0.6s linear; display:flex; align-items:center; justify-content:center;">
      <svg width="${isSelected ? 30 : 20}" height="${isSelected ? 30 : 20}" viewBox="0 0 24 32" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 0 ${isSelected ? '8px' : '4px'} ${meta.glow});">
        <rect x="4" y="2" width="16" height="28" rx="5" fill="${meta.color}" stroke="#f8fafc" stroke-width="${isSelected ? 1.8 : 1.1}"/>
        <rect x="6.5" y="5.5" width="11" height="5" rx="2" fill="#0b1426"/>
        <circle cx="8.5" cy="3.8" r="1.2" fill="#fef08a"/>
        <circle cx="15.5" cy="3.8" r="1.2" fill="#fef08a"/>
        <rect x="7" y="13" width="10" height="11" rx="1.5" fill="rgba(255,255,255,0.28)"/>
      </svg>
    </div>
    ${
      isSelected
        ? `<div style="position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);white-space:nowrap;padding:3px 9px;border-radius:9999px;background:rgba(14,116,244,0.92);border:1px solid rgba(186,230,253,0.7);color:#f8fafc;font-size:11px;font-weight:700;font-family:'JetBrains Mono',monospace;box-shadow:0 6px 20px rgba(2,6,23,0.6);">
             ${snap.train.number} · ≈${snap.speedKmh} km/h
           </div>`
        : ''
    }
  `;
  return btn;
}

export function IndiaRadarMap({
  selectedTrain,
  onSelectTrain,
  onEnter3D,
  onClose,
}: IndiaRadarMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const [mapReady, setMapReady] = useState(false);
  const [is3DTilt, setIs3DTilt] = useState(true);
  const [activeCategories, setActiveCategories] = useState<Set<TrainCategory>>(
    () => new Set(CATEGORY_LIST),
  );
  const [tick, setTick] = useState(0);

  // Refresh all live positions every 3 seconds
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 3000);
    return () => window.clearInterval(id);
  }, []);

  const snapshots = useMemo(() => {
    const now = new Date();
    return TRAINS.map((train) => computeLiveSnapshot(train, { now }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const activeSnap = useMemo(
    () =>
      selectedTrain
        ? snapshots.find((s) => s.train.number === selectedTrain.number) ?? snapshots[0]
        : null,
    [selectedTrain, snapshots],
  );

  const routesGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: TRAINS.filter((t) => activeCategories.has(t.category)).map((t) => ({
        type: 'Feature' as const,
        properties: {
          number: t.number,
          color: CATEGORY_META[t.category].color,
          selected: selectedTrain?.number === t.number ? 1 : 0,
        },
        geometry: {
          type: 'LineString' as const,
          coordinates: t.stops.map((s) => [s.lng, s.lat]),
        },
      })),
    }),
    [activeCategories, selectedTrain],
  );

  const stationsGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: STATIONS.filter((s) => s.major).map((s) => ({
        type: 'Feature' as const,
        properties: { code: s.code, name: s.name },
        geometry: {
          type: 'Point' as const,
          coordinates: [s.lng, s.lat],
        },
      })),
    }),
    [],
  );

  // Initialize MapLibre GL map
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = new maplibregl.Map({
      container: el,
      style: DARK_RASTER_STYLE,
      center: selectedTrain
        ? [
            computeLiveSnapshot(selectedTrain).lng,
            computeLiveSnapshot(selectedTrain).lat,
          ]
        : [79.2, 22.4],
      zoom: selectedTrain ? 6.2 : 4.8,
      pitch: 32,
      bearing: 0,
      minZoom: 3.5,
      maxZoom: 13,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

    map.on('load', () => {
      map.addSource('routes', {
        type: 'geojson',
        data: routesGeoJson,
      });

      map.addLayer({
        id: 'routes-base',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'selected'], 0],
        paint: {
          'line-color': 'rgba(148, 197, 255, 0.35)',
          'line-width': 1.4,
          'line-dasharray': [2, 2],
        },
      });

      map.addLayer({
        id: 'routes-selected-glow',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'selected'], 1],
        paint: {
          'line-color': '#38bdf8',
          'line-width': 6,
          'line-opacity': 0.35,
          'line-blur': 3,
        },
      });

      map.addLayer({
        id: 'routes-selected',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'selected'], 1],
        paint: {
          'line-color': '#7dd3fc',
          'line-width': 2.8,
        },
      });

      map.addSource('stations', {
        type: 'geojson',
        data: stationsGeoJson,
      });

      map.addLayer({
        id: 'station-dots',
        type: 'circle',
        source: 'stations',
        paint: {
          'circle-radius': 3.5,
          'circle-color': '#f8fafc',
          'circle-stroke-color': '#0ea5e9',
          'circle-stroke-width': 1.5,
        },
      });

      setMapReady(true);
    });

    mapRef.current = map;
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update GeoJSON sources when filter or selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('routes') as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(routesGeoJson);
  }, [routesGeoJson, mapReady]);

  // Update animated live train markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const visibleNos = new Set<string>();
    for (const snap of snapshots) {
      if (!activeCategories.has(snap.train.category)) continue;
      const no = snap.train.number;
      visibleNos.add(no);
      const isSelected = selectedTrain?.number === no;

      const existing = markersRef.current.get(no);
      if (existing) {
        existing.setLngLat([snap.lng, snap.lat]);
        const newEl = makeTrainMarkerElement(snap, isSelected);
        newEl.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectTrain(snap.train);
        });
        const wrapper = existing.getElement();
        wrapper.innerHTML = '';
        wrapper.appendChild(newEl);
        wrapper.style.zIndex = isSelected ? '30' : '10';
      } else {
        const container = document.createElement('div');
        container.style.zIndex = isSelected ? '30' : '10';
        const btn = makeTrainMarkerElement(snap, isSelected);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectTrain(snap.train);
        });
        container.appendChild(btn);

        const marker = new maplibregl.Marker({ element: container, anchor: 'center' })
          .setLngLat([snap.lng, snap.lat])
          .addTo(map);
        markersRef.current.set(no, marker);
      }
    }

    // Remove hidden markers
    markersRef.current.forEach((m, no) => {
      if (!visibleNos.has(no)) {
        m.remove();
        markersRef.current.delete(no);
      }
    });
  }, [snapshots, activeCategories, selectedTrain, mapReady, onSelectTrain]);

  // Smoothly fly to selected train
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedTrain) return;
    const snap = computeLiveSnapshot(selectedTrain);
    map.easeTo({
      center: [snap.lng, snap.lat],
      zoom: Math.max(map.getZoom(), 5.8),
      duration: 900,
    });
  }, [selectedTrain, mapReady]);

  const toggleCategory = (cat: TrainCategory) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        if (next.size > 1) next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  };

  const toggleTilt = () => {
    const next = !is3DTilt;
    setIs3DTilt(next);
    mapRef.current?.easeTo({ pitch: next ? 38 : 0, duration: 550 });
  };

  const resetIndiaView = () => {
    mapRef.current?.easeTo({ center: [79.2, 22.4], zoom: 4.8, pitch: is3DTilt ? 32 : 0, bearing: 0, duration: 850 });
  };

  return (
    <div className="relative w-full h-full bg-[#061229]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Top Radar Header Controls */}
      <div className="pointer-events-none absolute top-0 left-0 right-0 flex items-start justify-between p-3 sm:p-4 pt-safe z-20">
        <div className="pointer-events-auto flex items-center gap-2">
          {onClose && (
            <button
              onClick={onClose}
              className="glass-pill h-10 w-10 rounded-full flex items-center justify-center text-slate-200 hover:text-white hover:border-sky-400/50 transition cursor-pointer"
              title="Back to Welcome"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <div className="glass-pill rounded-full px-3.5 py-2 flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-radar-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
            </span>
            <span className="text-xs sm:text-sm font-semibold text-white">
              India Live Radar
            </span>
            <span className="font-mono-num text-[11px] text-sky-300 border-l border-white/15 pl-2">
              {snapshots.filter((s) => activeCategories.has(s.train.category)).length} trains
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2 mr-12">
          <button
            onClick={toggleTilt}
            className="glass-pill h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium text-slate-200 hover:text-white hover:border-sky-400/50 transition cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">{is3DTilt ? '3D Tilt' : '2D Flat'}</span>
          </button>
          <button
            onClick={resetIndiaView}
            className="glass-pill h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium text-slate-200 hover:text-white hover:border-sky-400/50 transition cursor-pointer"
            title="Center on India"
          >
            <Navigation className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">India</span>
          </button>
        </div>
      </div>

      {/* Floating Selected Train Card + Bottom Category Legend */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 p-3 sm:p-4 pb-safe flex flex-col items-center gap-2.5 z-20">
        {activeSnap && (
          <div className="pointer-events-auto glass-panel rounded-2xl p-3 sm:p-3.5 w-full max-w-xl flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md"
                  style={{
                    background: CATEGORY_META[activeSnap.train.category].badgeBg,
                    color: CATEGORY_META[activeSnap.train.category].badgeText,
                  }}
                >
                  {activeSnap.train.number}
                </span>
                <span className="text-xs sm:text-sm font-semibold text-white truncate">
                  {activeSnap.train.shortName}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs text-slate-300">
                <span className="font-mono-num text-sky-300 font-semibold">
                  ≈{activeSnap.speedKmh} km/h
                </span>
                <span className="text-slate-500">·</span>
                <span className="truncate">
                  {activeSnap.atStation ? 'At' : 'Next:'} <b className="text-white">{activeSnap.atStation ? activeSnap.prevStop.name : activeSnap.nextStop.name}</b>
                </span>
                <span className="text-slate-500">·</span>
                <span className={activeSnap.delayMin === 0 ? 'text-emerald-400' : 'text-amber-400'}>
                  {activeSnap.delayLabel}
                </span>
              </div>
            </div>
            <button
              onClick={() => onEnter3D(activeSnap.train)}
              className="shrink-0 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-xs sm:text-sm px-3.5 sm:px-4 py-2.5 rounded-xl flex items-center gap-1.5 shadow-lg shadow-sky-500/30 transition cursor-pointer"
            >
              <Box className="h-4 w-4" />
              <span>3D View</span>
            </button>
          </div>
        )}

        {/* Category Filter Legend Bar (Directly matching Screenshot 2!) */}
        <div className="pointer-events-auto glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
          {CATEGORY_LIST.map((cat) => {
            const meta = CATEGORY_META[cat];
            const active = activeCategories.has(cat);
            return (
              <button
                key={cat}
                onClick={() => toggleCategory(cat)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'text-slate-100 bg-white/10'
                    : 'text-slate-500 opacity-50 hover:opacity-80'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: meta.color,
                    boxShadow: active ? `0 0 8px ${meta.glow}` : 'none',
                  }}
                />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
