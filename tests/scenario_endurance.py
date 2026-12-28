"""Exercise three complete 4x drives on a disposable local Release backend."""

import json
import time
from urllib.request import Request, urlopen

from websockets.sync.client import connect

from telemetry import backend, frames


ROUTE = ["cold", "city", "traffic", "acceleration", "highway",
         "passing", "acceleration", "parking", "shutdown"]
LOOPS = 3


def exercise(url):
    origin = url.removesuffix("/ws").replace("ws:", "http:")
    request = Request(origin + "/api/simulation", b'{"mode":"sequence","rate":4,"faults":[]}',
                      {"Content-Type": "application/json", "Origin": origin})
    with urlopen(request, timeout=5) as response:
        settings = json.load(response)
        assert settings["mode"] == "sequence" and settings["rate"] == 4

    expected = ROUTE * LOOPS + ["cold"]
    phases = []
    count = 0
    last_timestamp = ""
    fuel = 65
    max_gap = 0
    started = last_time = time.monotonic()
    with connect(url, open_timeout=5) as ws:
        for frame in frames(ws, seconds=LOOPS * 241 / 4 + 10):
            now = time.monotonic()
            max_gap = max(max_gap, now - last_time)
            assert max_gap < 3, f"Stale telemetry for {max_gap:.2f}s"
            assert frame["timestamp"] > last_timestamp, frame
            assert frame["SimulationMode"] == "sequence", frame
            assert not json.loads(frame["SimulationAlerts"]), frame
            assert 0 <= float(frame["Speed"]) <= 90 and 0 <= int(frame["RPM"]) <= 6500, frame
            assert 0 <= float(frame["FuelLevel"]) <= fuel, frame
            fuel = float(frame["FuelLevel"])
            last_time, last_timestamp = now, frame["timestamp"]
            count += 1
            if not phases or phases[-1] != frame["Scenario"]:
                phases.append(frame["Scenario"])
                assert phases == expected[:len(phases)], phases
                if phases == expected:
                    break

    assert fuel < 65, "Fuel consumption stalled"
    print(json.dumps(dict(loops=LOOPS, frames=count, seconds=round(now - started, 2),
                          max_gap_ms=round(max_gap * 1000), final_fuel_percent=fuel)))


if __name__ == "__main__":
    with backend("/virtual/usb1", controls=True) as socket_url:
        exercise(socket_url)
