from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from threading import Thread
import unittest

from ignition_bench import ORIGIN, Status, Switch


class BenchTest(unittest.TestCase):
    def test_bounce_and_recovery(self):
        switch = Switch()
        for instant, closed, expected in [
            (0, True, None), (.1, True, True), (.2, False, True),
            (.23, True, True), (.3, False, True), (.4, False, False),
            (.5, True, False), (.6, True, True)
        ]:
            switch.sample(closed, instant)
            self.assertIs(switch.value, expected)

    def test_read_only_loopback(self):
        with ThreadingHTTPServer(("127.0.0.1", 0), Status) as server:
            server.switch = Switch()
            worker = Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                def request(method="GET", origin=ORIGIN, path="/switch", **extra):
                    client = HTTPConnection(*server.server_address, timeout=2)
                    client.request(method, path, headers={"Origin": origin, **extra})
                    response = client.getresponse()
                    body = response.read()
                    client.close()
                    return response.status, body

                self.assertEqual(request()[0], 503)
                for closed, value in [(False, b"OFF"), (True, b"ON")]:
                    server.switch.value = closed
                    self.assertEqual(request(), (200, value))
                self.assertEqual(request(origin="http://example.com")[0], 403)
                self.assertEqual(request(Host="example.com")[0], 403)
                self.assertEqual(request(path="/desktop")[0], 403)
                self.assertEqual(request(method="POST")[0], 501)
            finally:
                server.shutdown()
                worker.join()
