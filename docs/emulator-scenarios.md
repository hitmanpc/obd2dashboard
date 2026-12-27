# Emulator controls

Start the [emulator stack](../docker-compose.emulator.yml) on a trusted bench network.
For an isolated local checkout with ports 3000 and 8000 free, run
`docker compose -f docker-compose.emulator.yml up --build --wait`.
Open [the dashboard](http://localhost:3000/) and [Emulator controls](http://localhost:3000/emulator.html)
in separate tabs. On a phone use the dashboard host instead of localhost, for example
`http://donpi.local:3000/emulator.html`.

Opening the controls only reads settings. Choose a mode and select **Apply changes**.
The last applied settings affect every connected dashboard. **Reset to serial** resumes
the ELM327 emulator. Active settings expire 15 minutes after the last apply, even if
the controlling tab closes. Restarting the backend also clears them. Each browser keeps
its speed units and its own night preference (crescent icon, bottom left). An incognito
session can lose its night preference when closed.

| Mode | What to check |
| --- | --- |
| Manual controls | Set mph, RPM, throttle, fuel, coolant in °C, module voltage, selector, gear and ignition independently. Throttle is available on the socket. Select D or S for numeric gears. |
| Cold start | Cranking voltage and RPM, fast idle and accelerated warm-up |
| City driving and traffic jam | Stops, shifting, creeping and temperature changes |
| Highway cruise and passing | Sixth gear, kickdown, acceleration and return to cruise |
| Hard acceleration | Drive stays selected through gears 1–6 |
| Parking | P, R, N, D and back to P |
| Shutdown and restart | OFF dims the dashboard, blanks after 15 seconds, then ACC, START and RUN restore it. For cancellation, apply manual OFF and then ACC before expiry. |

Scenarios loop with illustrative ratios and timing. Combine low fuel, overheating,
charging failure and P0301 to test banner fit. Stall drops RPM to zero. Missing
speed or coolant removes that reading. Intermittent coolant alternates every three
seconds. Signal loss silences the socket until reset or expiry, so readings and
warnings should clear after three seconds. Remove faults and apply to resume.
These are display fixtures. They bypass PID decoding and cannot operate GPIO, shut
down the Pi, modify a vehicle or validate Mustang behavior.

The API requires the explicit simulated source, virtual adapter path and controls flag
in the emulator Compose file. Vehicle mode has no control endpoint. The server checks
the browser origin for JSON writes. There is no user login. Anyone with network access
to the emulator can change the simulation. Keep it off untrusted networks.

## Endurance check

Reset to serial and leave the controls idle. With Python 3.10+ and websockets 15.0.1
in the active environment, start these together on the Pi and a LAN computer.
Use distinct output files. The Pi command expects the deployed emulator checkout.

```bash
# Pi
bash tests/bench-soak.sh 7200 300 > loopback.json 2> pi-resources.log
# LAN
python3 tests/soak.py ws://donpi.local:3000/ws --seconds 7200 > lan.json
```

Compare both [summaries](telemetry.md#monitor-a-running-emulator) and the Pi
snapshots of CPU, memory, container start times and HTTP probes. Where available,
`vcgencmd` also records temperature and throttle flags. Review those separately.
Run `verify-kiosk` before and after to compare Chromium PIDs. Record physical
display continuity separately. No recovery action runs automatically.

## Dashboard scenario replay

For a physical screen check, use the [one-minute kiosk gauge test](kiosk.md#run-the-one-minute-gauge-test)
without replacing the backend. It includes a 100% fuel fixture. The separate
WebSocket replay below also exercises deliberate stalls and disconnections.

Run this on a development machine with Python 3.10+ and port 8000 free.
The simulator replaces the development WebSocket backend for this session.
It binds only to IPv4 loopback and sends simulated snapshots. It bypasses
ELM327, serial discovery and PID decoding. For those checks see the
[serial test](telemetry.md#repeatable-checks). Leave the Pi stack running.

From the repository root, use a temporary environment.

```bash
venv=$(mktemp -d)
python3 -m venv "$venv"
"$venv/bin/pip" install websockets==15.0.1
"$venv/bin/python" -m unittest discover -s tests -p test_replay.py
"$venv/bin/python" emulator/replay.py
```

In another terminal run `cd frontend && npm ci && npm start`, then visit
[the development dashboard](http://127.0.0.1:3000/). Each WebSocket starts
a separate cycle. Reload to restart. Change speed units in one tab and
check the other tab stays unchanged. Speed, range and odometer convert
together. Stop both processes with Ctrl+C.

| Approximate seconds | Expected dashboard behavior |
| --- | --- |
| 0–6 | All instruments have values. Selector steps through P, R and N. |
| 6–18 | Selector stays D while the gear advances from 1 to 6. |
| 18–20 | S with fourth gear and S+ badge. |
| 20–22 | 11% fuel and 109 °C coolant, no warning. |
| 22–26 | 10% fuel only, then 110 °C coolant only. |
| 26–28 | Empty tank, 115 °C coolant and P0301 together. |
| 28–32 | Only RPM remains, then all instruments disappear. All alerts clear immediately. |
| 32–39 | Combined alerts return. Five seconds of silence with the socket open should clear readings and alerts after three seconds. |
| 39–43 | Park returns with fresh values, then combined alerts return. |
| 43–46 | Socket closes. Readings and alerts clear immediately. Automatic reconnection starts the next cycle in Park. |

These thresholds and all replay-only fields are synthetic test inputs.
They do not establish vehicle limits, sensor support or a 6R80 PID.

### Chromium replay at 2560×1440

The [combined warning screenshot](images/simulated-alerts.png) and
[time-compressed replay](images/scenarios.gif) show the simulated cluster
in Chromium. The replay samples one frame per checkpoint, including both
stale states and recoveries. Check motion and contrast separately on the
physical display.
