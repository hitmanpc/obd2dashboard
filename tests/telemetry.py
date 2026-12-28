"""Linux smoke test. Build the Release backend and install websockets first."""

import json
import os
import select
import subprocess
import tempfile
import threading
import time
import tty
from contextlib import ExitStack, contextmanager
from pathlib import Path

from websockets.sync.client import connect

BACKEND = Path(__file__).resolve().parents[1] / "backend/bin/Release/net8.0/ObdDashboard.dll"


@contextmanager
def adapter(port, rpm):
    """Publish an ELM327 on a stable path so the next adapter can replace it."""
    replies = {
        "ATI": ["ELM327 v1.5"], "ATZ": ["ELM327 v1.5"],
        "0100": ["410008180001"],  # coolant, RPM, speed, next bitmap
        "0120": ["412000020001"],  # fuel, next bitmap
        "0140": ["414040000000"],  # control module voltage
        "010C": [f"410C{rpm * 4:04X}"], "010D": ["410D00"],
        "0105": ["410500", "4105A0"],
        "012F": ["412F00", "412F80", "412FFF", "NO DATA"],
        "0142": ["414235E8", "NO DATA"],
    }
    master, slave = os.openpty()
    tty.setraw(slave)
    port.symlink_to(os.ttyname(slave))
    requests = []
    stop = threading.Event()

    def respond():
        buffer = b""
        while not stop.is_set():
            if not select.select([master], [], [], 0.1)[0]:
                continue
            buffer += os.read(master, 1024)
            while b"\r" in buffer:
                line, buffer = buffer.split(b"\r", 1)
                command = line.decode("ascii").strip()
                if not command.startswith("AT"):
                    requests.append(command)
                values = replies.get(command, ["OK" if command.startswith("AT") else "?"])
                reply = values.pop(0) if len(values) > 1 else values[0]
                os.write(master, f"{reply}\r\r>".encode("ascii"))

    worker = threading.Thread(target=respond)
    worker.start()
    try:
        yield requests
    finally:
        stop.set()
        worker.join()
        port.unlink()
        os.close(master)
        os.close(slave)


@contextmanager
def backend(port, *, controls=False):
    with subprocess.Popen(
        ["dotnet", str(BACKEND), "--urls", "http://127.0.0.1:0"],
        env=dict(os.environ, OBD_PORT=str(port), OBD_SOURCE="simulated",
                 OBD_SIMULATION_CONTROLS="1" if controls else "0"),
        stdout=subprocess.PIPE, text=True,
    ) as process:
        try:
            for line in process.stdout:
                print(line, end="")
                if "Now listening on:" in line:
                    url = line.split()[-1].replace("http:", "ws:")
                    yield url + "/ws"
                    return
            raise RuntimeError("Backend exited before listening")
        finally:
            process.terminate()


def frames(ws, seconds=20):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        frame = json.loads(ws.recv(timeout=8))
        assert frame["Source"] == "simulated" and frame["timestamp"].endswith("Z"), frame
        assert all(isinstance(value, str) for value in frame.values()), frame
        yield frame
    raise AssertionError(f"Expected telemetry not received. Last frame: {frame}")


def verify(ws, requests):
    expected = {"CoolantTemp": [-40, 120], "FuelLevel": [0, 50.2, 100, None],
                "ModuleVoltage": [13.8, None]}
    observed = {name: [] for name in expected}
    for frame in frames(ws):
        assert frame.get("RPM") == "900" and frame.get("Speed") == "0", frame
        for name, history in observed.items():
            value = float(frame[name]) if name in frame else None
            if (history and history[-1] != value) or (not history and value is not None):
                history.append(value)
                assert history == expected[name][:len(history)], observed
        if observed == expected:
            break
    assert requests[:3] == ["0100", "0120", "0140"], requests
    assert "0111" not in requests, "Unsupported throttle was polled"
    print("Verified sensor transitions", observed)


def main():
    with tempfile.TemporaryDirectory() as directory:
        port = Path(directory) / "adapter"
        with backend(port) as url, ExitStack() as stack:
            with adapter(port, 900) as requests:
                ws = stack.enter_context(connect(url))
                verify(ws, requests)
            for frame in frames(ws):
                if set(frame) == {"timestamp", "SpeedUnit", "Source"}:
                    break
            with adapter(port, 1200) as requests:
                for frame in frames(ws):
                    if frame.get("RPM") == "1200":
                        assert requests[:3] == ["0100", "0120", "0140"], requests
                        assert frame["SpeedUnit"] == "mph"
                        print("Recovered on the same WebSocket", frame)
                        break
                for unit, expected in [("km%2Fh", "km/h"), ("invalid", "mph")]:
                    with connect(url + "?unit=" + unit) as other:
                        assert next(frames(other))["SpeedUnit"] == expected
                assert next(frames(ws))["SpeedUnit"] == "mph"


if __name__ == "__main__":
    main()
