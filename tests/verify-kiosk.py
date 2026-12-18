import importlib.util
import os
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("kiosk", Path(__file__).resolve().parents[1] / "verify-kiosk.py")
kiosk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kiosk)


class KioskTest(unittest.TestCase):
    def test_power_settings(self):
        report = "Pointer Control:\n  timeout:  600    cycle: 600\n  DPMS is Enabled\n  Monitor is On"
        self.assertEqual(list(kiosk.power_settings(report)),
                         ["timeout:  600    cycle: 600", "DPMS is Enabled", "Monitor is On"])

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
