"""Loopback dashboard simulator. Run instead of the development backend."""

import asyncio
import json
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed


def instruments(selector="P", gear="P", speed=0, rpm=750, **changes):
    frame = dict(
        GearSelector=selector, Gear=gear, Speed=str(speed), RPM=str(rpm),
        DriveMode="Normal", FuelLevel="65", CoolantTemp="90",
        ModuleVoltage="14.2", OilPressure="35", EngineTemp="200",
        TransTemp="175", Throttle="0", Odometer="12345", RangeToEmpty="220",
    )
    return frame | changes


def scenarios():
    yield "park / recovered", instruments()
    yield "reverse", instruments("R", "R", 3)
    yield "neutral", instruments("N", "N")
    for gear in range(1, 7):
        yield f"drive {gear}", instruments(
            "D", str(gear), gear * 10, 1800 + gear * 350,
            Throttle=str(gear * 10), TransTemp=str(175 + gear * 3),
            OilPressure=str(35 + gear * 4), EngineTemp=str(200 + gear * 2),
        )
    yield "sport", instruments("S", "4", 60, 5500, DriveMode="S+")
    yield "outside limits", instruments(FuelLevel="11", CoolantTemp="109")
    yield "low fuel boundary", instruments(FuelLevel="10")
    yield "hot boundary", instruments(CoolantTemp="110")
    alerts = instruments(FuelLevel="0", CoolantTemp="115", DiagnosticCode="P0301")
    yield "combined", alerts
    yield "unsupported except RPM", {"RPM": "800"}
    yield "no instruments", {}
    yield "before stall", alerts
    yield "stalled", None
    yield "fresh again", instruments()
    yield "before disconnect", alerts


def snapshot(readings, unit):
    frame = readings | dict(Source="simulated", SpeedUnit=unit,
                            timestamp=datetime.now(timezone.utc).isoformat())
    if unit == "km/h":
        for field in ("Speed", "Odometer", "RangeToEmpty"):
            if field in frame:
                frame[field] = f"{float(frame[field]) * 1.609344:.1f}"
    return json.dumps(frame)


async def replay(socket, *, interval=0.25, ticks=8, stall=5):
    query = parse_qs(urlsplit(socket.request.path).query)
    unit = "km/h" if query.get("unit") == ["km/h"] else "mph"
    try:
        for name, readings in scenarios():
            print(socket.remote_address, name, flush=True)
            if readings is None:
                await asyncio.sleep(stall)
                continue
            for _ in range(ticks):
                await socket.send(snapshot(readings, unit))
                try:
                    message = await asyncio.wait_for(socket.recv(), interval)
                except asyncio.TimeoutError:
                    continue
                if message == "toggle_speed_unit":
                    unit = "km/h" if unit == "mph" else "mph"
        await socket.close(1012, "simulated restart")
    except ConnectionClosed:
        pass


async def main():
    async with serve(replay, "127.0.0.1", 8000) as server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
