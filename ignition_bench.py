"""Read a dry contact for the local display simulator. No power controls."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import time

ORIGIN = "http://127.0.0.1:3000"


class Switch:
    """Require a stable input for 80 ms before reporting a transition."""
    def __init__(self):
        self.value = self.candidate = None
        self.since = 0

    def sample(self, closed, now):
        if closed != self.candidate:
            self.candidate, self.since = closed, now
        elif now - self.since >= 0.08:
            self.value = closed


class Status(BaseHTTPRequestHandler):
    def do_GET(self):
        if (self.path != "/switch" or self.headers.get("Origin") != ORIGIN
                or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}"):
            self.send_error(403)
            return
        state = self.server.switch.value
        if state is None:
            self.send_error(503)
            return
        body = b"ON" if state else b"OFF"
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass  # Only log switch transitions, not every read.


def monitor(read):
    with ThreadingHTTPServer(("127.0.0.1", 3082), Status) as server:
        server.switch = switch = Switch()
        server.timeout = 0.02
        while True:
            previous = switch.value
            switch.sample(read(), time.monotonic())
            if previous != switch.value:
                print("Bench switch", "ON" if switch.value else "OFF", flush=True)
            server.handle_request()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gpio", action="store_true", help="read BCM17 instead of automatic demo")
    args = parser.parse_args()
    try:
        if args.gpio:
            from gpiozero import Button
            with Button(17, pull_up=True) as contact:
                monitor(lambda: contact.is_pressed)
        else:
            print("Demo only. Alternating every 10 seconds.", flush=True)
            start = time.monotonic()
            monitor(lambda: (time.monotonic() - start) % 20 < 10)
    except KeyboardInterrupt:
        pass
