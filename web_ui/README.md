# The Map Room — AI Diplomacy web client

React + Vite + TypeScript frontend for playing one human power against six AI
opponents. The backend is `ai_diplomacy/webui/` (aiohttp), entry point
`play_web.py` at the repo root.

## Develop

```bash
npm install
npm run dev        # Vite on :5180, proxies /api and /ws to :8642
# in another terminal, from the repo root:
../.venv/bin/python ../play_web.py --no-browser
```

## Ship

```bash
npm run build      # outputs dist/, served by play_web.py and bundled by PyInstaller
```

## Design notes

- Aesthetic: "the map room at night" — green-baize chrome, lamplit parchment
  chart, brass hairlines. Type: Cinzel (engraved caps) / Alegreya Sans (UI) /
  IBM Plex Mono (orders + telegrams). All fonts are bundled locally
  (@fontsource) so the app works fully offline.
- Power colors come in two validated steps (`src/format.ts`): a deep set for
  the light map paper and a bright set for dark panels. Germany's grey is a
  deliberate identity exception — every use is accompanied by a name label.
- The client contains **no Diplomacy rules**. All interactivity is derived
  from the engine's legal-order strings (`src/orders.ts` parses them for
  click-targeting and drawing); the server validates again on submit.
- The stock `diplomacy/maps/svg/standard.svg` is fetched from the backend and
  restyled at runtime (`src/mapRender.ts`); units, arrows, and marks are drawn
  into overlay layers appended to it.
