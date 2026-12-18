import json
import unittest

from websockets.asyncio.server import serve

from soak import Report, distribution, run


def sample(second, source="simulated"):
    return dict(Source=source, timestamp=f"2026-12-18T10:30:{second:02}Z",
                Speed="0", RPM="0", SpeedUnit="mph")


class ReportTest(unittest.TestCase):
    def setUp(self):
        self.report = Report()
        self.report.opened()
        self.report.rtt.append(10)

    def test_zero_readings_and_percentiles(self):
        for i in range(3):
            self.report.frame(i, sample(i)["timestamp"], "0.0", "0", "mph")
        self.assertTrue(self.report.summary(3)["passed"])
        self.assertEqual(distribution(range(1, 21)), {"median": 10.5, "p95": 19, "max": 20})

    def test_missing_and_repeated_frames_do_not_mask_stalls(self):
        self.report.frame(.5, sample(1)["timestamp"], "3", "900", "mph")
        self.report.frame(1, sample(1)["timestamp"], "3", "900", "mph")
        self.report.frame(2, sample(2)["timestamp"], None, "900", "mph")
        self.report.frame(3.5, sample(3)["timestamp"], "5", "950", "mph")
        result = self.report.summary(7)
        self.assertEqual(result["out_of_order_or_duplicate"], 1)
        self.assertEqual(result["missing_frames"], 1)
        self.assertEqual(result["stale_gaps"], 2)
        self.assertFalse(result["passed"])

    def test_silent_and_reconnected_sockets(self):
        self.assertFalse(self.report.summary(5)["passed"])
        self.report.frame(3, sample(2)["timestamp"], "4", "800", "mph")
        self.report.errors += 1
        self.report.opened()
        self.report.frame(7, sample(0)["timestamp"], "5", "900", "mph")
        result = self.report.summary(8)
        self.assertEqual(result["connections"], 2)
        self.assertEqual(result["valid_frames"], 2)
        self.assertEqual(result["stale_gaps"], 2)
        self.assertFalse(result["passed"])

    def test_reject_bad_data(self):
        for speed, unit in [("NO DATA", "mph"), ("0", "km/h")]:
            with self.assertRaises(ValueError):
                Report().frame(1, sample(1)["timestamp"], speed, "800", unit)


class ProbeTest(unittest.IsolatedAsyncioTestCase):
    async def observe(self, source):
        async def handler(ws):
            for i in range(3):
                await ws.send(json.dumps(sample(i, source)))
            await ws.wait_closed()

        async with serve(handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            return await run(f"ws://127.0.0.1:{port}/ws", 1)

    async def test_stops_on_deadline_with_open_socket(self):
        result = await self.observe("simulated")
        self.assertTrue(result["passed"], result)
        self.assertEqual(result["valid_frames"], 3)
        self.assertEqual(result["pongs"], 1)

    async def test_reconnect_retains_failure(self):
        attempts = 0

        async def handler(ws):
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                await ws.close(1012)
                return
            await ws.send(json.dumps(sample(0)))
            await ws.send(json.dumps(sample(1)))
            await ws.wait_closed()

        async with serve(handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            result = await run(f"ws://127.0.0.1:{port}/ws", 2)
        self.assertEqual(result["connections"], 2)
        self.assertEqual(result["connection_errors"], 1)
        self.assertEqual(result["valid_frames"], 2)
        self.assertFalse(result["passed"])

    async def test_reject_live(self):
        with self.assertRaisesRegex(ValueError, "simulated"):
            await self.observe("live")
