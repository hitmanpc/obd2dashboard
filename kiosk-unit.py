# Managed by obd2dashboard kiosk.sh
"""Remember one display unit outside the private Chromium session."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
from threading import Lock

ORIGIN = "http://127.0.0.1:3000"
UNITS = (b"mph", b"km/h")


class UnitHandler(BaseHTTPRequestHandler):
    lock = Lock()

    def handle_unit(self):
        if (self.path != "/unit" or self.headers.get("Origin") != ORIGIN
                or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}"):
            self.send_error(403)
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

    do_GET = do_POST = handle_unit


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 3081), UnitHandler) as server:
        server.unit_file = Path(sys.argv[1])
        server.serve_forever()
