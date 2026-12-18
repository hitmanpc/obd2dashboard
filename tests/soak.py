"""Observe simulated /ws snapshots without changing the dashboard or its units."""

import argparse
import asyncio
from contextlib import suppress
from datetime import datetime, timezone
import json
import math
import re
from statistics import median
import time

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidHandshake


def distribution(values):
    if not values:
        return None
    ordered = sorted(values)
    return {"median": round(median(ordered), 3),
            "p95": round(ordered[math.ceil(len(ordered) * .95) - 1], 3),
            "max": round(ordered[-1], 3)}


class Report:
    def __init__(self):
        self.started = datetime.now(timezone.utc).isoformat()
        self.connections = self.errors = self.missed_pongs = 0
        self.valid = self.missing = self.repeated = 0
        self.previous_timestamp = self.first_valid = self.last_valid = None
        self.intervals = []
        self.rtt = []

    def opened(self):
        self.connections += 1
        # The backend clock can change across restarts. Keep the client gap.
        self.previous_timestamp = None

    def frame(self, elapsed, timestamp, speed, rpm, unit):
        if unit != 'mph':
            raise ValueError('Expected the default mph socket')
        sampled = datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
        if sampled.tzinfo is None:
            raise ValueError('Expected timestamp with timezone')
        if self.previous_timestamp is not None and sampled <= self.previous_timestamp:
            self.repeated += 1
            return
        self.previous_timestamp = sampled
        if speed is None or rpm is None:
            self.missing += 1
            return
        if not (re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', speed) and re.fullmatch(r'[0-9]+', rpm)):
            raise ValueError('Invalid simulated speed or RPM')
        if self.last_valid is not None:
            self.intervals.append((elapsed - self.last_valid) * 1000)
        else:
            self.first_valid = elapsed
        self.last_valid = elapsed
        self.valid += 1

    def summary(self, elapsed):
        # Include silent periods at the edges, even if no subsequent frame arrived.
        silence = [elapsed] if not self.valid else [self.first_valid, elapsed - self.last_valid]
        stale = sum(s >= 3 for s in silence) + sum(ms >= 3000 for ms in self.intervals)
        return dict(started_utc=self.started, seconds=round(elapsed, 3),
                    connections=self.connections, connection_errors=self.errors,
                    valid_frames=self.valid, missing_frames=self.missing,
                    out_of_order_or_duplicate=self.repeated, stale_gaps=stale,
                    interarrival_ms=distribution(self.intervals), pongs=len(self.rtt),
                    missed_pongs=self.missed_pongs, ping_rtt_ms=distribution(self.rtt),
                    passed=bool(self.valid >= 2 and self.rtt and not (
                        self.errors or self.missed_pongs or self.missing or self.repeated or stale)))


async def measure_ping(ws, report):
    while True:
        pong = await ws.ping()
        try:
            report.rtt.append(1000 * await asyncio.wait_for(pong, 2))
        except asyncio.TimeoutError:
            report.missed_pongs += 1
        await asyncio.sleep(5)


async def observe(url, report, start):
    while True:
        try:
            async with connect(url, open_timeout=5, close_timeout=1, ping_interval=None) as ws:
                report.opened()
                probe = asyncio.create_task(measure_ping(ws, report))
                try:
                    while True:
                        data = json.loads(await asyncio.wait_for(ws.recv(), 5))
                        if data.get('Source') != 'simulated':
                            raise ValueError('Expected simulated telemetry. Check the endpoint.')
                        report.frame(time.monotonic() - start, data['timestamp'],
                                     data.get('Speed'), data.get('RPM'), data.get('SpeedUnit'))
                finally:
                    probe.cancel()
                    with suppress(asyncio.CancelledError, ConnectionClosed):
                        await probe
        except (ConnectionClosed, InvalidHandshake, OSError, asyncio.TimeoutError):
            report.errors += 1
            await asyncio.sleep(1)


async def run(url, seconds):
    report = Report()
    start = time.monotonic()
    try:
        await asyncio.wait_for(observe(url, report, start), seconds)
    except asyncio.TimeoutError:
        pass
    return report.summary(time.monotonic() - start)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='Dashboard WebSocket URL including /ws')
    parser.add_argument('--seconds', type=int, default=1800)
    args = parser.parse_args()
    if args.seconds <= 0:
        parser.error('--seconds must be positive')
    result = asyncio.run(run(args.url, args.seconds))
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result['passed'] else 1)
