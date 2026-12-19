# Dashboard scenario replay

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

## Chromium replay at 2560×1440

The [combined warning screenshot](images/simulated-alerts.png) and
[time-compressed replay](images/scenarios.gif) show the simulated cluster
in Chromium. The replay samples one frame per checkpoint, including both
stale states and recoveries. Check motion and contrast separately on the
physical display.
