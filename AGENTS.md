# Working on OBD2 Dashboard

These instructions apply throughout the repository. Start with `git status -sb`
and preserve unrelated local edits. When resuming a bench session, read
`docs/remaining-work.md` if present. Keep that local handoff out of Git.

## Protect the running dashboard

- **Get approval for each merge to `main`, reboot or dashboard interruption.**
  Every push to `main`, including documentation changes, triggers the
  [Pi deployment workflow](.github/workflows/deploy-local.yml). Work on a
  branch and open a PR. Never run PR code on the self-hosted Pi runner.
- For Pi checks, use the workflow's read-only `inspect`, `kiosk-status` or
  `verify-kiosk` operations. Specify the operation explicitly. The default
  is `deploy`. Run `verify-kiosk` after a deployment or refresh.
- Leave kiosk autostart enabled and `OBD_MODE=emulator` unless the user asks
  for a change. Applying emulator settings affects every connected dashboard.
  Use an isolated local instance for fault injection and recovery tests.
- Keep credentials, VINs, private addresses, serial numbers, personal photos
  and session links out of this public repository, issues and PRs. Omit AI
  credit lines from commits and PRs.

## Trace a change

- Follow telemetry from [backend services](backend/src/Services) through
  [the WebSocket endpoint](backend/src/Program.cs) to
  [the React hook](frontend/src/hooks/useWebSocket.ts). Check both ends when
  changing field names, units or missing readings. See the
  [telemetry guide](docs/telemetry.md) and
  [coding conventions](.github/copilot-instructions.md).
- Keep simulation controls disabled in vehicle mode. Treat
  [warning thresholds](docs/mustang-warnings.md) as fixtures until verified
  against the installed vehicle. Distinguish simulated results from physical
  Pi, display and vehicle observations.
- For launcher changes, see [kiosk recovery](docs/kiosk.md). Updating
  `kiosk.sh` or `kiosk-unit.py` requires an approved `refresh-kiosk` to
  update the installed launcher. Check fullscreen placement on the 1920×720
  Wisecoco. For GPIO work, follow the [bench guide](docs/ignition-bench.md).

## Validate the affected areas

Run from the repository root. Use [.NET 8 and Node 22 as in CI](.github/workflows/ci.yml).

- Backend — `dotnet test obd2dashboard.sln --configuration Release`
- Frontend — `(cd frontend && npm ci && npm run build && npm test -- --run && npm run lint)`
- Visual changes — follow the [Chromium test guide](tests/visual/README.md).
- Telemetry — after the Release build, run `python3 tests/telemetry.py` on
  Linux with `websockets==15.0.1`. For driving scenarios, run
  `python3 tests/scenario_endurance.py` in the same environment.
- Pi scripts — run the matching mock tests under `tests/`. For kiosk changes,
  run `bash tests/kiosk.sh` and `python3 -B tests/verify-kiosk.py`.

Check the staged diff with `git diff --cached --check`. In the PR, list what
passed, what remains untested and any hardware or operator involvement needed.
