# Clean Portland — Exterior Maintenance, Aerial Estimator & TON Mini App

Complete customer booking portal, Telegram Mini App, collaborative photo designer, and supply operations platform for **Clean Portland** (Portland, OR), wired directly to your **CleanPortland Tonkeeper TON W5** wallet (`UQC734J5Ib-Zne3dj6den0_pSblmGcWjnYV4dePC9fUJAPf0`).

## Features Included

1. **Aerial Property Measurement & Custom Package Builder (`property-measure.js`, `index.html`, `app.js`)**
   - Enter any Portland address to geocode and pull real OpenStreetMap / Metro GIS building footprints, computing exact **roofline linear feet** (gutters & holiday lights) and **roof area (sq ft)**.
   - Interactive **Esri Satellite Map** with click-to-measure roofline tracing, 1-click **Google Earth 3D** & **Street View** links, editable window counts & driveway square footage, plus optional **Google Solar & Street View API** upgrade slot in `config.js`.
   - Automatic multi-service bundle discounts (8%–15% off) and a full **Holiday Light Display Designer** (Front / Front+Sides / Full 360° / Custom Map Trace, C9 LED bulb styles, tree wraps, ridge peaks, walkway stakes, and off-season storage).
2. **Photo Design Studio, Full Bill of Materials (BOM) & Weather Timeline (`plan-designer.js`)**
   - Customers snap or upload photos of their property directly from their phone and tap to place numbered design pins for your crew.
   - Generates a transparent line-by-line **Materials & Crew Labor Cost Sheet** with 1-click **Print / Save PDF** and text export.
   - Pulls live **7-Day Portland Weather** (Open-Meteo) and adapts the phase-by-phase timeline to customer **life circumstances** (work-from-home quiet mornings, pets/kids, HOA notice, phased visits, or firm holiday/event deadlines).
3. **Automatic Inventory Watcher & Smart Buying Engine (`inventory-buyer.js`)**
   - Tracks core consumables (C9 LED bulbs, SPT-1 wire spools, roof/gutter clips, zinc moss concentrate, DI window resin, gutter bags) and automatically reserves stock when customer packages are booked.
   - Compares multi-supplier pricing against target prices and Portland seasonality to flag **Auto-Buy Ready**, **Best Time to Buy**, or **Peak Pricing Hold**, and generates guarded **Purchase Orders (PO)** with 1-click CSV export.
4. **Tonkeeper / TON Connect 2.0 & Telegram Mini App (`tonconnect-manifest.json`, `config.js`)**
   - Official `@tonconnect/ui` v2 wallet connection & live Toncoin checkout (25% deposit or full balance, 5% TON discount, 2x loyalty points) plus Telegram WebApp SDK readiness.

## 2-Step Go-Live Checklist

1. **Enable GitHub Pages** — Merge this branch into `main`, then go to **Settings → Pages → Build and deployment** → Branch `main` / `/ (root)` → **Save**. Your live URL will be `https://mikecleanpdx-sys.github.io/cleanportland/`.
2. **Link Telegram Mini App (optional)** — Message `@BotFather` → `/newapp` → paste your GitHub Pages URL.

## Contact

Clean Portland (Est. 2002 · Oregon CCB# 214731) · Michael C. Mills, President / CEO · 4720 NE Going St, Portland, OR 97218 · Office (503) 360-1454 · Cell (971) 506-1203 · info@cleanportland.com · [CleanPortland.com](https://www.cleanportland.com)
