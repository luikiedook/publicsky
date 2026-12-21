# PublicSky

**PublicSky** is a mobile-first, Dark Sky–inspired US weather Progressive Web App (PWA) built to run at **$0/month** on Cloudflare Workers + Static Assets using public-domain NOAA/NWS data and open meteorological models.

Live app: [publicsky.luikiedook.workers.dev](https://publicsky.luikiedook.workers.dev) · Created by [@Luikiedook](https://github.com/Luikiedook) · Voluntary support: [Buy Me a Coffee](https://buymeacoffee.com/Luikiedook)

## Features

- **Hyperlocal Next-Hour Precipitation:** 3 km NOAA HRRR 15-minute precipitation curves anchored at `t = 0` against live **IEM NEXRAD Doppler** reflectivity at your coordinates.
- **Multi-Model Accuracy & Transparency:** Blends official **NOAA/NWS** 2.5 km human-refined forecasts, **ASOS/AWOS** station observations, **HRRR**, **NBM**, and **ECMWF IFS**, with a subtle confidence pill that opens a side-by-side model comparison chart.
- **Animated Dark Sky–Style Radar:** MapLibre GL JS on OpenFreeMap (`dark` / `positron`) with radar and haze-filtered **GOES infrared clouds** layered cleanly *under* city labels and state borders—powered by clutter-free 512px **LibreWXR** smooth MRMS radar (past + 60-min nowcast + selectable Dark Sky, Blue, Classic, and NEXRAD palettes across all 50 states & territories) with automatic **NOAA OpenGeo MRMS** fallback.
- **Time Machine (1940–Present):** Historical daily summaries, 24-hour temperature/precipitation/wind charts, and live **Today vs. Selected Date** deltas powered by Open-Meteo ERA5 / ERA5-Land archives.
- **Official NWS Alerts:** Expandable severe weather watches, warnings, and advisories.
- **Privacy-First & Installable Android PWA:** No accounts, no ads, local saved locations, shareable URLs, auto dark/light theme, PNG + maskable PWA icons, and offline forecast caching.

## Local Development

```bash
npm install
npm run dev
# Or bind to your LAN for mobile testing:
npm run dev -- --host 0.0.0.0 --port 5173
```

## Testing & Production Build

```bash
npm test
npm run typecheck
npm run build
```

## Publishing to Cloudflare ($0 Free Tier)

1. Authenticate Wrangler with your Cloudflare account:
   ```bash
   npx wrangler login
   ```
2. Deploy both the static PWA and `/api/*` edge worker in one command:
   ```bash
   npm run deploy
   ```
3. *(Recommended on Cloudflare Dashboard once live)*:
   - **Custom domain:** Bind your domain under *Workers & Pages → publicsky → Settings → Domains & Routes* (HTTPS + HTTP/3 are automatic, unlocking Android GPS and one-tap PWA installation).
   - **Free WAF rate limit (if on a custom domain):** Add a free rate-limiting rule matching `URI Path starts with /api/` (e.g., 30 requests / 10 seconds per IP) alongside the Worker's built-in 3-minute cache-refresh floor and same-origin guard.
   - **Privacy-friendly analytics:** Enable free, cookie-free **Cloudflare Web Analytics** and monitor edge cache hits vs. upstream calls in the Workers dashboard to stay comfortably inside Open-Meteo's free 10k calls/day tier.

## Data Attribution

- **NOAA / National Weather Service** (`api.weather.gov` & `opengeo.ncep.noaa.gov`) — Public Domain
- **Open-Meteo** (`open-meteo.com`) — CC BY 4.0 (free non-commercial tier permits voluntary donations)
- **LibreWXR** (`librewxr.net`) — Smoothed MRMS radar, 60-min nowcast, and GOES infrared satellite tiles (CC BY 4.0)
- **Iowa Environmental Mesonet (IEM)** — Live NEXRAD ground-truth reflectivity sampling
- **OpenFreeMap & OpenStreetMap** — Vector map tiles

## License

Released under the [MIT License](LICENSE).
