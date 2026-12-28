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
| All eight scenarios | A 241-second loop with continuous speed at route boundaries, from a cold start through shutdown and restart |
| Cold start | Cranking voltage and RPM, fast idle and accelerated warm-up |
| City driving and traffic jam | Stops, shifting, creeping and temperature changes |
| Highway cruise and passing | Sixth gear, kickdown, acceleration and return to cruise |
| Hard acceleration | Drive stays selected through gears 1–6 |
| Parking | P, R, N, D and back to P |
| Shutdown and restart | OFF dims the dashboard, blanks after 15 seconds, then ACC, START and RUN restore it. For cancellation, apply manual OFF and then ACC before expiry. |

## Try a transmission warning

1. Choose **Manual controls**, select D and gear 6, and set speed to 65 mph.
   Open **Engine, transmission and fuel rate** and set transmission temperature to 247°F.
2. Open **Alert limits and severity** and set the transmission critical limit to
   240°F. Leave the warning at 225°F. Under **Diagnostic trouble codes** enter
   `P0729, P0301`. These are injected examples.
3. Open **Local presets**, name the draft and save it. Loading a preset changes
   only the form. Select **Apply changes** to send the settings to all clients.
4. The dashboard should show a critical temperature warning. Select the count
   to review the two advisory codes alongside it. Enable **Transmission sensor
   fault** and apply again. The temperature disappears and the sensor warning
   replaces the temperature alarm.
5. Select **Reset to serial** to restore the normal feed. Saved presets stay in
   this browser's local storage until removed or the storage is cleared.

## Drivetrain and playback

Open **Drivetrain** to enter rear axle ratio and rear tire diameter in inches.
The initial 3.31 axle and 27-inch diameter are placeholders. They affect scenarios,
while manual mode lets you set speed and RPM independently. The model uses the
[2016 F-150 six-speed ratios](https://media.ford.com/content/dam/fordmedia/North%20America/US/product/2016/2016-ford%20-f-150-tech-specs.pdf#page=1)
([specification mirror](https://www.scribd.com/document/394205761/2016-Ford-f-150-Tech-Specs)).
First through sixth use 4.17, 2.34, 1.52, 1.14, 0.86 and 0.69. Reverse uses 3.40.
Locked RPM is mph × 1056 × axle ratio × gear ratio divided by tire circumference
in inches. The model approximates unlocked slip, kickdown and engine braking.
During a scheduled shift, turbine speed blends between ratios for 0.55 seconds.
When speed, RPM and load permit, the converter clutch then engages over
0.65 seconds. Watch the converter unlock during passing and lock again in cruise.

During the first second of a cold start, voltage dips while oil pressure builds.
Charging voltage recovers as idle flares and then settles. The 60-second
warm-up compresses time. Cylinder head temperature responds first, followed
by engine oil and transmission fluid. Temperatures carry through all eight
phases of the combined drive and reset at the next cold start. These timings
and temperatures are illustrative and do not reproduce the installed PCM tune.

Driving scenarios integrate the fuel rate over playback time. The example tank
starts at 65% of 16 US gallons and estimates range at 21.25 mpg. Fuel use continues
across loops. Manual fuel rate and level are independent test values.

Change playback speed (0.25–4×), pause or resume, then apply. Changing only
playback speed or pause preserves the current position. Other submissions restart
the route. At 4× the combined sequence takes about one minute. At 0.25× the
15-minute real-time expiry arrives before a complete loop. Pausing freezes
scenario and fault progression while fresh frames continue. The shutdown
scenario uses playback time. Manual OFF retains a 15-second wall-clock timer.

## Warnings and fault injection

The panel's **test limits are synthetic**. They have no effect on live vehicle
readings. The first crossed warning or critical boundary applies inclusively.
Critical messages take precedence, then warnings, then advisory codes. An override
changes the severity of existing alerts for display tests. Select **Automatic**
to restore the calculated priorities.

| Reading | Warning | Critical |
| --- | ---: | ---: |
| Coolant | ≥110°C | ≥115°C |
| Oil temperature | ≥255°F | ≥280°F |
| Cylinder head | ≥240°F | ≥260°F |
| Transmission fluid | ≥225°F | ≥250°F |
| Oil pressure | ≤15 psi | ≤7 psi |
| Module voltage | ≤12 V | ≤11 V |
| Converter slip | ≥800 RPM | ≥1,500 RPM |
| Engine speed | ≥6,500 RPM | ≥7,200 RPM |
| Fuel | ≤10% | ≤3% |
| Remaining range | ≤35 mi | ≤10 mi |

The backend evaluates these limits before metric display conversion. Oil pressure,
module voltage, overspeed and converter slip checks require RUN and positive RPM.
Scenario slip checks ignore normal launches below 10 mph unless a slip fault is
selected. Manual slip tests work at any speed. The separate incorrect-ratio fault
injects a code for the engaged forward gear. It does not change the selector.

Temperature, low oil pressure, converter slip and charging faults ramp over 12
playback seconds. A stall sets RPM, oil pressure and fuel flow to zero. Missing
readings suppress their numerical warnings. Hiding fuel also removes estimated
range. Intermittent coolant alternates every three playback seconds. Signal loss
silences the socket until cleared or expired, so the dashboard should clear readings
and alerts after three real seconds. Reset or remove the fault and apply to resume.

Controlled frames bypass PID decoding. They cannot operate GPIO, shut down the Pi,
modify a vehicle or validate Mustang behavior. See the [powertrain warning reference](mustang-warnings.md)
before planning live alerts.

The API requires the explicit simulated source, virtual adapter path and controls flag
in the emulator Compose file. Vehicle mode has no control endpoint. The server checks
the browser origin for JSON writes. There is no user login. Anyone with network access
to the emulator can change the simulation. Keep it off untrusted networks.

## Endurance check

### Automated local drive

On Linux with .NET 8, Python 3.10+ and websockets 15.0.1, run from the repository root.

```bash
dotnet build backend/ObdDashboard.csproj -c Release
python3 tests/scenario_endurance.py
```

The test starts a temporary backend on a random loopback port and drives three
complete 241-second sequences at 4× in about three minutes. It checks phase
order, speed and RPM bounds, decreasing fuel, advancing timestamps, unexpected
alerts and gaps of three seconds or longer. It prints a summary and stops its
own backend. It never sends commands to the Pi.

### Pi and LAN monitoring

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
