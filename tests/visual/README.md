# Dashboard visual checks

On Linux x64 with Node 22 and Python 3, run these commands from the repo root.

```bash
(cd frontend && npm ci && npm run build)
cd tests/visual
npm ci
npx playwright install --with-deps --only-shell chromium
npm test -- --update-snapshots=none
```

A loopback server on port 8135 serves the production build. Playwright
intercepts the dashboard socket locally. The tests do not connect to a Pi.
They show a metric snapshot in Drive with a three-digit speed, gear 4, Sport
Plus and three simultaneous **simulated** warnings. Advancing the browser
clock past the stale timeout must clear the warnings and speed.

The four viewports cover HDMI (2560×1440), ultrawide (1920×480), compact
(800×480) and shallow (640×240) displays. Each test compares a screenshot
and checks that overlays stay clear of labels and scales. The 800×480 case
also captures stale readings. Reduced motion and a test-only Roboto font
keep this comparison repeatable. At most 0.1% of pixels may differ under
Playwright's default per-pixel threshold. Check native fonts, motion and
day/night visibility separately on the physical display.

For an intentional visual change, rebuild the frontend, inspect the actual
and diff images under `test-results/` or in the CI artifact, then run
`npm test -- --update-snapshots` in this directory. Review the PNG changes
before committing them. Use Ubuntu 24.04 x64 to match CI.

[Sampled compact replay](compact-replay.gif) shows the simulated alerts,
stale readings and recovery at 640×240.
