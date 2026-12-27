import { render, screen } from '@testing-library/react';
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
