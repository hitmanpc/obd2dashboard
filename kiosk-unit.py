# Managed by obd2dashboard kiosk.sh
"""Serve local kiosk preferences and window controls."""
import ctypes
import os
import re
import shlex
import shutil
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
from threading import Lock

ORIGIN = "http://127.0.0.1:3000"
UNITS = (b"mph", b"km/h")


def xprop(*args):
    return subprocess.check_output(["xprop", *args], timeout=1, text=True,
                                   errors="replace", env=dict(os.environ, LC_ALL="C"))


def active_kiosk(profile):
    # Never accept a client-supplied window ID or minimize an unrelated window.
    active = re.search(r"0x[0-9a-fA-F]+", xprop("-root", "_NET_ACTIVE_WINDOW"))
    if not active or int(active[0], 16) == 0:
        return None
    window = active[0]
    props = xprop("-id", window, "_NET_WM_PID", "_NET_WM_STATE", "_NET_WM_NAME")
    owner = re.search(r"_NET_WM_PID.*= (\d+)", props)
    if not owner or "OBD2 Dashboard" not in props or "_NET_WM_STATE_FULLSCREEN" not in props:
        return None
    proc = Path("/proc") / owner[1]
    if proc.stat().st_uid != os.getuid():
        return None
    args = (proc / "cmdline").read_bytes().decode(errors="replace").rstrip("\0").split("\0")
    # Chromium can rewrite argv as a single process title on the Pi.
    if len(args) == 1:
        try:
            args = shlex.split(args[0])
        except ValueError:
            return None
    if all(flag in args for flag in ("--kiosk", "--ozone-platform=x11", ORIGIN + "/?kiosk=1",
                                     "--user-data-dir=" + str(profile))):
        return window
    return None


def minimize_kiosk(profile):
    window = active_kiosk(profile)
    if not window:
        return False
    # Ask the X11 window manager to minimize this client, preserving Chromium.
    x11 = ctypes.CDLL("libX11.so.6")
    x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
    x11.XOpenDisplay.restype = ctypes.c_void_p
    x11.XDefaultScreen.argtypes = [ctypes.c_void_p]
    x11.XIconifyWindow.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int]
    x11.XCloseDisplay.argtypes = [ctypes.c_void_p]
    display = x11.XOpenDisplay(None)
    if not display:
        return False
    try:
        if not x11.XIconifyWindow(display, int(window, 16), x11.XDefaultScreen(display)):
            return False
    finally:
        x11.XCloseDisplay(display)
    # A brief hidden state during a focus change is not a successful minimize.
    for _ in range(10):
        if "_NET_WM_STATE_HIDDEN" in xprop("-id", window, "_NET_WM_STATE"):
            time.sleep(0.6)
            return "_NET_WM_STATE_HIDDEN" in xprop("-id", window, "_NET_WM_STATE")
        time.sleep(0.05)
    return False


class UnitHandler(BaseHTTPRequestHandler):
    lock = Lock()

    def show_desktop(self):
        if not os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY") or not shutil.which("xprop"):
            self.send_error(503)
            return
        if self.command == "POST":
            if self.headers.get("Content-Length") != "8" or self.rfile.read(8) != b"minimize":
                self.send_error(400)
                return
            try:
                with self.lock:
                    hidden = minimize_kiosk(self.server.profile)
            except (OSError, subprocess.SubprocessError):
                hidden = False
            if not hidden:
                self.send_error(503)
                return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def request_desktop(self):
        if (self.command != "POST" or self.headers.get("Content-Length") != "13"
                or self.rfile.read(13) != b"exit-emulator"):
            self.send_error(400)
            return
        session = Path.home() / "Documents/obd2dashboard/pi-session.sh"
        if not session.is_file():
            self.send_error(503)
            return
        # desktop waits for the supervisor lock and stops this helper. Launch
        # in its own unit so shutdown can complete after the kiosk goes away.
        try:
            subprocess.run(["systemd-run", "--user", "--collect",
                            "--unit=obd2dashboard-return-desktop",
                            "/bin/bash", str(session), "desktop"], check=True, timeout=4)
        except (OSError, subprocess.SubprocessError):
            self.send_error(503)
            return
        self.send_response(202)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.end_headers()

    def handle_request(self):
        if (self.path not in ("/unit", "/desktop", "/show-desktop") or self.headers.get("Origin") != ORIGIN
                or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}"):
            self.send_error(403)
            return

        if self.path == "/show-desktop":
            self.show_desktop()
            return
        if self.path == "/desktop":
            self.request_desktop()
            return

        try:
            with self.lock:
                path = self.server.unit_file
                if self.command == "POST":
                    size = self.headers.get("Content-Length")
                    if size not in ("3", "4") or (unit := self.rfile.read(int(size))) not in UNITS:
                        self.send_error(400)
                        return
                    temporary = path.with_suffix(".tmp")
                    temporary.write_bytes(unit)
                    temporary.replace(path)
                else:
                    unit = path.read_bytes() if path.exists() else b""
        except OSError:
            self.send_error(500)
            return
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(unit if unit in UNITS else b"")

    do_GET = do_POST = handle_request


if __name__ == "__main__":
    state = Path(sys.argv[1]).parent
    with ThreadingHTTPServer(("127.0.0.1", 3081), UnitHandler) as server:
        server.unit_file = Path(sys.argv[1])
        server.profile = Path(os.environ.get("XDG_RUNTIME_DIR") or state) / "obd2dashboard-kiosk"
        server.serve_forever()
