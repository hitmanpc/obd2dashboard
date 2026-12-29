# Hardware procedures

- Identify the setup and operating mode in each procedure. Use the
  [deployment guide](raspberry-pi-deployment.md) for Compose selection,
  device mapping and rollback. Keep emulator examples free of USB mappings.
- Separate read-only observations from actions that interrupt the display
  or change startup settings. After an approved reboot, document the
  [kiosk check](kiosk.md) before any manual start or refresh. Distinguish
  fullscreen geometry from a person's confirmation of moving gauges on the
  1920×720 Wisecoco.
- Keep the [ignition demo and isolated bench switch](ignition-bench.md)
  separate from vehicle power wiring. A simulated blank screen establishes
  display behavior only. Leave real shutdown and relay behavior unverified
  until physically tested.
- For vehicle results, record the signal source, units, reference instrument,
  test conditions and observed difference. HTTP readiness and `Source=live`
  alone cannot establish adapter communication. Refer to [telemetry](telemetry.md)
  and [warning validation](mustang-warnings.md) before describing live support.
