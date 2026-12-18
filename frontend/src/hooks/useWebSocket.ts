import { useEffect, useRef, useState } from 'react';
import { ObdData, SpeedUnit, WebSocketHookReturn } from '../types';

export function getWebSocketUrl(location: Pick<Location, 'href' | 'protocol'>, development: boolean): string {
  const url = new URL('/ws', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  // The React dev server uses its own /ws for hot reload. Production uses Nginx.
  if (development) url.port = '8000';
  return url.toString();
}

export const useWebSocket = (): WebSocketHookReturn => {
  const [data, setData] = useState<ObdData>({});
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>('km/h');
  const ws = useRef<WebSocket | null>(null);

  const toggleSpeedUnit = (): void => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send('toggle_speed_unit');
      console.log('Sent toggle_speed_unit to backend');
    } else {
      console.warn('WebSocket not open, cannot toggle speed unit');
    }
  };

  useEffect(() => {
    const url = getWebSocketUrl(window.location, process.env.NODE_ENV === 'development');
    let retry: number | undefined;

    const connect = () => {
      const socket = new WebSocket(url);
      ws.current = socket;

      socket.onmessage = (event: MessageEvent) => {
        try {
          const newData: ObdData = JSON.parse(event.data);
          setData(newData);
          if (newData.SpeedUnit === 'mph' || newData.SpeedUnit === 'km/h') {
            setSpeedUnit(newData.SpeedUnit);
          }
        } catch (error) {
          console.error('Failed to parse message:', error);
        }
      };

      socket.onclose = () => {
        retry = window.setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      window.clearTimeout(retry);
      if (ws.current) {
        ws.current.onclose = null;
        ws.current.onmessage = null;
        ws.current.close();
        ws.current = null;
      }
    };
  }, []);

  return { data, speedUnit, toggleSpeedUnit };
};
