# Frontend

- Work in `src/components/` for React views, `src/hooks/` for state and
  connections and `src/types/` for shared contracts. Vite generates `build/`.
  The separate emulator panel lives in `public/emulator.{html,css,js}`.
- Keep [WebSocket handling](src/hooks/useWebSocket.ts) consistent with the
  [telemetry contract](../docs/telemetry.md). Replace each snapshot, clear
  stale readings and warnings, and keep zero distinct from missing data.
  Preserve per-client units and the local kiosk origin check.
- Development connects directly to port 8000 for `/ws`. Test the control
  panel with the [local emulator stack](../docs/emulator-scenarios.md)
  so [Nginx](nginx.conf) proxies the API and socket together. The lint
  command covers `src/` only. Check panel changes in a browser.
- From this directory use Node 22 and run `npm ci`, `npm run build`,
  `npm test -- --run` and `npm run lint`. Keep Vitest cases beside the
  affected code. For layout changes, run the [Chromium checks](../tests/visual/README.md)
  against a fresh build and inspect differences before updating snapshots.
