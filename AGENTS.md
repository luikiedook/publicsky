# PublicSky — Project Notes & Agent Guidelines

## Core Product Goals
1. **Simple, attractive, user-friendly UI:** Calm, glanceable, Dark Sky–inspired design that feels effortless on phones first (iPhone & Android PWA) and desktop.
2. **Accurate US weather information:** Grounded in official NOAA/NWS forecasts, ASOS observations, live NEXRAD Doppler, 3 km HRRR, NBM, ECMWF, and NOAA GOES/nowCOAST lightning.
3. **Privacy-first, ad-free, and \$0/month:** No ads, no user accounts, no tracking, running cleanly on Cloudflare Workers + Static Assets + D1 free tier.

## Mandatory Rule: Question Changes That Could Make the App Worse
Do **not** blindly implement every request. Before editing code, **pause and push back candidly** whenever a requested feature, tweak, or UI change risks making PublicSky worse — explain the tradeoff clearly and offer a cleaner alternative (or recommend skipping/removing something instead).

Always stop and question the user if a request would:
- **Add visual clutter or feature creep:** Adding extra cards, banners, buttons, toggles, or badges that crowd the Forecast or Radar screens or distract from the core weather readout. Ask whether the feature truly earns its screen space, should live behind a tap/modal (progressive disclosure), or should **replace** something existing rather than pile on top.
- **Hurt mobile glanceability or simplicity:** Making the main Forecast tab feel busy, long, or noisy; breaking readability at Large/Extra Large text sizes (`--font-scale`); or adding redundant controls for things phones already do natively (e.g., taking a screenshot).
- **Degrade weather accuracy or trust:** Relying on less accurate models, obscuring uncertainty, or showing misleading numbers/labels.
- **Hurt performance or the \$0/month budget:** Bloating the initial JS bundle (keep heavy libraries like MapLibre deferred), hurting first load on phones, or adding frequent upstream requests that could exceed Open-Meteo's free tier or Cloudflare Workers/D1 free limits.

## Ongoing Engineering & UX Guardrails
- **Clutter budget:** Keep every screen scannable in 2 seconds. Favor removing unnecessary chrome over adding more controls.
- **Typography & accessibility:** Never introduce fixed-pixel Tailwind text sizes (`text-[...px]`); use scaled tokens (`--text-3xs` through `--text-6xl` / `--font-scale`) and maintain high contrast in both Light and Dark themes.
- **Platform polish:** Keep both iOS Safari / Home Screen PWA and Android Chrome working smoothly (safe-area insets, no hover-only critical controls, clean native dialogs).
- **Verification:** Run `npm run typecheck`, `npm test`, and `npm run build` before committing or deploying changes.
