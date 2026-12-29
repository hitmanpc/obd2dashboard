# Backend

- Edit the .NET 8 application under `src/`. The [Docker build](Dockerfile)
  copies this tree. Keep protocol parsing in `Communication/`, PID definitions
  in `Configuration/` and runtime behavior in `Services/` under that tree.
- Preserve the single in-flight poll shared by `ObdService` subscribers.
  Route adapter exchanges through `AtCommandManager` so the serial lock,
  100 ms spacing, bounded reads and `>` prompt handling stay together.
- On `/ws`, send complete [snapshots](../docs/telemetry.md) with string
  readings. Omit unavailable values and retain valid zeros. Keep unit
  conversion per socket and send `Speed` with its matching `SpeedUnit`.
- Keep `/api/simulation` behind `Simulation.Enabled` and preserve the POST
  origin check. Vehicle mode must return 404. Test playback with an injected
  clock so pausing, expiry and multiple subscribers remain deterministic.
- Add xUnit cases in [tests/backend](../tests/backend). From the repository
  root run `dotnet test obd2dashboard.sln --configuration Release`. Include
  [serial recovery](../tests/telemetry.py) for adapter changes and
  [scenario endurance](../tests/scenario_endurance.py) for automatic routes.
