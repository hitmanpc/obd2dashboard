"""Interrupt only the disposable CI emulator, observing one dashboard WebSocket."""
import json
import os
import subprocess
import time
from urllib.request import Request, urlopen

from websockets.sync.client import connect


def compose(*args):
    return subprocess.check_output(
        ["docker", "compose", "-f", "docker-compose.emulator.yml", *args],
        text=True, timeout=30,
    ).strip()


def check_controls(ws):
    origin = "http://127.0.0.1:3000"
    url = origin + "/api/simulation"
    with urlopen(url, timeout=5) as response:
        settings = json.load(response)
    assert settings["mode"] == "serial"

    def apply(mode):
        body = dict(settings, mode=mode)
        if mode == "manual":
            body.update(speed=60, selector="D", gear=6, faults=["misfire", "ratioError"],
                        transTemp=235, missing=["HeadTemp"])
            body["limits"] = dict(settings["limits"], transTemp={"warning": 220, "critical": 235})
        request = Request(url, json.dumps(body).encode(),
                          {"Origin": origin, "Content-Type": "application/json"})
        with urlopen(request, timeout=5) as response:
            assert json.load(response)["mode"] == mode

    try:
        apply("manual")
        for _ in range(20):
            frame = json.loads(ws.recv(timeout=5))
            if frame.get("SimulationMode") == "manual":
                assert frame["SpeedUnit"] == "km/h" and frame["Speed"] == "96.6", frame
                assert frame["DiagnosticCode"] == "P0301" and frame["Source"] == "simulated"
                assert frame["DiagnosticCodes"] == "P0301,P0729" and "HeadTemp" not in frame
                alerts = json.loads(frame["SimulationAlerts"])
                assert alerts[0] == {"severity": "critical", "message": "High transmission temperature"}
                assert {a["severity"] for a in alerts} == {"critical", "warning", "advisory"}
                break
        else:
            raise AssertionError("No manual frame")
    finally:
        apply("serial")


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
        check_controls(ws)
        try:
            compose("stop", "-t", "2", "obd_emulator")
            wait_for(readings=False)
        finally:
            compose("start", "obd_emulator")
        wait_for(readings=True)
        print("Simulated readings recovered in km/h on the original dashboard socket.")


if __name__ == "__main__":
    main()
