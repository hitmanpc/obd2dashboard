---
name: emulator-validation
description: Validate the local simulated ELM327, dashboard telemetry, fault recovery or driving endurance without changing a running Pi.
---

From the repository root, check prerequisites with
`bash scripts/check-environment.sh backend python`. Choose checks by fault domain.

- Run `dotnet test obd2dashboard.sln -c Release` for decoding, drivetrain and
  warning transitions. This builds the backend used by both Python drives.
- On Linux, use `python3 tests/telemetry.py` for serial loss and recovery on a
  virtual adapter. Use `python3 tests/scenario_endurance.py` for three local
  4× loops. Record the frame count, maximum gap and final fuel level.
- For browser fault injection follow `docs/emulator-scenarios.md` on a disposable
  local instance. Exercise combined alerts, a missing sensor and recovery.
  Reset to serial even after failure. Applying changes affects all clients.
- Reserve `tests/emulator-recovery.py` for the isolated Compose project defined
  by the CI emulator job. It stops an adapter. Use `tests/soak.py` for passive
  observation of an existing emulator.

Separate synthetic playback, serial polling and physical measurements in the report.
