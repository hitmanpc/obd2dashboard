import importlib.util
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("kiosk", Path(__file__).resolve().parents[1] / "verify-kiosk.py")
kiosk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kiosk)


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import wisecoco


helper_spec = importlib.util.spec_from_file_location("helper", Path(__file__).resolve().parents[1] / "kiosk-unit.py")
helper = importlib.util.module_from_spec(helper_spec)
helper_spec.loader.exec_module(helper)


class DesktopTest(unittest.TestCase):
    @patch.object(helper, "xprop")
    def test_only_active_dedicated_kiosk(self, prop):
        props = f"_NET_WM_PID(CARDINAL) = {os.getpid()}\nOBD2 Dashboard\n_NET_WM_STATE_FULLSCREEN"
        args = ["chromium", "--kiosk", "--ozone-platform=x11", kiosk.URL, "--user-data-dir=/tmp/kiosk"]
        for command, expected in [(args, "0x123"), ([" ".join(args)], "0x123"),
                                  ([" ".join(args) + "-other"], None), (args[:-1], None), (args[2:], None)]:
            prop.side_effect = ["window id # 0x123", props]
            with patch.object(Path, "read_bytes", return_value="\0".join(command).encode()):
                self.assertEqual(helper.active_kiosk(Path("/tmp/kiosk")), expected)
        prop.side_effect = ["window id # 0x123", "other app"]
        self.assertIsNone(helper.active_kiosk(Path("/tmp/kiosk")))

    @patch.object(helper, "active_kiosk", return_value="0x123")
    @patch.object(helper.ctypes, "CDLL")
    @patch.object(helper, "xprop", return_value="_NET_WM_STATE_HIDDEN")
    def test_minimize_and_verify(self, prop, library, active):
        with patch.object(helper.time, "sleep"):
            self.assertTrue(helper.minimize_kiosk(Path("/tmp/kiosk")))
        x11 = library.return_value
        x11.XIconifyWindow.assert_called_once_with(x11.XOpenDisplay.return_value, 0x123,
                                                    x11.XDefaultScreen.return_value)
        x11.XCloseDisplay.assert_called_once()
        prop.side_effect = ["_NET_WM_STATE_HIDDEN", "_NET_WM_STATE_FULLSCREEN"]
        with patch.object(helper.time, "sleep"):
            self.assertFalse(helper.minimize_kiosk(Path("/tmp/kiosk")))
        state = "OBD2 Dashboard _NET_WM_STATE_HIDDEN _NET_WM_STATE_FULLSCREEN"
        self.assertEqual(kiosk.window_summary(state), ("dashboard", False))


class PanelTest(unittest.TestCase):
    big = "HDMI-1 connected primary 2560x1440+0+0 (normal)\n   2560x1440 59.95*+\n"
    inactive = "HDMI-2 connected (normal)\n   1920x720 59.55 +\n"
    active = "HDMI-2 connected 1920x720+2560+0 (normal)\n   1920x720 59.55*+\n"

    def test_dual_and_standalone(self):
        target, command = wisecoco.layout(self.big + self.inactive)
        self.assertEqual(target, (1920, 720, 2560, 0))
        self.assertEqual(command, ["xrandr", "--output", "HDMI-2", "--mode", "1920x720",
                                   "--rate", "59.55", "--pos", "2560x0"])
        self.assertEqual(wisecoco.layout(self.big + self.active), (target, []))
        self.assertEqual(wisecoco.layout("HDMI-1 disconnected\n" + self.active)[1][-1], "0x0")
        self.assertEqual(wisecoco.layout(self.active.replace("+2560+", "+0+")),
                         ((1920, 720, 0, 0), []))

    def test_swapped_cable_and_stale_desktop(self):
        first = self.active.replace("HDMI-2", "HDMI-1").replace("+2560+", "+0+")
        stale = ("HDMI-1 connected primary 2560x1440+0+0 (normal)\n"
                 "   1920x720 59.55 +\nHDMI-2 disconnected 1920x720+2560+0 (normal)\n")
        target = (1920, 720, 0, 0)
        self.assertEqual(wisecoco.layout(stale), (target, [
            "xrandr", "--output", "HDMI-1", "--mode", "1920x720", "--rate", "59.55",
            "--pos", "0x0", "--output", "HDMI-2", "--off"]))
        self.assertEqual(wisecoco.layout(first), (target, []))
        self.assertEqual(wisecoco.active_panel(first), target)
        second = self.big.replace("HDMI-1", "HDMI-2")
        self.assertEqual(wisecoco.layout(first + second)[1][-1], "2560x0")
        with self.assertRaises(ValueError):
            wisecoco.layout(first + self.active)

    def test_login_recovers_disabled_output_after_initial_success(self):
        disabled = ("HDMI-1 connected primary (normal left inverted right x axis y axis)\n"
                    "   1920x720      59.55 +\nHDMI-2 disconnected (normal)\n")
        active = disabled.replace("primary (", "primary 1920x720+0+0 (").replace(" +", "*+")
        with patch.object(wisecoco.time, "sleep") as sleep, \
                patch.object(wisecoco.subprocess, "check_output",
                             side_effect=[active, disabled] + [active] * 9) as report, \
                patch.object(wisecoco.subprocess, "run") as run:
            wisecoco.configure_login()
        self.assertEqual(sleep.call_count, 10)
        self.assertEqual(report.call_args_list[1].args[0], ["xrandr", "--query"])
        run.assert_called_once_with(["xrandr", "--output", "HDMI-1", "--mode", "1920x720",
                                     "--rate", "59.55", "--pos", "0x0"], check=True, timeout=8)

    def test_login_stops_after_missing_panel_timeout(self):
        with patch.object(wisecoco.time, "sleep"), \
                patch.object(wisecoco, "configure", side_effect=ValueError) as configure:
            with self.assertRaises(ValueError):
                wisecoco.configure_login()
        self.assertEqual(configure.call_count, 10)

    def test_active_panel_requires_current_preferred_mode(self):
        self.assertEqual(wisecoco.active_panel(self.active.replace("+2560+", "+0+")), (1920, 720, 0, 0))
        for report in (self.big, self.inactive, self.active.replace("*", ""),
                       self.active.replace("+\n", "\n"), self.active.replace("59.55", "60.00"),
                       self.active.replace("1920x720+", "1280x720+")):
            with self.assertRaises(ValueError):
                wisecoco.active_panel(report)

    def test_no_match(self):
        for report in (self.big, self.inactive.replace("+", ""), self.inactive.replace("59.55", "60.00")):
            with self.assertRaises(ValueError):
                wisecoco.layout(report)

    def test_install_and_remove(self):
        with tempfile.TemporaryDirectory() as folder:
            entry = Path(folder) / "display.desktop"
            script = Path(folder) / "panel.py"
            with patch.object(wisecoco, "ENTRY", entry), patch.object(wisecoco, "SCRIPT", script), \
                    patch.object(wisecoco, "configure", return_value=(1920, 720, 2560, 0)):
                wisecoco.install()
                self.assertIn(f'"{script}" login', entry.read_text())
                wisecoco.install(remove=True)
                self.assertFalse(entry.exists() or script.exists())
                entry.write_text("user file")
                with self.assertRaises(SystemExit):
                    wisecoco.install()
                self.assertEqual(entry.read_text(), "user file")

    def test_display_verification(self):
        props = '_NET_WM_PID(CARDINAL) = 128\nOBD2 Dashboard\n_NET_WM_STATE_FULLSCREEN'
        with tempfile.TemporaryDirectory() as folder, patch.object(kiosk, "HOME", Path(folder)), \
                patch.object(kiosk.shutil, "which", return_value="xprop"):
            installed = Path(folder) / ".local/lib/obd2dashboard/wisecoco.py"
            installed.parent.mkdir(parents=True)
            installed.touch()
            for x, expected in [(0, False), (2560, True)]:
                info = f"Width: 1920\nHeight: 720\nAbsolute upper-left X: {x}\nAbsolute upper-left Y: 0"
                # Switching off HDMI-1 can leave HDMI-2 at its original offset.
                for first in (self.big, "HDMI-1 disconnected\n"):
                    with patch.object(kiosk, "output", side_effect=["0x01", props, first + self.active, info]):
                        self.assertEqual(kiosk.x11_window(":0", 128), expected)


@patch.object(kiosk.time, "sleep")
@patch.object(kiosk.subprocess, "run")
class LaunchTest(unittest.TestCase):
    collision = subprocess.CompletedProcess([], 1, stderr=(
        "Failed to start transient service unit: Unit obd2dashboard-kiosk.service "
        "was already loaded or has a fragment file.\n"))
    ok = subprocess.CompletedProcess([], 0, stderr="")

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.state = Path(folder.name)
        replacement = patch.object(kiosk, "STATE", self.state)
        replacement.start()
        self.addCleanup(replacement.stop)

    def test_retry_same_transient_unit_until_collected(self, run, sleep):
        run.side_effect = [self.collision, self.collision, self.ok]
        kiosk.start_kiosk(["--setenv=DISPLAY=:0"])
        self.assertEqual(sleep.call_count, 2)
        for attempt in run.call_args_list:
            self.assertEqual(attempt.args[0], [
                "systemd-run", "--user", "--collect", "--unit=obd2dashboard-kiosk.service",
                "--property=ExitType=cgroup", "--setenv=DISPLAY=:0",
                "gio", "launch", str(kiosk.ENTRY)])

    def test_supervisor_takes_lock_during_wait(self, run, sleep):
        (self.state / "lock").touch()
        run.side_effect = [self.ok, self.collision, subprocess.CompletedProcess([], 1)]
        kiosk.start_kiosk([])
        self.assertEqual([call.args[0][0] for call in run.call_args_list],
                         ["flock", "systemd-run", "flock"])
        sleep.assert_called_once_with(1)

    def test_does_not_retry_unrelated_errors(self, run, sleep):
        run.return_value = subprocess.CompletedProcess([], 1, stderr="Failed to connect to bus\n")
        with patch.object(sys, "stderr"), self.assertRaises(subprocess.CalledProcessError):
            kiosk.start_kiosk([])
        run.assert_called_once()
        sleep.assert_not_called()

    def test_lock_error_prevents_launch(self, run, sleep):
        (self.state / "lock").touch()
        run.return_value = subprocess.CompletedProcess([], 66)
        with self.assertRaises(subprocess.CalledProcessError):
            kiosk.start_kiosk([])
        run.assert_called_once_with(["flock", "-n", str(self.state / "lock"), "true"])
        sleep.assert_not_called()

    def test_persistent_collision_is_bounded(self, run, sleep):
        run.return_value = self.collision
        with self.assertRaisesRegex(SystemExit, "still loaded"):
            kiosk.start_kiosk([])
        self.assertEqual(sleep.call_count, 10)
        self.assertEqual(run.call_count, 11)


class KioskTest(unittest.TestCase):
    def test_power_settings(self):
        report = "Pointer Control:\n  timeout:  600    cycle: 600\n  DPMS is Enabled\n  Monitor is On"
        self.assertEqual(list(kiosk.power_settings(report)),
                         ["timeout:  600    cycle: 600", "DPMS is Enabled", "Monitor is On"])

    @patch.object(kiosk.time, "sleep")
    def test_sleeping_display_fails(self, _):
        row = ('0 0 127.0.0.1:81 127.0.0.1:3000 users:(("chromium",pid=10,fd=3)) bytes_received:{}')
        cases = [("DPMS is Enabled\n  Monitor is On", True), ("DPMS is Enabled\n  Monitor is Off", False),
                 ("DPMS is Enabled\n  Monitor is in Standby", False), ("DPMS is Disabled", True)]
        for report, passes in cases:
            with self.subTest(report), patch.object(kiosk, "browser", return_value=10), \
                    patch.object(kiosk, "x11_window", return_value=True), \
                    patch.object(kiosk.shutil, "which", return_value="xset"), \
                    patch.object(kiosk.subprocess, "check_output", return_value=report), \
                    patch.object(kiosk, "output", side_effect=[row.format(i) for i in range(4)]):
                if passes:
                    kiosk.verify("x11", ":0")
                else:
                    with self.assertRaisesRegex(SystemExit, "display is asleep"):
                        kiosk.verify("x11", ":0")

    def test_unknown_display_power_state(self):
        with patch.object(kiosk.shutil, "which", return_value=None):
            self.assertFalse(kiosk.display_asleep(":0"))
        with patch.object(kiosk.shutil, "which", return_value="xset"), \
                patch.object(kiosk.subprocess, "check_output",
                             side_effect=subprocess.TimeoutExpired("xset", 5)):
            self.assertFalse(kiosk.display_asleep(":0"))

    @patch.object(kiosk, "HTTPConnection")
    def test_read_only_helper(self, client):
        connection = client.return_value
        response = connection.getresponse.return_value
        response.status = 200
        response.read.return_value = b"km/h"
        self.assertEqual(kiosk.unit_status(), "responding")
        connection.request.assert_called_once_with("GET", "/unit", headers={"Origin": "http://127.0.0.1:3000"})
        response.read.return_value = b"other"
        self.assertEqual(kiosk.unit_status(), "unavailable")
        connection.request.side_effect = ConnectionRefusedError
        self.assertEqual(kiosk.unit_status(), "unavailable")

    def test_chromium_process_title(self):
        args = ["chromium", "--kiosk", kiosk.URL]
        for sep in (" ", "\0"):
            self.assertEqual(kiosk.arguments((sep.join(args) + "\0").encode()), args)

    def test_select_desktop(self):
        local = f"User={os.getuid()}\nActive=yes\nRemote=no\nType=wayland\nSeat=seat0"
        values = ["1 2 3 4 5", local.replace("wayland", "tty"), local.replace("no", "yes"),
                  local.replace("yes", "no"), local.replace(f"User={os.getuid()}", "User=99999"), local]
        with patch.object(kiosk, "output", side_effect=values):
            self.assertEqual([s["Type"] for s in kiosk.desktops()], ["wayland"])

    def test_physical_desktop_with_xrdp(self):
        local = f"User={os.getuid()}\nRemote=no\nType=x11\n"
        login = local + "Seat=seat0\nService=lightdm-autologin\nDisplay=:0\n"
        values = ["c1 1 10", local + "Active=yes\nService=xrdp-sesman\nDisplay=:10",
                  login + "Active=no\nState=closing", login + "Active=yes\nState=active"]
        with patch.object(kiosk, "output", side_effect=values):
            self.assertEqual([s["Display"] for s in kiosk.desktops()], [":0"])

    def test_private_window_titles(self):
        self.assertIsNone(kiosk.window_summary("WM_NAME = private document"))
        self.assertEqual(kiosk.window_summary('WM_CLASS = "Gcr-prompter"'), ("keyring prompt", False))
        self.assertEqual(kiosk.window_summary('WM_NAME = "OBD2 Dashboard"'), ("dashboard", False))

    def test_x11_window(self):
        props = '_NET_WM_PID(CARDINAL) = 128\n_NET_WM_NAME = "OBD2 Dashboard"\n_NET_WM_STATE_FULLSCREEN'
        with patch.object(kiosk.shutil, "which", return_value="xprop"):
            for owner, expected in [(128, True), (12, False)]:
                with patch.object(kiosk, "output", side_effect=["0x01", props]):
                    self.assertEqual(kiosk.x11_window(":0", owner), expected)

    def test_display(self):
        with tempfile.TemporaryDirectory() as root, socket.socket(socket.AF_UNIX) as sock:
            runtime = Path(root)
            with self.assertRaises(SystemExit):
                kiosk.display_options({"Type": "wayland"}, runtime)
            sock.bind(str(runtime / "wayland-0"))
            self.assertEqual(kiosk.display_options({"Type": "wayland"}, runtime),
                             ["--setenv=WAYLAND_DISPLAY=wayland-0"])
            with self.assertRaises(SystemExit):
                kiosk.display_options({"Type": "x11", "Display": "remote:10"}, runtime)
            self.assertIn("--setenv=DISPLAY=:0", kiosk.display_options(
                {"Type": "x11", "Display": ":0"}, runtime))

    @patch.object(kiosk.time, "sleep")
    def test_requires_continuous_traffic(self, _):
        def row(port, amount):
            return f'0 0 127.0.0.1:{port} 127.0.0.1:3000 users:(("chromium",pid=10,fd=3)) bytes_received:{amount}'
        with patch.object(kiosk, "browser", return_value=10):
            with patch.object(kiosk, "output", side_effect=[row(81, i) for i in range(4)]):
                kiosk.verify("wayland")
            for rows in ([row(81, 100)] * 20, [row(i, i) for i in range(20)]):
                with patch.object(kiosk, "output", side_effect=rows), self.assertRaises(SystemExit):
                    kiosk.verify("wayland")


if __name__ == "__main__":
    unittest.main()
