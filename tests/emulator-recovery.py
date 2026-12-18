"""Interrupt only the disposable CI emulator, observing one dashboard WebSocket."""
import json
import os
import subprocess
import time

from websockets.sync.client import connect


def compose(*args):
    return subprocess.check_output(
        ["docker", "compose", "-f", "docker-compose.emulator.yml", *args],
        text=True, timeout=30,
    ).strip()


def main():
    if os.getenv("COMPOSE_PROJECT_NAME") != "obd-recovery-ci":
        raise SystemExit("Expected the disposable obd-recovery-ci project.")
    if compose("port", "react_frontend", "3000").split(":")[-1] != "3000":
        raise SystemExit("Expected the disposable dashboard on port 3000.")
    if not compose("ps", "--status", "running", "-q", "obd_emulator"):
        raise SystemExit("Expected a running emulator.")
    with connect("ws://127.0.0.1:3000/ws?unit=km%2Fh", open_timeout=5) as ws:
        last = ""

        def wait_for(*, readings):
            nonlocal last
            start = time.monotonic()
            while time.monotonic() - start < 45:
                frame = json.loads(ws.recv(timeout=10))
                assert frame["Source"] == "simulated" and frame["SpeedUnit"] == "km/h", frame
                assert frame["timestamp"] > last, frame
                last = frame["timestamp"]
                if readings:
                    if not {"RPM", "Speed"} <= frame.keys():
                        continue
                    assert float(frame["RPM"]) >= 0 and float(frame["Speed"]) >= 0, frame
                elif set(frame) != {"timestamp", "Source", "SpeedUnit"}:
                    continue
                print(f"Readings present={readings} after {time.monotonic() - start:.2f}s", frame)
                return
            raise AssertionError(f"Timed out waiting for readings present={readings}")

        wait_for(readings=True)
        try:
            compose("stop", "-t", "2", "obd_emulator")
            wait_for(readings=False)
        finally:
            compose("start", "obd_emulator")
        wait_for(readings=True)
        print("Simulated readings recovered in km/h on the original dashboard socket.")


if __name__ == "__main__":
    main()
