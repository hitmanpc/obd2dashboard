# Dashboard telemetry

See the [Gen 2 Coyote and F-150 6R80 warning reference](mustang-warnings.md) for driver alerts and calibration checks.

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
enables six Mode 01 requests by default. A and B are the first and second
payload bytes.

| Field | Request | Value |
| --- | --- | --- |
| `RPM` | `010C` | (256 × A + B) / 4, rounded to whole rpm |
| `Speed` | `010D` | A in km/h, or A / 1.609344 rounded to one decimal in mph |
| `Throttle` | `0111` | A × 100 / 255 percent, available in the stream |
| `CoolantTemp` | `0105` | A − 40 in °C. The dashboard converts to °F for its numeric readout and 100–260 °F bar. |
| `FuelLevel` | `012F` | A × 100 / 255 percent. The display rounds to a whole percent. |
| `ModuleVoltage` | `0142` | (256 × A + B) / 1000 V at the control module, displayed to two decimals. |

Sockets start in mph unless the client requests `/ws?unit=km%2Fh`.
Send `toggle_speed_unit` to switch only that socket. The dashboard remembers
the confirmed unit for reconnects and saves it in browser storage when
available. Private profiles and other origins have separate settings.
The response pairs `Speed` with its `SpeedUnit`. Temperature units stay fixed.

The following instruments have no configured live adapter source. The dashboard
can display them during replay or [controlled emulation](emulator-scenarios.md).

| Field | Expected input |
| --- | --- |
| `Gear`, `GearSelector`, `DriveMode` | Gear, selector position (P/R/N/D/S) and drive mode are independent. Only `S+` enables the sport badge. |
| `TransTemp`, `EngineTemp` | °F for each instrument, separate from coolant |
| `OilPressure` | PSI. Oil temperature cannot supply pressure. |
| `Odometer`, `RangeToEmpty` | Miles for mph frames, kilometers for km/h frames. The sender supplies converted distances. |

Controlled, simulated frames carry `SimulationMode`. Automatic routes also report
`Scenario`, the current leg. The third auxiliary gauge uses `OilTemp` in these frames.
`OilTemp`, `HeadTemp` and `TransTemp` are independent Fahrenheit values. `ConverterSlip`
uses RPM, `ConverterLocked` uses 1 or 0 and `FuelRate` uses US gallons per hour.
`DiagnosticCodes` contains comma-separated examples. `DiagnosticCode` retains the first.
`SimulationAlerts` encodes a JSON array of severity and message pairs inside a string
to preserve the string-valued snapshot format. An empty array clears all controlled
alerts, including any legacy fixture thresholds. The frontend ignores simulated alerts
on live or stale data.

## Discovery and recovery

On initialization the backend sends `0100` to discover support for PIDs
01–20 hex. It combines the masks returned by different ECUs. The low bit
of each mask indicates whether to request the next block (0120 and 0140).
If the first mask is missing or invalid, the backend tries enabled base
commands individually. Fuel and voltage require explicit support. Each reply
must match the requested mode, PID and payload length on a single line.

RPM and speed are polled every cycle when supported. With fast readings
enabled, the backend rotates one optional request at a time. With up to
two optional readings the cooldown is 500 ms, dropping to 333 ms for three
and 250 ms for four.
It discards a failed optional reading immediately and expires cached values
after three seconds. Two consecutive missing prompts or a serial I/O failure
trigger a port reopen and another discovery pass. Clients can remain connected.

## Vehicle validation still required

Record the vehicle, adapter, protocol, support masks, raw replies and
independent readings on the linked issues. Emulator results establish the
software behavior only.

| Issue | Compare on the target vehicle | If unavailable |
| --- | --- | --- |
| [#13](https://github.com/hitmanpc/obd2dashboard/issues/13) | Check 012F against the fuel gauge at known levels. | Leave the gauge blank with a dash. A separate calibrated tank sender would need its own input. No low-fuel alerts are generated. |
| [#14](https://github.com/hitmanpc/obd2dashboard/issues/14) | Compare ECU volts with a reference battery measurement under matching conditions. | Leave ECU volts unavailable. Adapter supply voltage and a separately wired battery monitor are distinct candidate inputs. The dashboard makes no state-of-charge estimate. |
| [#15](https://github.com/hitmanpc/obd2dashboard/issues/15) | Compare 0105 with a diagnostic tool in matching units during warm-up. | Clear the temperature and bar. |
| [#16](https://github.com/hitmanpc/obd2dashboard/issues/16) | Verify the 6R80 selector signal and each supported position independently of the engaged gear. | Keep all PRNDS letters unselected. There is no verified selector PID for this build yet. |

## Repeatable checks

From the repository root run `dotnet test obd2dashboard.sln -c Release` for
the parser and polling tests. Run `npm test -- --watchAll=false` in `frontend`
for dashboard tests.

On Linux, after the Release build, run the scripted serial test with a
temporary Python environment. It exercises discovery, cold and hot coolant,
fuel levels, missing voltage and fuel, and reconnection on one WebSocket.

```bash
venv=$(mktemp -d)
python3 -m venv "$venv"
"$venv/bin/pip" install websockets==15.0.1
"$venv/bin/python" tests/telemetry.py
```

With the development Compose stack running, open two dashboard tabs and
switch just one to km/h. Confirm both report **Simulated**. Run
`docker compose stop obd_emulator` and check that values clear in both tabs.
Run `docker compose start obd_emulator` and verify newer timestamps, matching
RPM and independent speed units return without reloading either tab.

Try the [dashboard scenario replay](emulator-scenarios.md) for simulated selector changes, warning boundaries, missing signals and interruption recovery.

### Monitor a running emulator

Confirm the deployment is in emulator mode before connecting. Use the Python
environment above with Python 3.10+ on a LAN client. Replace the hostname
with the dashboard host. This example observes the Nginx proxy for 30 minutes.

```bash
"$venv/bin/python" tests/soak.py ws://donpi.local:3000/ws --seconds 1800 > soak.json
```

The probe opens a default mph socket, sends WebSocket pings and leaves other
clients' units alone. It rejects non-simulated snapshots. It reports median,
95th percentile and maximum times in milliseconds for both ping round trips
and intervals between fresh speed/RPM pairs. Both measurements use the
client's monotonic clock. Neither measures sensor-to-screen latency.

A successful run requires at least two valid pairs, a pong, no missed pongs,
no missing or repeated samples and no connection errors or gaps of three
seconds or longer. Startup and trailing silence count toward the gap check.
A dropped connection triggers a retry after one second and still fails the
run. Exit code 1 indicates a failed check. Malformed data stops the probe
immediately. CI exercises the observer on loopback with synthetic frames.

For resource comparisons, run the read-only `verify-kiosk` operation before,
during and after the probe. Record the checkout, image IDs, container start
times, connected clients and CPU and memory samples. If Docker reports
`0B / 0B`, use the [summed process RSS estimate](kiosk.md#read-only-checks-after-startup).
Compare the same workload over multiple runs before attributing a change to
a memory leak.
