# SeeMyTrain — Real-Time 3D Indian Railways Tracker

A real-data, full-India **3D live train tracker** built on real satellite imagery, real 3D elevation terrain, real OpenStreetMap 3D buildings, real physical railway tracks, and **live Indian Railways telemetry** — with **zero mock data, zero fake PNRs, and zero hardcoded schedules**.

**Live App:** https://aksharsakhi.github.io/SeeMyTrain/

## What's Real

- **Real Live Network (`2,900+` active trains across India)** via [Loko API](https://loko.devh.in) (`/api/v1/live/map`) — GPU-rendered at 60 FPS, rotated to real track bearing, with live GPS vs estimated indicators.
- **Real Search, Routes, PNR & Station Boards:**
  - Search all **9,383+ Indian Railways trains** (`/api/v1/search/train`)
  - Search **between any two stations** in India (`/api/v1/search/route`)
  - **Real 10-digit PNR lookup** (`/api/v1/pnr-details`) — actual booking/current status, coach, berth & chart status
  - **Live Station Boards** (`/api/v1/station/{code}/board`) — actual arrivals, departures, platforms, delays & cancellations
  - **Live Stops, Coach Order, Seat Plans & Train Facts** (`/live/status`, `/coaches`, `/facts`)
- **Real-World 3D GIS Engine (MapLibre GL + Three.js CustomLayer):**
  - **EOxCloudless Sentinel-2** cloud-free satellite imagery
  - **AWS Terrarium DEM** real 3D terrain elevation
  - **OpenFreeMap** vector tiles with **real 3D extruded OpenStreetMap buildings**, roads, rivers & labels
  - **Loko** physical Indian Railways track vector tiles
  - **Articulated 1:1 Broad-Gauge 3D Train** (`Vande Bharat`, `WAP-7` + LHB `Rajdhani`/`Shatabdi`/`Superfast`/`Express`/`Passenger`/`EMU`) whose coaches bend independently around the **real curved GeoJSON track `LineString`**
  - **7 Camera Modes**: `Chase`, `Cab`, `Side`, `Orbit`, `Aerial`, `Close`, `India Map`
  - **Tesla FSD-style Ground Overlay**: glowing forward track trajectory ribbon + pulsing GPS accuracy rings
- **3 Map Styles**: `Satellite 3D` · `Dark Radar` · `Street 3D`

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run typecheck && npm run build
```

## Credits & Attribution

- **Train data by [Loko](https://loko.devh.in)** — free public Indian Railways API
- **© OpenStreetMap contributors · [OpenFreeMap](https://openfreemap.org) · [EOxCloudless](https://s2maps.eu) by EOX IT Services · AWS Open Data Terrarium**
