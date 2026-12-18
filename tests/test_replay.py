import asyncio
import json
import unittest
from functools import partial

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosedError

from emulator.replay import replay, scenarios


class ReplayTest(unittest.IsolatedAsyncioTestCase):
    def test_instruments(self):
        frames = dict(scenarios())
        self.assertEqual({frame["GearSelector"] for frame in frames.values()
                          if frame and "GearSelector" in frame}, set("PRNDS"))
        self.assertEqual([frame["Gear"] for frame in frames.values()
                          if frame and frame.get("GearSelector") == "D"], list("123456"))
        self.assertEqual(frames["low fuel boundary"]["FuelLevel"], "10")
        self.assertEqual(frames["hot boundary"]["CoolantTemp"], "110")
        self.assertEqual(frames["combined"]["DiagnosticCode"], "P0301")
        self.assertEqual(frames["unsupported except RPM"], {"RPM": "800"})
        self.assertEqual(frames["no instruments"], {})

    async def test_cycle(self):
        handler = partial(replay, ticks=1, interval=0.02, stall=3.2)
        async with serve(handler, "127.0.0.1", 0) as server:
            url = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}/ws"
            async with connect(url) as client:
                last = ""
                for name, readings in scenarios():
                    if readings is None:
                        with self.assertRaises(asyncio.TimeoutError):
                            await asyncio.wait_for(client.recv(), 3)
                        continue
                    frame = json.loads(await asyncio.wait_for(client.recv(), 2))
                    self.assertEqual(frame["Source"], "simulated")
                    self.assertGreater(frame["timestamp"], last)
                    last = frame["timestamp"]
                    if name == "park / recovered":
                        await client.send("toggle_speed_unit")
                    if name == "drive 1":
                        self.assertEqual(frame["SpeedUnit"], "km/h")
                        self.assertEqual(frame["Speed"], "16.1")
                    if name == "no instruments":
                        self.assertEqual(set(frame), {"timestamp", "Source", "SpeedUnit"})
                with self.assertRaises(ConnectionClosedError):
                    await client.recv()
                self.assertEqual(client.close_code, 1012)
            async with connect(url) as client:
                recovered = json.loads(await client.recv())
                self.assertEqual(recovered["SpeedUnit"], "mph")
                self.assertEqual(recovered["GearSelector"], "P")
                self.assertNotIn("DiagnosticCode", recovered)
            async with connect(url + "?unit=km%2Fh") as client:
                self.assertEqual(json.loads(await client.recv())["SpeedUnit"], "km/h")
