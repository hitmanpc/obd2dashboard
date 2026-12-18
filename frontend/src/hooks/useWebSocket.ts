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
  const [isConnected, setIsConnected] = useState(false);
  const speedUnit: SpeedUnit = data.SpeedUnit === 'km/h' ? 'km/h' : 'mph';
  const ws = useRef<WebSocket | null>(null);

  const toggleSpeedUnit = (): void => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send('toggle_speed_unit');
    }
  };

  useEffect(() => {
    const url = getWebSocketUrl(window.location, process.env.NODE_ENV === 'development');
    let reconnectTimer: number | undefined;

    const connect = () => {
      const socket = new WebSocket(url);
      ws.current = socket;

      socket.onopen = () => setIsConnected(true);
      socket.onmessage = (event: MessageEvent) => {
        try {
          const newData: ObdData = JSON.parse(event.data);
          if (newData.SpeedUnit === 'mph' || newData.SpeedUnit === 'km/h') {
            setData(newData);
          }
        } catch (error) {
          console.error('Failed to parse message:', error);
        }
      };

      socket.onclose = () => {
        setIsConnected(false);
        reconnectTimer = window.setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      window.clearTimeout(reconnectTimer);
      if (ws.current) {
        ws.current.onclose = null;
        ws.current.onmessage = null;
        ws.current.onopen = null;
        ws.current.close();
        ws.current = null;
      }
    };
  }, []);

  return { data, speedUnit, toggleSpeedUnit, isConnected };
};
