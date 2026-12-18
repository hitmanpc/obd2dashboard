import { act, renderHook } from '@testing-library/react';
import { getWebSocketUrl, useWebSocket } from './useWebSocket';

test.each([
  ['http://localhost:3000/', true, 'ws://localhost:8000/ws'],
  ['http://raspberrypi.local:3000/', true, 'ws://raspberrypi.local:8000/ws'],
  ['http://192.168.1.42:3000/', false, 'ws://192.168.1.42:3000/ws'],
  ['https://pi.local/dashboard', false, 'wss://pi.local/ws'],
] as const)('routes telemetry from %s', (page, development, expected) => {
  expect(getWebSocketUrl(new URL(page), development)).toBe(expected);
});

describe('WebSocket recovery', () => {
  const original = window.WebSocket;
  const createSocket = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    createSocket.mockImplementation(() => ({
      onclose: null,
      onmessage: null,
      close: jest.fn(),
    }));
    window.WebSocket = createSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    window.WebSocket = original;
    jest.useRealTimers();
  });

  test('receives telemetry after reconnect and cancels a pending retry on unmount', () => {
    const { result, unmount } = renderHook(useWebSocket);
    const first = createSocket.mock.results[0].value;
    act(() => {
      first.onclose();
      jest.advanceTimersByTime(3000);
    });
    expect(createSocket).toHaveBeenCalledTimes(2);
    const second = createSocket.mock.results[1].value;
    act(() => second.onmessage(new MessageEvent('message', {
      data: JSON.stringify({ RPM: '850', SpeedUnit: 'mph' }),
    })));
    expect(result.current.data.RPM).toBe('850');
    expect(result.current.speedUnit).toBe('mph');
    act(() => second.onclose());
    unmount();
    jest.advanceTimersByTime(3000);
    expect(createSocket).toHaveBeenCalledTimes(2);
    expect(second.close).toHaveBeenCalledTimes(1);
  });
});
