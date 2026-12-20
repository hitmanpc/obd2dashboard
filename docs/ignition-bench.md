# Ignition bench switch

This optional monitor reads an isolated, unpowered switch for the local
emulator. It cannot turn off Linux, switch power or control relays. The
countdown runs in the dashboard while the ignition test is open. A
two-position switch represents power requested (ACC, RUN or START) or
OFF. Use the on-screen keys to test the individual positions.

## Try it without hardware

After deployment, select `start-ignition-demo` in the manual Pi workflow
on main. It starts the user service and checks two switch transitions.
Choose `stop-ignition-demo` to stop it. The service stays off after reboot.
These workflow operations never request GPIO mode.

### Alternative local setup

After installing the dashboard revision that includes **Use bench switch**,
run the following from the Pi desktop as the kiosk user. The example
assumes the existing checkout at `~/Documents/obd2dashboard`.

```bash
cd "$HOME/Documents/obd2dashboard"
mkdir -p "$HOME/.config/systemd/user"
install -m 644 ignition-bench.service "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user start ignition-bench.service
```

The service starts in demo mode and alternates every ten seconds.
It binds to 127.0.0.1:3082. It does not start automatically at login.

1. Open **Kiosk settings → Run ignition test** with simulated data.
2. Set the delay to five seconds, then choose **Use bench switch**.
3. Allow one cycle. OFF should dim the dashboard, then hide the gauges.
   ON should bring them back. The controls stay visible.
4. Choose **Use on-screen keys**, set 15 seconds and select **Use bench
   switch** again. ON should cancel the countdown before expiry.
5. **End test** closes the simulation. Stop the demo before using GPIO.

```bash
systemctl --user stop ignition-bench.service
```

## Connect the bench switch

Use a plain maintained ON/OFF switch with two isolated contacts. No
breadboard is needed if your leads fit both ends. A three-terminal slide
switch can use common and one switched terminal. Confirm the contacts
with the switch disconnected. Use `pinout` on the Pi to identify the
header and check that GPIO17 is free. Shut the Pi down normally and
disconnect power before changing wires.

```text
Pi 5 physical pin 11 (BCM GPIO17) ─── o/ o ─── physical pin 9 (GND)
                                     switch
```

Use only these two connections. Keep vehicle wiring, relays, converters
and external voltages completely disconnected from the GPIO test circuit.
The input uses an internal pull-up. A closed contact reads ON and an open
contact reads OFF. A broken lead also reads OFF. See the
[Raspberry Pi header and voltage limits](https://www.raspberrypi.com/documentation/computers/raspberry-pi.html)
and [GPIO Zero button wiring](https://gpiozero.readthedocs.io/en/stable/api_input.html#button).

## Test the physical input

Restore normal bench power. On Raspberry Pi OS, check for GPIO Zero
with `python3 -c 'import gpiozero'`. If missing, follow the
[GPIO Zero installation guide](https://gpiozero.readthedocs.io/en/stable/installing.html).
Start the physical monitor explicitly in a Pi terminal or SSH session.

```bash
cd "$HOME/Documents/obd2dashboard"
python3 ignition_bench.py --gpio
```

Keep the terminal open. Check that ON and OFF appear in the terminal
as the switch changes, then repeat the screen checks with the physical
switch. Test both early cancellation and restoration after expiry.
The monitor filters contact changes shorter than 80 ms and the dashboard
polls every 250 ms. Hold each position for at least one second.

Press Ctrl+C in the terminal to stop the monitor. If it stops during
the test, expect **Bench switch unavailable** and a return to on-screen
controls. Stale telemetry ends the test. No power is removed in either case.
