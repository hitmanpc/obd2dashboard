# OBD2 Dashboard

A Mustang-style dashboard with a .NET 8 backend (`backend/`), a React and
TypeScript frontend (`frontend/`, Vite and Vitest) and a simulated ELM327
adapter (`emulator/`). It runs in Docker on a Raspberry Pi 5 that shows it
fullscreen in Chromium on a 12.3-inch 1920×720 display.

## The Raspberry Pi

- **Ask before anything that reboots the Pi or interrupts the dashboard.**
- Get approval for each merge. Documentation-only pushes to `main` skip
  Pi deployment. Mixed changes still deploy and can interrupt the dashboard.
- Leave the dashboard running with kiosk autostart enabled and
  `OBD_MODE=emulator`. Switch to vehicle mode only when asked.
- Operate the Pi through the **Deploy to Raspberry Pi (Self-Hosted)** workflow
  (`deploy-local.yml`). `inspect`, `kiosk-status` and `verify-kiosk` only read.
  The other operations can change or interrupt the dashboard.
- Launcher changes in `kiosk.sh` or `kiosk-unit.py` take effect after
  `refresh-kiosk`. Run `verify-kiosk` after a deployment or refresh.
- Never connect a vehicle's 12 V signal directly to the Pi's GPIO pins.

## This repository is public

- Never commit or post credentials, VINs, private network addresses, device
  serial numbers or personal photos. This covers issues, pull requests and
  commit messages too.
- The Pi runs workflow jobs. Never add a `pull_request` trigger to a workflow
  that uses the self-hosted runner.
- Leave AI credit lines and session links out of commits and pull requests.

## Making changes

- Work on a branch and open a pull request. Do not commit to `main`.
- Say what was tested and what was not. A check on simulated data or a mock is
  not proof that something works on the Pi, the display or the vehicle.
- Simulated warning limits are test values. Do not use them for live readings
  without a verified source. See `docs/mustang-warnings.md`.
- The WebSocket message format, serial timing rules and code style are in
  `.github/copilot-instructions.md`. Where it differs from the code or this
  file, trust the code.

## Checks

Run the ones that cover the change. CI runs all of them on pull requests.

```bash
# Backend, from the repository root
dotnet test obd2dashboard.sln --configuration Release

# Frontend, with Node 22. Without --run the tests keep watching for changes.
(cd frontend && npm ci && npm run build && npm test -- --run && npm run lint)

# Pi and kiosk scripts, using mocks
for t in deploy-pi verify-pi pi-session migrate-pi kiosk; do bash "tests/$t.sh" || break; done
python3 -B tests/verify-kiosk.py
```

For visual changes, follow `tests/visual/README.md`.

## More detail

See `docs/raspberry-pi-deployment.md`, `docs/kiosk.md`,
`docs/emulator-scenarios.md` and `docs/release-checks.md`.
