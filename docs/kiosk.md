# Raspberry Pi dashboard kiosk

Use Raspberry Pi OS **with Desktop**, a local display, Chromium, Bash,
curl and flock (util-linux). The launcher targets labwc with LXSession XDG
autostart on Wayland, or LXSession on X11. It opens the same port 3000
dashboard in emulator and vehicle modes. It never chooses the data source.

## Use the Pi as a desktop between emulator tests

Choose an operation in [Deploy to Raspberry Pi (Self-Hosted)](https://github.com/hitmanpc/obd2dashboard/actions/workflows/deploy-local.yml)
on main. These three operations require an existing emulator installation.
They refuse vehicle mode and a running legacy test stack.

| Operation | When to use it | End state |
| --- | --- | --- |
| `desktop` | End an attended session or opt into desktop use | Removes only the managed kiosk files, waits for its supervisor and stops the three emulator services. |
| `test-emulator` | Run a one-shot test from desktop mode with a logged-in physical display | Deploys current main, checks telemetry, health and kiosk traffic, then returns to desktop on success or ordinary failure. |
| `resume-emulator` | Start an attended session from desktop mode | Performs the same checks and leaves the kiosk and stack enabled across reboot. Choose `desktop` when finished. |

Desktop mode preserves the regular browser, login settings, speed preference,
Compose containers, migration backup and emulator configuration. The dashboard
is offline on the LAN. A marker at
`${XDG_STATE_HOME:-~/.local/state}/obd2dashboard/desktop` prevents pushes and
the self-hosted `deploy` operation from starting the stack. A successful
`resume-emulator` clears the marker and re-enables automatic deployments.
Direct shell and SSH deployments bypass this workflow guard.

After a power loss or forced cancellation during a temporary test, select
`desktop` again to complete cleanup. For boot testing, use `resume-emulator`
before the reboot and `verify-kiosk` afterwards, before manual intervention.

### Test ignition positions

With fresh simulated data on the local kiosk, open the gear and choose
**Run ignition test**. Stop any gauge test first. The simulator changes
only the display. It leaves the Pi, power supplies and data feed running.

1. Select **ACC**, **RUN**, **START** and **RUN**. The cluster should stay on.
2. Choose a delay (5, 15, 30 or 60 seconds). **OFF** dims the cluster and
   begins the countdown. Select **ACC** before expiry to cancel it.
3. Select **OFF** again and let the timer expire. The cluster goes black
   while the controls stay visible. **ACC**, **RUN** or **START** restores it.
4. Choose **End test** or press Escape. The next test starts in RUN with
   a 15-second delay. Loss of fresh simulated data also ends the test.

See the [bench switch guide](ignition-bench.md) for the optional automatic demo and dry-contact input.

### Run the one-minute gauge test

On the Wisecoco, move the mouse or tap, open the gear and choose
**Run gauge test**. This requires fresh simulated speed and RPM on the
local kiosk. The status changes to **Gauge test**. The preview replaces
the displayed snapshot on this screen only. The serial emulator, backend
and other browsers continue normally. The speed toggle still changes the
kiosk's saved unit.

| Seconds | Look for |
| --- | --- |
| 0–12 | Full fuel in Park, then Reverse and Neutral |
| 12–36 | D stays selected through gears 1–6, with changing auxiliary gauges |
| 36–40 | S, fourth gear and the S+ badge |
| 40–44 | 11% fuel and 109 °C coolant without warnings |
| 44–52 | Low fuel at 10%, then high coolant at 110 °C |
| 52–56 | Empty fuel, 115 °C coolant and P0301 together |
| 56–60 | Only 800 RPM remains. All warnings and missing values clear. |

Open the gear and select **Stop gauge test** to finish early. After one
minute the latest emulator snapshot returns automatically. A disconnect,
stale data, missing speed or RPM, reload or switch away from simulated
data cancels the test. Verify the ordinary **Simulated** state before
measuring recovery. These fixtures cannot validate real 6R80 data,
vehicle thresholds or fault-code support.

### Show the desktop temporarily

On the Pi’s X11 desktop, open the gear and choose **Show desktop**.
The helper minimizes only the active dashboard kiosk. Other applications
stay where they are. The emulator and LAN dashboard keep running, and
kiosk autostart stays enabled. Press **Alt+Tab** to select Chromium or
select its taskbar entry to return. Restore it before running
`verify-kiosk`, which requires a visible fullscreen window.

This option needs fresh simulated data, the updated local helper, xprop
and an X11 window manager. It is hidden on Wayland and older launchers.
Use `refresh-kiosk` after deploying to update the installed helper. If
minimizing fails, bring the kiosk into focus and try again. The helper
never substitutes the shutdown operation.

### Exit from the physical kiosk

With fresh simulated telemetry at `http://127.0.0.1:3000/?kiosk=1`, move
the mouse or tap the screen. The pointer and gear button appear for five
seconds. Select the gear and confirm **Exit to desktop**. Cancel or Escape
returns to the dashboard. **Ctrl+Alt+D** opens the same confirmation if the
desktop environment forwards the shortcut to Chromium.

This runs the existing `desktop` operation through the loopback helper.
All LAN clients lose access when the emulator stops. Normal browser pages,
LAN dashboards and live or stale telemetry do not expose the control.
If the control is unavailable, select `desktop` in the workflow. Update
the permanent checkout and refresh older launchers to install the new helper.

On a Pi with an existing desktop directory, returning to desktop creates
**Start OBD2 Dashboard** (`obd2dashboard.desktop`). If the desktop asks
how to open it, choose **Execute**. The launcher runs in the background
without a terminal. Allow time for the build and health checks before
Chromium opens. It runs `resume-emulator` from the permanent checkout
and needs the same network and Docker access as a normal deployment.

If an older shortcut reports a missing `xterm`, run the `desktop` workflow
on main once. It upgrades the original generated shortcut and leaves
custom files and symbolic links alone. To remove the shortcut, delete
that desktop file.

## Enable for the desktop user

1. Verify that `http://127.0.0.1:3000/` works on the Pi. If you want
   hands-free startup, enable **Desktop Autologin** for the intended user
   in Raspberry Pi OS. Anyone with physical access will then have that
   user's desktop session. Keep an administrative path such as SSH available.
2. Run the following as that user, without sudo. The installer can run over
   SSH or on the Pi's self-hosted runner without a graphical session.

   ```bash
   cd ~/Documents/obd2dashboard
   bash kiosk.sh install
   bash kiosk.sh status
   ```

   If the Pi runner uses the desktop account, the **Deploy to Raspberry Pi**
   workflow on main also offers `install-kiosk`, `kiosk-status` and
   `uninstall-kiosk`. None of these operations redeploys the containers.

   Choose `start-kiosk` to launch the installed desktop entry now in the
   user's single physical Wayland or X11 session on seat0. XRDP sessions
   are excluded even if logind marks them local. It reuses an existing
   supervisor. Choose `verify-kiosk` to check the running browser without
   starting it, for example after the next boot. Both check the Chromium
   profile, kiosk flag, platform, URL and sustained loopback traffic. The
   check needs Python 3, iproute2, gio and the systemd user manager on
   Raspberry Pi OS Bookworm. It does not change login settings. Check the
   physical panel separately for fullscreen and blanking behavior. On X11
   the verifier also checks the window title, PID and fullscreen flag with
   xprop. Use `stop-kiosk-test` to stop the temporary launch service without
   changing desktop autostart or interrupting a kiosk started at login.

3. Log out and back in to start the kiosk. To test from a terminal inside
   an existing desktop session, run `bash kiosk.sh run`. The launcher waits
   for the local dashboard and restarts Chromium after it exits. The
   **Alt+F4** shortcut closes Chromium briefly and tests its recovery.

The installer creates a dedicated `~/.config/autostart/obd2dashboard.desktop`
entry and a copy of the launcher in `~/.local/lib/obd2dashboard/kiosk.sh`.
It leaves other autostart files, desktop power preferences and the user's
regular browser profile alone. Use `refresh-kiosk` on an active Pi desktop
to update and relaunch just this kiosk, or reinstall and log in again.
If systemd still has the previous kiosk service loaded after the supervisor
exits, the launcher retries once a second up to ten times. If the service
remains loaded, inspect its status with
`systemctl --user status obd2dashboard-kiosk.service` as the desktop user.
Once it has exited, use `start-kiosk` and then `verify-kiosk` to confirm recovery.

The kiosk uses an Incognito session in its own runtime directory for the
local dashboard. Chromium's [basic password store](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/linux/password_storage.md)
avoids a login keyring prompt and does not encrypt saved passwords. Never
use this kiosk for sign-ins. The launcher starts a Python 3 helper on loopback
port 3081 to keep the confirmed speed unit across private sessions and
accept confirmed emulator exit requests. Only
the local `?kiosk=1` page uses it. The helper accepts requests from the
dashboard origin and stores only `mph` or `km/h` in
`${XDG_STATE_HOME:-~/.local/state}/obd2dashboard/speed-unit`. Uninstall
retains this file. Other browser state clears when the private session ends.
Refresh older launchers to install the helper. If the helper is unavailable,
the dashboard still works with session storage and defaults to mph on a
fresh launch. Check `unit.log` beside the preference file for startup errors.

To verify persistence, select km/h, wait for a reading, then check the unit
after a WebSocket reconnect, a reload, a kiosk refresh and an agreed reboot
separately. Keep an independent LAN browser in mph throughout.
The launcher does not modify the desktop keyring or login settings.

Check `~/.local/state/obd2dashboard/browser.log` for
Chromium startup errors. A custom desktop must process XDG autostart entries.

Only the `?kiosk=1` URL hides the pointer and requests a
[screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API).
The wake lock cannot turn on a screen that is already asleep. On X11 the
launcher uses `xset` to wake it before opening the browser.
If the display still sleeps, check the desktop's screen blanking setting,
screen locker and monitor timer. The browser or OS can deny the request.
See the [Raspberry Pi kiosk guide](https://www.raspberrypi.com/tutorials/how-to-use-a-raspberry-pi-in-kiosk-mode/)
for desktop preparation.

## Verify and disable

- On the target Pi, confirm fullscreen startup with no browser controls or
  pointer. Leave it running past the normal blanking interval.
- Restart the browser and dashboard separately and check that readings
  recover. Check the source label each time.
- Shut down using the OS and wait for shutdown to finish before removing
  power. Restore power and confirm the desktop, containers and kiosk recover.
  Record these results on #36. Automated tests use a mock desktop.
- To stop the kiosk and remove its autostart entry, run
  `bash kiosk.sh uninstall` as the desktop user from SSH or another terminal.
  This retains the dedicated Chromium profile and leaves Docker running.
  Review desktop auto-login separately if you enabled it.

### Read-only checks after startup

Run `verify-kiosk` before starting or refreshing the browser. On X11 the
report includes the screen saver timeout and display power settings when
`xset` is available. Verification fails if X11 reports the monitor asleep
after the dashboard window is confirmed. These settings alone cannot establish that the display
stayed on. Observe it past the configured timeout. The helper check reads
the unit without changing it. Older launchers may report it unavailable.
After a successful kiosk check, the workflow checks the deployed checkout
and samples CPU and memory for the dashboard containers. Repeat after the
system has settled to distinguish startup from steady operation.

If Docker reports `0B / 0B`, the verifier also sums resident memory (RSS)
for each container's processes in KiB. This estimate can count shared pages
more than once and differs from Docker's container memory accounting.

## Capture HDMI modes with a blank screen

Run `install-wisecoco-test` on main in the Pi workflow to copy
`~/wisecoco-test.sh` without starting the kiosk or running the test.
The installer refuses to replace a different file or a symlink.

On the working monitor open a Pi desktop terminal and run
`bash ~/wisecoco-test.sh` without sudo. Have the Wisecoco powered and
set to HDMI. Press Enter with the original monitor connected. At the
switch prompt, connect the Wisecoco to the same Pi HDMI port within
30 seconds. Wait a full minute from the prompt before reconnecting
the original display. Keep the terminal open throughout.

The script saves a unique `~/wisecoco-test-XXXXXXXX.txt` report with
the baseline and two timed samples. Compare connector status, EDID byte
counts and hashes, and X11 modes (active `*`, preferred `+`). No display
settings change. These samples describe hot-plug behavior after login.
They cannot establish which mode was used earlier in boot.

## Wisecoco on either HDMI port with X11

With the panel connected to either micro-HDMI port, select
`configure-wisecoco` in the Pi workflow. It checks for the preferred
1920×720 at 59.55 Hz mode reported by this controller. Exactly one HDMI
output must match. A connected administration display keeps its resolution.
The panel goes to its right, or at 0,0 when alone. A disconnected HDMI
output that still occupies desktop space is switched off. It applies the layout now and installs a
separate per-user XDG login entry. No boot file edits are needed.

The login helper probes the outputs ten times at two-second intervals,
even after the first successful check. This gives it another chance to
enable the panel if desktop settings disable it during startup. It leaves
a matching layout alone. After updating the Pi checkout, run
`configure-wisecoco` again to replace the installed copy of the helper.

If the panel reports no signal, run `DISPLAY=:0 xrandr --query` over SSH
as the desktop user. A connected HDMI output with no active geometry
and a preferred 1920×720 mode marked `+` but no `*` is disabled. Run
`configure-wisecoco` to restore the layout, then check
`DISPLAY=:0 xrandr --listactivemonitors`. For a standalone panel expect
1920×720 at offset +0+0. If the output is disconnected, check panel power
and the HDMI cable first.

From desktop mode, run `resume-emulator`. At each browser launch the supervisor checks
the layout and supplies the panel coordinates to Chromium. With this option
enabled the X11 kiosk waits if the panel is missing or has the wrong mode.
Check `~/.local/state/obd2dashboard/display.log` on failure. The verifier
compares the fullscreen window from xwininfo with the active panel
rectangle reported by xrandr. Turning off the other monitor can leave the panel at its
existing offset until the next launch. Verification accepts that offset
only when the window matches the active panel at its preferred mode.
This check does not reposition either display.
For a cable change, return to desktop first and run the setup again
after connecting the desired displays.

The display configuration persists in desktop mode. To undo it, choose
`desktop` then `remove-wisecoco`. This removes the managed display helper
and login entry, leaving the current desktop layout intact. Use desktop
display settings to change the current session. On Wayland the kiosk
uses its original compositor-controlled placement.
