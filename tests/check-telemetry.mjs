// Node 22. Exercise the dashboard's Nginx WebSocket proxy, not the backend port.
import assert from 'node:assert/strict';

const source = process.argv[2];
assert.ok(['simulated', 'live'].includes(source), 'Expected simulated or live');
const url = new URL('http://react_frontend:3000');
const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
assert.equal(response.status, 200);
assert.match(await response.text(), /id="root"/);
const ws = new WebSocket(new URL('/ws', url).href.replace(/^http/, 'ws'));
const timeout = setTimeout(() => {
  console.error('Timed out waiting for fresh', source, 'readings through /ws');
  process.exit(1);
}, 45000);

let first;
let verified = false;
ws.addEventListener('message', ({ data }) => {
  const frame = JSON.parse(data);
  assert.equal(frame.Source, source);
  const timestamp = Date.parse(frame.timestamp);
  assert.ok(Number.isFinite(timestamp));
  // Some vehicles advertise only one of the fast PIDs.
  if (frame.Speed === undefined && frame.RPM === undefined) return;
  if (source === 'simulated' && (frame.Speed === undefined || frame.RPM === undefined)) return;
  if (frame.Speed !== undefined) assert.match(frame.Speed, /^\d+(\.\d+)?$/);
  if (frame.RPM !== undefined) assert.match(frame.RPM, /^\d+$/);
  if (first === undefined) {
    assert.equal(frame.SpeedUnit, 'mph');
    first = timestamp;
    ws.send('toggle_speed_unit');
  } else if (frame.SpeedUnit === 'km/h' && timestamp > first) {
    verified = true;
    console.log(source, 'telemetry and unit switch verified through /ws');
    ws.close();
  }
});
ws.addEventListener('error', event => {
  console.error('WebSocket error:', event.message);
  process.exit(1);
});
ws.addEventListener('close', () => {
  clearTimeout(timeout);
  assert.ok(verified, 'WebSocket closed before the unit switch was verified');
});
