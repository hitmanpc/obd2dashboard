# Managed by obd2dashboard kiosk.sh
"""Serve local kiosk preferences and confirmed emulator exit requests."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
from threading import Lock

ORIGIN = "http://127.0.0.1:3000"
UNITS = (b"mph", b"km/h")


class UnitHandler(BaseHTTPRequestHandler):
    lock = Lock()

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
        if (self.path not in ("/unit", "/desktop") or self.headers.get("Origin") != ORIGIN
                or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}"):
            self.send_error(403)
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
    with ThreadingHTTPServer(("127.0.0.1", 3081), UnitHandler) as server:
        server.unit_file = Path(sys.argv[1])
        server.serve_forever()
