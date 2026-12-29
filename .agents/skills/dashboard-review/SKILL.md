---
name: dashboard-review
description: Review dashboard UI changes for Wisecoco readability, gauge overlap, alert priority and stale or missing telemetry.
---

Trace the affected fields through `frontend/src/hooks/useWebSocket.ts` and
the rendering components. Compare mph and km/h, missing fields, stale data
and recovery. Check that stale values and alerts clear, zero remains distinct
from unavailable and combined warnings keep the most urgent condition visible.

Use Node 22 and the build and Chromium commands in `tests/visual/README.md`.
Inspect differences before updating any baseline. Include the 1920×720
kiosk layout for changes to gauges, overlays, OFF or desktop controls.
Check the controls at phone width when editing the emulator panel.

Report failures with the viewport, input frame and reproduction steps.
For visible changes follow the evidence checklist in
`.github/pull_request_template.md`. Flag glare, distance and motion checks
that still need the physical display.
