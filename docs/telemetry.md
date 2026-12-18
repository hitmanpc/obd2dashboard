# Dashboard telemetry

Open the browser's Network panel and inspect WebSocket messages on `/ws`.
Each message replaces the previous snapshot. A missing field means the reading
is unavailable. A string containing zero is a valid measurement.

```json
{"timestamp":"2026-12-18T05:58:12.3922084Z","SpeedUnit":"km/h","Source":"simulated","RPM":"740","Speed":"28","Throttle":"100.0","CoolantTemp":"83"}
```

`Source` describes the configured serial connection. The default emulator
path `/virtual/usb1` gives `simulated`. Other paths default to `live`. Set
`OBD_SOURCE=simulated` for a custom emulator path. The dashboard shows
**Source unknown** for readings without a recognized source and **Unavailable**
when no instrument has a valid value.

The browser clears readings and shows **Stale** on disconnect after receiving
data or after three seconds without a fresh snapshot. It uses elapsed time
on the browser and ignores repeated or older timestamps on the same connection.
Legacy frames without timestamps use arrival time.

## Sources and units

The [PID configuration](../backend/src/Configuration/ObdPidConfiguration.cs)
enables four Mode 01 requests by default. A and B are the first and second
payload bytes.

| Field | Request | Value |
| --- | --- | --- |
| `RPM` | `010C` | (256 × A + B) / 4, rounded to whole rpm |
| `Speed` | `010D` | A in km/h, or A / 1.609344 rounded to one decimal in mph |
| `Throttle` | `0111` | A × 100 / 255 percent, available in the stream |
| `CoolantTemp` | `0105` | A − 40 in °C. The dashboard converts to °F for its 100–260 °F bar. |

Each socket starts in mph. Send `toggle_speed_unit` to switch that socket.
The response pairs `Speed` with its `SpeedUnit`. Temperature units stay fixed.

The following instruments have no configured backend source. The dashboard
accepts these fields for replay and otherwise leaves the readings unavailable.

| Field | Expected input |
| --- | --- |
| `Gear`, `GearSelector`, `DriveMode` | Gear, selector position (P/R/N/D/S) and drive mode are independent. Only `S+` enables the sport badge. |
| `TransTemp`, `EngineTemp` | °F for each instrument, separate from coolant |
| `OilPressure` | PSI. Oil temperature cannot supply pressure. |
| `FuelLevel` | 0–100 percent |
| `Odometer`, `RangeToEmpty` | Miles for mph frames, kilometers for km/h frames. The sender supplies converted distances. |

## Discovery and recovery

On initialization the backend sends `0100` to discover support for PIDs
01–20 hex. It combines the masks returned by different ECUs. If the mask is
missing or invalid, it tries the enabled commands individually. Each reply
must match the requested mode, PID and payload length on a single line.

RPM and speed are polled every cycle when supported. With fast readings
enabled, the backend rotates one optional request at most every 500 ms.
It discards a failed optional reading immediately and expires cached values
after three seconds. Two consecutive missing prompts or a serial I/O failure
trigger a port reopen and another discovery pass. Clients can remain connected.

## Repeatable checks

From the repository root run `dotnet test obd2dashboard.sln -c Release` for
the parser and polling tests. Run `npm test -- --watchAll=false` in `frontend`
for dashboard tests.

With the development Compose stack running, open two dashboard tabs and
switch just one to km/h. Confirm both report **Simulated**. Run
`docker compose stop obd_emulator` and check that values clear in both tabs.
Run `docker compose start obd_emulator` and verify newer timestamps, matching
RPM and independent speed units return without reloading either tab.
