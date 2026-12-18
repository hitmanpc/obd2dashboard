import { act, fireEvent, render, screen } from '@testing-library/react';
import App from './App';

const OriginalWebSocket = window.WebSocket;
let socket: TestSocket;

class TestSocket {
  static OPEN = 1;
  readyState = TestSocket.OPEN;
  send = jest.fn();
  close = jest.fn();
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: MessageEvent) => void;

  constructor() {
    socket = this;
  }

  telemetry(Speed: string, SpeedUnit: string) {
    const data = JSON.stringify({ Speed, SpeedUnit });
    act(() => this.onmessage?.(new MessageEvent('message', { data })));
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  window.WebSocket = TestSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  window.WebSocket = OriginalWebSocket;
  jest.useRealTimers();
});

test('sends one command and waits for matching speed and unit telemetry', () => {
  render(<App />);
  const button = screen.getByRole('button', { name: 'Switch speed to km/h' });
  expect(button).toBeDisabled();

  act(() => socket.onopen?.());
  socket.telemetry('62.1', 'mph');
  fireEvent.click(button);
  expect(socket.send).toHaveBeenCalledTimes(1);
  expect(socket.send).toHaveBeenCalledWith('toggle_speed_unit');
  expect(screen.getByLabelText('Speed 62 miles per hour')).toBeInTheDocument();

  socket.telemetry('100', 'km/h');
  expect(screen.getByLabelText('Speed 100 kilometers per hour')).toBeInTheDocument();
  expect(screen.getByText('260')).toBeInTheDocument();
  expect(button).toHaveAccessibleName('Switch speed to mph');
  fireEvent.click(button);
  expect(socket.send).toHaveBeenCalledTimes(2);
  socket.telemetry('62.1', 'mph');
  expect(screen.queryByText('260')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Speed 62 miles per hour')).toBeInTheDocument();
});

test('disables the control on disconnect and uses the new socket after reconnect', () => {
  render(<App />);
  const button = screen.getByRole('button');
  act(() => socket.onopen?.());
  socket.telemetry('100', 'km/h');
  const first = socket;
  act(() => first.onclose?.());
  expect(button).toBeDisabled();
  act(() => { jest.advanceTimersByTime(3000); });
  act(() => socket.onopen?.());
  socket.telemetry('62.1', 'mph');
  expect(button).toHaveAccessibleName('Switch speed to km/h');
  fireEvent.click(button);
  expect(socket.send).toHaveBeenCalledWith('toggle_speed_unit');
  expect(first.send).not.toHaveBeenCalled();
});
