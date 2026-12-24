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
- **iPhone & iOS Safari / PWA friendliness (mandatory on every change):**
  - Respect safe-area insets (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`) for the notch, Dynamic Island, and Home Indicator, and use `dvh` units instead of `vh` so Safari's collapsing address bar never clips controls.
  - Keep all text inputs at `>= 16px` (`max(16px, var(--text-sm))`) so iOS Safari never auto-zooms on focus.
  - Design for touch first: comfortable tap targets (`>= 36–44px`), no hover-only critical controls, smooth momentum scrolling without accidental horizontal page overflow (`overflow-x: clip`), and clean WebKit `<dialog>` / `<details>` behavior.
  - Account for iOS WebKit PWA specifics: keep Apple touch icons & standalone meta tags intact; remember Web Push on iPhone requires iOS 16.4+ installed via **Share → Add to Home Screen** (always surface clear iOS guidance when needed); keep iPhone-specific Location Services error guidance intact; and verify Web Share API (`navigator.share`) and Canvas/WebGL behavior fall back cleanly on Safari.
- **Android & desktop parity:** Keep Android Chrome PWA installation, GPS tracking, and desktop keyboard navigation equally smooth.
- **Verification:** Run `npm run typecheck`, `npm test`, and `npm run build` before committing or deploying changes.
