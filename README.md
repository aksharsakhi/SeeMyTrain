# SeeMyTrain — Live 360° 3D Indian Railways Tracker

An immersive, mobile- & desktop-ready **3D live train tracker for Indian Railways** inspired by Tesla FSD 360° visualization and real-time railway radar maps. Built from scratch to run **100% free** on **Cloudflare Pages + Workers**.

## Features

- **Welcome Command Deck**
  - **Find by Train Number / Name** (instant autocomplete with live speed & delay)
  - **Find Between Stations** (From → To station picker with swap & popular corridors)
  - **PNR Status Lookup** (10-digit validation, sample PNRs for instant testing, direct 1-click "Track Your Train in 3D")
- **Tesla / GTA-Style 360° 3D Live World (Three.js)**
  - Distinct procedural models: **Vande Bharat Express** aerodynamic bullet nose, **WAP-7 / WAP-5** electric locomotives with raised pantographs & dynamic headlights, **WDG-4D** diesel, **EMU** suburban rakes, and **LHB coaches** with warm glowing interior windows & rear red LV tail lamp
  - Real-time scrolling broad-gauge dual tracks, crushed-stone ballast, concrete sleepers, OHE catenary masts/wires, changing colour-light railway signals, oncoming passing trains, lush Indian countryside, city skylines & horizon hills
  - Dynamic **3D Indian Railway Station** with canopy, warm platform lights, foot overbridge, and live **yellow station name board** showing the actual upcoming/current station
  - **Toggleable Tesla-style 360° Radar Awareness Overlay** (concentric distance rings, pulse ring & forward trajectory lane)
  - **Real-time IST Atmosphere** (Auto IST / Dawn / Day / Dusk / Night with starfield & headlight cones)
  - **Procedural Web Audio FX** (clickety-clack rail joints synced to speed, traction hum & dual-tone Indian Railways horn!)
- **7 Camera Modes** (drag anywhere to orbit 360°, scroll/pinch to zoom):
  - `Chase` · `Front` (Driver Cab POV) · `Window` (Passenger View) · `Side` · `Orbit` · `Aerial` · `Map`
- **Live India Radar Map (MapLibre GL)**
  - Zero-API-key dark radar tiles with category-colored live train markers oriented along track bearing
  - Filterable legend (`Vande Bharat`, `Rajdhani`, `Shatabdi`, `Express`, `Passenger`, `Suburban`, `Special`)
  - 3D Tilt / 2D Flat toggle & instant **"3D View"** jump button
- **Free Serverless Proxy (`functions/api/[[path]].ts`)**
  - Ready for Cloudflare Pages Functions free tier (100k req/day)
  - Transparent source badges: `LIVE`, `ESTIMATED`, `DEMO`
  - Works out-of-the-box with real-time IST timetable & corridor sync, AND supports optional free API keys (`RAILRADAR_API_KEY`, `INDIANRAIL_API_KEY`) in Cloudflare environment variables for live GPS/IRCTC feeds!

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Free Deployment (Cloudflare Pages)

1. Push this repo to GitHub.
2. Open [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select this repository with:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. (Optional) Under **Settings → Environment variables**, add free tier keys:
   - `RAILRADAR_API_KEY` (free tier from `railradar.in`)
   - `INDIANRAIL_API_KEY` (free tier from `indianrailapi.com`)
5. Deploy! Every push to `main` auto-deploys for **$0/month**.

Alternatively deploy via CLI:

```bash
npx wrangler pages deploy dist --project-name=seemytrain
```

## Disclaimer

Train schedules and coordinates are compiled from public Indian Railways corridor data for educational and visualization purposes. When no live upstream API key is configured, train positions are estimated in real time from the IST timetable and PNR lookups show a clearly labeled DEMO preview.
