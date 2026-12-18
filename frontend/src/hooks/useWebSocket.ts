import { useEffect, useRef, useState } from 'react';
import { ObdData, SpeedUnit, WebSocketHookReturn } from '../types';

const STALE_AFTER_MS = 3000;
const UNIT_KEY = 'obd2dashboard.speedUnit';

const KIOSK_UNIT = 'http://127.0.0.1:3081/unit';

export function isLocalKiosk(location: URL): boolean {
  return location.origin === 'http://127.0.0.1:3000' && location.searchParams.get('kiosk') === '1';
}

function readUnit(key: string): SpeedUnit | undefined {
  try {
    const unit = localStorage.getItem(key);
    if (unit === 'km/h' || unit === 'mph') return unit;
  } catch {
    // Try the local kiosk helper when storage is disabled.
  }
}

export function getWebSocketUrl(location: Pick<Location, 'href' | 'protocol'>, development: boolean): string {
  const url = new URL('/ws', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  // The React dev server uses its own /ws for hot reload. Production uses Nginx.
  if (development) url.port = '8000';
  return url.toString();
}

export const useWebSocket = (): WebSocketHookReturn => {
  const [data, setData] = useState<ObdData>({});
  const [isStale, setIsStale] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const speedUnit: SpeedUnit = data.SpeedUnit === 'km/h' ? 'km/h' : 'mph';
  const ws = useRef<WebSocket | null>(null);

  const toggleSpeedUnit = (): void => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send('toggle_speed_unit');
    }
  };

  useEffect(() => {
    const url = new URL(getWebSocketUrl(window.location, process.env.NODE_ENV === 'development'));
    const kiosk = isLocalKiosk(new URL(window.location.href));
    const key = kiosk ? UNIT_KEY + '.kiosk' : UNIT_KEY;
    const saved = readUnit(key);
    let preference: SpeedUnit = saved ?? 'mph';
    let pendingSave = Promise.resolve();
    const controller = new AbortController();
    let reconnectTimer: number | undefined;
    let expiryTimer: number | undefined;

    const expire = () => {
      window.clearTimeout(expiryTimer);
      setIsStale(true);
      setData(({ SpeedUnit }) => ({ SpeedUnit }));
    };

    const connect = () => {
      if (preference === 'km/h') url.searchParams.set('unit', preference);
      else url.searchParams.delete('unit');
      const socket = new WebSocket(url.toString());
      let lastSample = -Infinity;
      ws.current = socket;

      socket.onopen = () => setIsConnected(true);
      socket.onmessage = (event: MessageEvent) => {
        let frame: ObdData;
        try {
          frame = JSON.parse(event.data);
        } catch {
          return;
        }
        if (frame?.SpeedUnit !== 'mph' && frame?.SpeedUnit !== 'km/h') return;

        // Use elapsed browser time, since the Pi clock may be out of sync.
        // When timestamps exist, replayed samples must not reset the timer.
        if (frame.timestamp !== undefined) {
          if (typeof frame.timestamp !== 'string') return;
          const sampled = Date.parse(frame.timestamp);
          if (!Number.isFinite(sampled) || sampled <= lastSample) return;
          lastSample = sampled;
        }

        // Save only the unit confirmed by a valid server snapshot.
        if (frame.SpeedUnit !== preference) {
          preference = frame.SpeedUnit;
          if (kiosk) {
            const body = preference;
            // Preserve confirmation order even when the driver toggles rapidly.
            pendingSave = pendingSave.then(async () => {
              try {
                await fetch(KIOSK_UNIT, { method: 'POST', body, keepalive: true });
              } catch {
                // The local launcher may predate the preference helper.
              }
            });
          }
          try {
            localStorage.setItem(key, preference);
          } catch {
            // Restricted browser storage still allows in-page reconnects.
          }
        }
        window.clearTimeout(expiryTimer);
        expiryTimer = window.setTimeout(expire, STALE_AFTER_MS);
        setIsStale(false);
        // Each frame is a snapshot. Never carry a missing PID into the next one.
        setData(frame);
      };

      socket.onclose = () => {
        socket.onmessage = null;
        if (expiryTimer !== undefined) expire();
        setIsConnected(false);
        reconnectTimer = window.setTimeout(connect, 3000);
      };
    };

    let disposed = false;
    if (kiosk && !saved) {
      const timeout = window.setTimeout(() => controller.abort(), 1000);
      fetch(KIOSK_UNIT, { signal: controller.signal })
        .then(response => response.ok ? response.text() : '')
        .then(unit => {
          if (unit === 'km/h' || unit === 'mph') preference = unit;
        })
        .catch(() => { /* Continue with mph if the helper is offline. */ })
        .finally(() => {
          window.clearTimeout(timeout);
          if (!disposed) connect();
        });
    } else {
      connect();
    }
    return () => {
      disposed = true;
      controller.abort();
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(expiryTimer);
      if (ws.current) {
        ws.current.onclose = null;
        ws.current.onmessage = null;
        ws.current.onopen = null;
        ws.current.close();
        ws.current = null;
      }
    };
  }, []);

  return { data, speedUnit, toggleSpeedUnit, isConnected, isStale };
};
