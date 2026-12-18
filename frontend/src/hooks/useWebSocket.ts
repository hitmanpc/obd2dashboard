import { useEffect, useRef, useState } from 'react';
import { ObdData, SpeedUnit, WebSocketHookReturn } from '../types';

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
    const { protocol, host, hostname } = window.location;
    const wsUrl = protocol === 'https:' ? `wss://${host}/ws` : `ws://${hostname}:8000/ws`;
    let reconnectTimer: number;

    const connect = () => {
      const socket = new WebSocket(wsUrl);
      ws.current = socket;

      socket.onopen = () => setIsConnected(true);
      socket.onmessage = (event: MessageEvent) => {
        try {
          const newData: ObdData = JSON.parse(event.data);
          if (newData.SpeedUnit === 'mph' || newData.SpeedUnit === 'km/h') {
            setData(newData);
          }
        } catch {
          console.error('Failed to parse message:', event.data);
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
        ws.current.close();
        ws.current = null;
      }
    };
  }, []);

  return { data, speedUnit, toggleSpeedUnit, isConnected };
};