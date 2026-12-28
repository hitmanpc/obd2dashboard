import { act, fireEvent, render, screen } from '@testing-library/react';
import App from './App';

const OriginalWebSocket = window.WebSocket;
let socket: TestSocket;

class TestSocket {
  static OPEN = 1;
  readyState = TestSocket.OPEN;
  send = vi.fn();
  close = vi.fn();
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: MessageEvent) => void;

  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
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
  vi.useFakeTimers();
  window.WebSocket = TestSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  window.WebSocket = OriginalWebSocket;
  vi.useRealTimers();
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
  act(() => { vi.advanceTimersByTime(3000); });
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
  act(() => { vi.advanceTimersByTime(2500); });
  socket.frame(frame);
  socket.frame({ ...frame, timestamp: 'invalid' });
  socket.frame({ SpeedUnit: 'knots', Speed: '60' });
  act(() => socket.onmessage?.(new MessageEvent('message', { data: '{' })));
  expect(screen.getByRole('status')).toHaveTextContent('Live');
  act(() => { vi.advanceTimersByTime(500); });
  expect(screen.getByRole('status')).toHaveTextContent('Stale');
  expect(screen.getByLabelText('Speed unavailable')).toBeInTheDocument();
  expect(screen.getByRole('button')).toHaveAccessibleName('Switch speed to mph');

  socket.frame({ ...frame, Speed: '16', timestamp: '2024-01-01T00:00:04Z' });
  expect(screen.getByRole('status')).toHaveTextContent('Live');
  expect(screen.getByLabelText('Speed 16 kilometers per hour')).toBeInTheDocument();
});

test('shows coolant, ECU voltage and fuel values and clears all three when stale', () => {
  render(<App />);
  act(() => socket.onopen?.());
  const base = { SpeedUnit: 'mph', Source: 'simulated' };
  socket.frame({ ...base, FuelLevel: '0', CoolantTemp: '-40', ModuleVoltage: '0' });
  expect(screen.getByText('0%')).toBeInTheDocument();
  expect(screen.getByText('-40°F')).toBeInTheDocument();
  expect(screen.getByText('0.00 V')).toBeInTheDocument();

  socket.frame({ ...base, FuelLevel: '52.5', CoolantTemp: '120', ModuleVoltage: '13.824' });
  expect(screen.getByText('53%')).toBeInTheDocument();
  expect(screen.getByText('248°F')).toBeInTheDocument();
  expect(screen.getByText('13.82 V')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAccessibleDescription(/ECU voltage 13.82 V/);

  act(() => { vi.advanceTimersByTime(3000); });
  expect(screen.getByRole('status')).toHaveTextContent('Stale');
  expect(screen.getByRole('img')).toHaveAccessibleDescription(/coolant unavailable, ECU voltage unavailable, fuel unavailable/);
  expect(screen.queryByText(/13.82 V|53%|248°F/)).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  socket.frame({ ...base, FuelLevel: '100', ModuleVoltage: 'NO DATA' });
  expect(screen.getByText('100%')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAccessibleDescription(/ECU voltage unavailable/);
  expect(screen.queryByText('0.00 V')).not.toBeInTheDocument();
  socket.frame({ ...base, ModuleVoltage: '12.3' });
  expect(screen.getByRole('status')).toHaveTextContent('Simulated');
  expect(screen.getByText('12.30 V')).toBeInTheDocument();
  expect(screen.getByLabelText('Fuel level unavailable')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('keeps the 6R80 selector independent of gear changes and never infers Drive', () => {
  render(<App />);
  act(() => socket.onopen?.());
  const base = { SpeedUnit: 'mph', Source: 'simulated' };
  for (const [selector, gear] of [['P', 'P'], ['R', 'R'], ['N', 'N'], ['D', '1'], ['D', '4'], ['D', '6'], ['S', '3']]) {
    socket.frame({ ...base, GearSelector: selector, Gear: gear });
    expect(screen.getByLabelText('Transmission in ' + selector)).toBeInTheDocument();
    expect(screen.getByLabelText('Selected gear ' + gear)).toBeInTheDocument();
  }
  socket.frame({ ...base, Gear: '4', DriveMode: 'D' });
  expect(screen.getByLabelText('Transmission selector unavailable')).toBeInTheDocument();
  expect(screen.getByLabelText('Selected gear 4')).toBeInTheDocument();
});
