import { useEffect, useState } from 'react';
import { ObdData, SpeedUnit } from '../types';

// Four seconds per step. These are display fixtures, independent of PID support.
const steps: ObdData[] = [
  { FuelLevel: '100' },
  { GearSelector: 'R', Gear: 'R', Speed: '3' },
  { GearSelector: 'N', Gear: 'N' },
  ...Array.from({ length: 6 }, (_, i) => ({
    GearSelector: 'D', Gear: String(i + 1), Speed: String(10 * (i + 1)),
    RPM: String(2150 + i * 350), TransTemp: String(178 + i * 3),
    OilPressure: String(39 + i * 4), EngineTemp: String(202 + i * 2),
  })),
  { GearSelector: 'S', Gear: '4', DriveMode: 'S+', Speed: '60', RPM: '5500' },
  { FuelLevel: '11', CoolantTemp: '109' },
  { FuelLevel: '10' },
  { CoolantTemp: '110' },
  { FuelLevel: '0', CoolantTemp: '115', DiagnosticCode: 'P0301' },
];

function snapshot(step: number, unit: SpeedUnit): ObdData {
  // End with only RPM to check that all other instruments and alerts clear.
  if (step === steps.length) return { Source: 'simulated', RPM: '800' };
  const frame: ObdData = {
    Source: 'simulated', GearSelector: 'P', Gear: 'P', Speed: '0', RPM: '750',
    FuelLevel: '65', CoolantTemp: '90', ModuleVoltage: '14.2', OilPressure: '35',
    EngineTemp: '200', TransTemp: '175', Odometer: '12345', ...steps[step],
  };
  frame.RangeToEmpty = String(Math.round(Number(frame.FuelLevel) * 3.4));
  if (unit === 'km/h') {
    for (const field of ['Speed', 'Odometer', 'RangeToEmpty']) {
      frame[field] = (Number(frame[field]) * 1.609344).toFixed(1);
    }
  }
  return frame;
}

export function useGaugeTest(allowed: boolean, unit: SpeedUnit) {
  const [step, setStep] = useState<number | null>(null);
  const running = allowed && step !== null;
  useEffect(() => {
    if (!allowed) setStep(null);
    if (!running) return;
    const timer = window.setInterval(() => {
      setStep(current => current === null || current === steps.length ? null : current + 1);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [allowed, running]);

  return {
    preview: running ? snapshot(step, unit) : null,
    toggle: () => setStep(running ? null : 0),
  };
}
