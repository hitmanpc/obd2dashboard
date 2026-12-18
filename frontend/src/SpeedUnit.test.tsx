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
    this.frame({ Speed, SpeedUnit });
  }

  frame(sample: object) {
    const data = JSON.stringify(sample);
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
  expect(screen.getByRole('status')).toHaveTextContent('Stale');
  expect(screen.getByLabelText('Speed unavailable')).toBeInTheDocument();
  act(() => { jest.advanceTimersByTime(3000); });
  act(() => socket.onopen?.());
  socket.telemetry('62.1', 'mph');
  expect(button).toHaveAccessibleName('Switch speed to km/h');
  expect(screen.getByLabelText('Speed 62 miles per hour')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Source unknown');
  fireEvent.click(button);
  expect(socket.send).toHaveBeenCalledWith('toggle_speed_unit');
  expect(first.send).not.toHaveBeenCalled();
});

test('partial snapshots replace previous gauges, including on source changes', () => {
  render(<App />);
  act(() => socket.onopen?.());
  expect(screen.getByRole('status')).toHaveTextContent('Unavailable');
  socket.frame({ Source: 'simulated', SpeedUnit: 'mph', Speed: '63', RPM: '4250' });
  expect(screen.getByRole('status')).toHaveTextContent('Simulated');
  expect(screen.getByText('4250 RPM')).toBeInTheDocument();

  socket.frame({ Source: 'live', SpeedUnit: 'km/h', Speed: '0', CoolantTemp: '90' });
  expect(screen.getByRole('status')).toHaveTextContent('Live');
  expect(screen.getByLabelText('Tachometer unavailable')).toBeInTheDocument();
  expect(screen.getByLabelText('Speed 0 kilometers per hour')).toBeInTheDocument();
  expect(screen.getByLabelText('Coolant temperature 194 degrees Fahrenheit')).toBeInTheDocument();

  socket.frame({ Source: 'live', SpeedUnit: 'km/h' });
  expect(screen.getByRole('status')).toHaveTextContent('Unavailable');
  expect(screen.getByLabelText('Speed unavailable')).toBeInTheDocument();
});

test('replayed or invalid frames cannot prevent expiry, and a new sample restores readings', () => {
  render(<App />);
  act(() => socket.onopen?.());
  const frame = { Source: 'live', SpeedUnit: 'km/h', Speed: '15', timestamp: '2024-01-01T00:00:00Z' };
  socket.frame(frame);
  act(() => { jest.advanceTimersByTime(2500); });
  socket.frame(frame);
  socket.frame({ ...frame, timestamp: 'invalid' });
  socket.frame({ SpeedUnit: 'knots', Speed: '60' });
  act(() => socket.onmessage?.(new MessageEvent('message', { data: '{' })));
  expect(screen.getByRole('status')).toHaveTextContent('Live');
  act(() => { jest.advanceTimersByTime(500); });
  expect(screen.getByRole('status')).toHaveTextContent('Stale');
  expect(screen.getByLabelText('Speed unavailable')).toBeInTheDocument();
  expect(screen.getByRole('button')).toHaveAccessibleName('Switch speed to mph');

  socket.frame({ ...frame, Speed: '16', timestamp: '2024-01-01T00:00:04Z' });
  expect(screen.getByRole('status')).toHaveTextContent('Live');
  expect(screen.getByLabelText('Speed 16 kilometers per hour')).toBeInTheDocument();
});
