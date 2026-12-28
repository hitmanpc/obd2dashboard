import { fireEvent, render, screen, within } from '@testing-library/react';
import MustangDashboard from './components/MustangDashboard';
import { ObdData } from './types';

function cluster(data: ObdData, isStale = false) {
  return <MustangDashboard speedUnit="mph" data={{ Source: 'simulated', ...data }} isStale={isStale} />;
}

test('compares unrounded fuel and Celsius values and clears each warning independently', () => {
  const { rerender } = render(cluster({ FuelLevel: '10.01', CoolantTemp: '109.99' }));
  expect(screen.queryByRole('alert')).toBeNull();
  rerender(cluster({ FuelLevel: '10', CoolantTemp: '110', DiagnosticCode: 'P0301' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Simulated · High coolant temperature · Low fuel · DTC P0301');
  rerender(cluster({ FuelLevel: '0' }));
  expect(screen.getByRole('alert').textContent).toBe('Simulated · Low fuel');
  rerender(cluster({ 'Coolant Temp': '111' }));
  expect(screen.getByRole('alert').textContent).toBe('Simulated · High coolant temperature');
  rerender(cluster({ FuelLevel: '11', CoolantTemp: '109' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('ignores unavailable, malformed, stale and non-simulated warning inputs', () => {
  const warning = { FuelLevel: '1', CoolantTemp: '120', DiagnosticCode: 'P0301' };
  const { rerender } = render(cluster(warning, true));
  expect(screen.queryByRole('alert')).toBeNull();
  for (const data of [
    { ...warning, Source: 'live' as const },
    { ...warning, Source: undefined },
    { FuelLevel: '-1', CoolantTemp: '216', DiagnosticCode: 'P0000' },
    { FuelLevel: '', CoolantTemp: '115°C', DiagnosticCode: 'NO DATA' },
    {},
  ]) {
    rerender(cluster(data));
    expect(screen.queryByRole('alert')).toBeNull();
  }
});

test('shows a charging fault only on the explicit simulated fault flag', () => {
  const { rerender } = render(cluster({ ModuleVoltage: '10' }));
  expect(screen.queryByRole('alert')).toBeNull();
  rerender(cluster({ ChargingFault: '1' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Charging fault');
  rerender(cluster({ ChargingFault: '1' }, true));
  expect(screen.queryByRole('alert')).toBeNull();
  rerender(cluster({ ChargingFault: '1', Source: 'live' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('prioritizes simulated alerts and keeps the complete list available on demand', () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  try {
    const warnings = [
      { severity: 'advisory', message: 'Low fuel' },
      { severity: 'critical', message: 'Low oil pressure' },
      { severity: 'warning', message: 'High oil temperature' },
      { severity: 'critical', message: 'High cylinder head temperature' },
    ];
    const frame = { SimulationMode: 'city', SimulationAlerts: JSON.stringify(warnings) };
    const { rerender } = render(cluster(frame));
    expect(screen.getByRole('alert')).toHaveTextContent('critical · Low oil pressure');
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Show all simulated alerts (4)' }));
    open();
    const list = within(screen.getByRole('dialog'));
    const messages = list.getAllByRole('listitem').map(item => item.textContent);
    expect(messages).toEqual([
      'critical Low oil pressure', 'critical High cylinder head temperature',
      'warning High oil temperature', 'advisory Low fuel',
    ]);
    fireEvent.click(list.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    open();
    rerender(cluster(frame, true));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(cluster({ ...frame, Source: 'live' }));
    expect(screen.queryByRole('alert')).toBeNull();
  } finally {
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  }
});

test('replaces the leading alert as simultaneous faults escalate and recover', () => {
  const coolant = { severity: 'warning', message: 'High coolant temperature' };
  const pressure = { severity: 'critical', message: 'Low oil pressure' };
  const fault = { severity: 'advisory', message: 'DTC P0301' };
  const frame = (...alerts: typeof coolant[]) => cluster({
    SimulationMode: 'manual', RPM: '1500', SimulationAlerts: JSON.stringify(alerts),
  });
  const { rerender } = render(frame(coolant, fault));
  expect(screen.getByRole('alert')).toHaveTextContent('warning · High coolant temperature');
  rerender(frame(coolant, fault, pressure));
  expect(screen.getByRole('alert')).toHaveTextContent('critical · Low oil pressure');
  expect(screen.getByRole('button', { name: 'Show all simulated alerts (3)' })).toBeInTheDocument();
  rerender(frame(coolant, fault));
  expect(screen.getByRole('alert')).toHaveTextContent('warning · High coolant temperature');
  rerender(frame(fault));
  expect(screen.getByRole('alert')).toHaveTextContent('advisory · DTC P0301');
  rerender(frame());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: /Show all simulated alerts/ })).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Simulated');
});

test('authoritative remote alerts suppress legacy thresholds, including empty and malformed lists', () => {
  const frame = { SimulationMode: 'manual', FuelLevel: '1', CoolantTemp: '120' };
  const { rerender } = render(cluster(frame));
  expect(screen.getByRole('alert')).toHaveTextContent('Low fuel');
  for (const SimulationAlerts of ['[]', 'bad', '{}', '[null,{"severity":"fake","message":"Error"}]']) {
    rerender(cluster({ ...frame, SimulationAlerts }));
    expect(screen.queryByRole('alert')).toBeNull();
  }
});

test('keeps oil, engine and head readings separate and clears unsupported converter data', () => {
  const frame = {
    SimulationMode: 'manual', OilTemp: '222', EngineTemp: '188',
    HeadTemp: '212', ConverterSlip: '15', ConverterLocked: '0',
  };
  const { rerender } = render(cluster(frame));
  expect(screen.getByLabelText('Oil temperature 222 degrees Fahrenheit')).toBeInTheDocument();
  expect(screen.getByText('OIL TEMP')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAccessibleDescription(
    /cylinder head temperature 212 degrees Fahrenheit, converter slip 15 RPM, converter Unlocked/);
  rerender(cluster({ ...frame, OilTemp: undefined, HeadTemp: 'invalid', ConverterSlip: undefined }));
  expect(screen.getByLabelText('Oil temperature unavailable')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAccessibleDescription(
    /cylinder head temperature unavailable, converter slip unavailable, converter lock unavailable/);
  rerender(cluster({ ...frame, Source: 'live' }));
  expect(screen.getByLabelText('Engine temperature 188 degrees Fahrenheit')).toBeInTheDocument();
  expect(screen.queryByText('OIL TEMP')).toBeNull();
  expect(screen.queryByText('CHT')).toBeNull();
});
