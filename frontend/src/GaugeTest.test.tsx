import { act, fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { isLocalKiosk, useWebSocket } from './hooks/useWebSocket';
import { WebSocketHookReturn } from './types';

jest.mock('./hooks/useWebSocket');
const feed: WebSocketHookReturn = {
  data: { Source: 'simulated', Speed: '42', RPM: '2260' },
  speedUnit: 'mph', isConnected: true, isStale: false, toggleSpeedUnit: jest.fn(),
};

function settings() {
  fireEvent.keyDown(window, { ctrlKey: true, altKey: true, code: 'KeyD' });
}

function startTest() {
  settings();
  fireEvent.click(screen.getByRole('button', { name: 'Run gauge test' }));
}

function advance(seconds = 4) {
  act(() => { jest.advanceTimersByTime(seconds * 1000); });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(isLocalKiosk).mockReturnValue(true);
  jest.mocked(useWebSocket).mockReturnValue(feed);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(() => {
  jest.useRealTimers();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

test('runs a complete minute, including 6R80 shifts, boundary warnings and missing signals', () => {
  render(<App />);
  startTest();
  expect(screen.getByRole('status')).toHaveTextContent('Gauge test');
  expect(screen.getByText('100%')).toBeInTheDocument();
  for (const selector of ['P', 'R', 'N']) {
    expect(screen.getByLabelText('Transmission in ' + selector)).toBeInTheDocument();
    advance();
  }
  for (let gear = 1; gear <= 6; gear++) {
    expect(screen.getByLabelText('Transmission in D')).toBeInTheDocument();
    expect(screen.getByLabelText('Selected gear ' + gear)).toBeInTheDocument();
    expect(screen.getByRole('img')).not.toHaveAccessibleDescription(/unavailable/);
    advance();
  }
  expect(screen.getByLabelText('Transmission in S')).toBeInTheDocument();
  advance();
  expect(screen.queryByRole('alert')).toBeNull();
  advance();
  expect(screen.getByRole('alert')).toHaveTextContent(/^Simulated · Low fuel$/);
  advance();
  expect(screen.getByRole('alert')).toHaveTextContent(/^Simulated · High coolant temperature$/);
  advance();
  expect(screen.getByRole('alert')).toHaveTextContent('High coolant temperature · Low fuel · DTC P0301');
  advance();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByLabelText('Speed unavailable')).toBeInTheDocument();
  advance();
  expect(screen.getByLabelText('Speed 42 miles per hour')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Simulated');
});

test('converts distances without resetting the test and stops on the latest snapshot', () => {
  const { rerender } = render(<App />);
  startTest();
  advance(12);
  jest.mocked(useWebSocket).mockReturnValue({ ...feed, speedUnit: 'km/h',
    data: { ...feed.data, Speed: '89' } });
  rerender(<App />);
  expect(screen.getByRole('img')).toHaveAccessibleDescription(/16 kilometers per hour.*19867[.]4 km.*356 km/);
  settings();
  fireEvent.click(screen.getByRole('button', { name: 'Stop gauge test' }));
  expect(screen.getByLabelText('Speed 89 kilometers per hour')).toBeInTheDocument();
});

test.each<Partial<WebSocketHookReturn>>([
  { isConnected: false }, { isStale: true }, { data: { Source: 'simulated' } },
  { data: { ...feed.data, Source: 'live' } },
])('cancels the test when the underlying feed changes to %j', change => {
  const { rerender } = render(<App />);
  startTest();
  advance(52);
  jest.mocked(useWebSocket).mockReturnValue({ ...feed, ...change });
  rerender(<App />);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('Gauge test')).toBeNull();
  jest.mocked(useWebSocket).mockReturnValue(feed);
  rerender(<App />);
  expect(screen.getByLabelText('Speed 42 miles per hour')).toBeInTheDocument();
});

test('keeps the gauge test off LAN dashboards', () => {
  jest.mocked(isLocalKiosk).mockReturnValue(false);
  render(<App />);
  settings();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('remote ignition takes over local tests, blanks after 15 s and restores on ACC', () => {
  const { rerender } = render(<App />);
  startTest();
  function update(Ignition: string, change: Partial<WebSocketHookReturn> = {}) {
    jest.mocked(useWebSocket).mockReturnValue({ ...feed, ...change,
      data: { ...feed.data, SimulationMode: 'manual', Ignition, ...change.data } });
    rerender(<App />);
  }
  update('RUN');
  expect(screen.getByRole('status')).toHaveTextContent('SimulatedRUN');
  settings();
  expect(screen.queryByText('Run gauge test')).toBeNull();
  expect(screen.queryByText('Run ignition test')).toBeNull();
  fireEvent.click(screen.getByText('Cancel'));

  update('OFF');
  advance(10);
  update('OFF');
  expect(screen.getByRole('timer')).toHaveTextContent('Display off in 5 s');
  update('START');
  expect(screen.queryByRole('timer')).toBeNull();
  update('OFF');
  advance(15);
  expect(screen.getByRole('timer')).toHaveAttribute('data-blank', 'true');
  update('ACC');
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('ACC');

  for (const change of [{ isStale: true }, { isConnected: false }, { data: { Source: 'live' as const } },
    { data: { SimulationMode: undefined } }, { data: { Ignition: undefined } }]) {
    update('OFF');
    expect(screen.getByRole('timer')).toBeInTheDocument();
    update('OFF', change);
    expect(screen.queryByRole('timer')).toBeNull();
  }
});

test('night mode survives dashboard reload in the same browser', () => {
  const view = render(<App />);
  const toggle = () => screen.getByRole('switch', { name: 'Night mode' });
  fireEvent.click(toggle());
  expect(screen.getByRole('main')).toHaveAttribute('data-night', 'true');
  view.unmount();
  render(<App />);
  expect(toggle()).toBeChecked();
  fireEvent.click(toggle());
  expect(screen.getByRole('main')).toHaveAttribute('data-night', 'false');
  localStorage.removeItem('dashboard-night-mode');
});

test('uses playback time for shutdown after reload, including pause, fast forward and recovery', () => {
  function update(SimulationOffSeconds: string, Ignition = 'OFF') {
    jest.mocked(useWebSocket).mockReturnValue({ ...feed, data: {
      ...feed.data, SimulationMode: 'shutdown', Ignition, SimulationOffSeconds,
    } });
  }
  update('2.5');
  const { rerender } = render(<App />);
  settings();
  expect(screen.getByRole('dialog')).toHaveTextContent('Exit to desktop');
  expect(screen.queryByRole('switch')).toBeNull();
  fireEvent.click(screen.getByText('Cancel'));
  advance(20);
  expect(screen.getByRole('timer')).toHaveTextContent('Display off in 13 s');
  update('15');
  rerender(<App />);
  expect(screen.getByRole('timer')).toHaveAttribute('data-blank', 'true');
  update('0', 'ACC');
  rerender(<App />);
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.getByRole('switch')).toBeInTheDocument();
});
