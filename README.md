# PublicSky

**PublicSky** is a mobile-first, Dark Sky–inspired US weather Progressive Web App (PWA) built to run at **$0/month** on Cloudflare Workers + Static Assets using public-domain NOAA/NWS data and open meteorological models.

Live app: [publicsky.app](https://publicsky.app) · Created by [@Luikiedook](https://github.com/Luikiedook) · Voluntary support: [Buy Me a Coffee](https://buymeacoffee.com/Luikiedook)

## Features

- **Hyperlocal Next-Hour Precipitation:** 3 km NOAA HRRR 15-minute precipitation curves anchored at `t = 0` against live **IEM NEXRAD Doppler** reflectivity at your coordinates.
- **Multi-Model Accuracy & Transparency:** Blends official **NOAA/NWS** 2.5 km human-refined forecasts, **ASOS/AWOS** station observations, **HRRR**, **NBM**, and **ECMWF IFS**, with a subtle confidence pill that opens a side-by-side model comparison chart.
- **Animated Dark Sky–Style Radar, Wind & Lightning:** MapLibre GL JS on OpenFreeMap (`dark` / `positron`) with smooth 512px **LibreWXR** MRMS radar + haze-filtered GOES clouds (with automatic **NOAA OpenGeo MRMS** fallback), a Windy-style 60fps animated 24-hour **Wind** view, and a toggleable live **Lightning** tracker combining **NOAA GOES-19/18 GLM** individual flashes and **NOAA nowCOAST NLDN** strike density.
- **Time Machine (1940–Present):** Historical daily summaries, 24-hour temperature/precipitation/wind charts, and live **Today vs. Selected Date** deltas powered by Open-Meteo ERA5 / ERA5-Land archives.
- **Push Alerts (Rain & NWS Severe Weather):** Opt-in, account-free Web Push alerts for iOS 16.4+ (installed PWA) and Android/Desktop — Dark Sky–style next-hour rain heads-up ("Light rain starting in about 15 min") and official NWS severe warnings, powered by Cloudflare D1 + a 5-minute Cron Trigger with zero-dependency Web Crypto RFC 8291/8292 encryption.
- **Shareable Forecast & Radar Cards:** One-tap high-DPI PNG image cards of today's forecast, next-hour rain curve, or live radar/wind snapshot for texting or posting via the native share sheet.
- **Fast First Load & Friendly Onboarding:** First-visit welcome screen with instant GPS & city/ZIP search, gentle Add to Home Screen prompts for returning visitors, and viewport-deferred MapLibre GL loading so initial page render stays lightweight.
- **Official NWS Alerts:** Expandable & dismissible severe weather watches, warnings, and advisories.
- **Privacy-First & Installable PWA:** No accounts, no ads, local saved locations, shareable URLs, dynamic text sizing, auto dark/light theme, PNG + maskable PWA icons, and offline forecast caching.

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
