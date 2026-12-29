# Emulator

Choose the layer that exercises the behavior under test.

- **Serial adapter.** [start.sh](start.sh) runs the ELM327 emulator on TCP
  port 35000 inside its container. The [backend development image](../backend/Dockerfile)
  bridges it to `/virtual/usb1` with socat. Keep USB devices out of the
  [emulator stack](../docker-compose.emulator.yml). Check shell changes with
  `bash -n emulator/start.sh` from the repository root. The [adapter restart
  test](../tests/emulator-recovery.py) interrupts a disposable CI stack.
- **Dashboard replay.** [replay.py](replay.py) serves loopback WebSocket
  fixtures on port 8000 and bypasses serial polling. Preserve unit changes,
  missing fields, stalls and disconnects. From the repository root with
  `websockets==15.0.1`, run
  `python3 -m unittest discover -s tests -p test_replay.py`.
- **Interactive controls.** [Driving routes](../backend/src/Services/DrivingScenarios.cs)
  and [fault injection](../backend/src/Services/Simulation.cs) run in the
  backend. Exercise them on a [local stack](../docs/emulator-scenarios.md).
  Applying settings changes every connected dashboard.
