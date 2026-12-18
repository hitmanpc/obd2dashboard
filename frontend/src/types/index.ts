// filepath: frontend/src/types/index.ts
export interface ObdData {
  RPM?: string;
  Speed?: string;
  Throttle?: string;
  'Coolant Temp'?: string;
  CoolantTemp?: string;
  OilTemp?: string;
  OilPressure?: string;
  TransTemp?: string;
  EngineTemp?: string;
  Gear?: string;
  DriveMode?: string;
  Odometer?: string;
  FuelLevel?: string;
  ModuleVoltage?: string;
  RangeToEmpty?: string;
  GearSelector?: string;
  SpeedUnit?: string;
  Source?: 'live' | 'simulated';
  timestamp?: string;
  [key: string]: string | undefined;
}

export type SpeedUnit = 'km/h' | 'mph';

export interface WebSocketHookReturn {
  data: ObdData;
  isStale: boolean;
  isConnected: boolean;
  speedUnit: SpeedUnit;
  toggleSpeedUnit: () => void;
}

export interface RPMGaugeProps {
  rpm?: string;
}

export interface InfoPanelProps {
  data: ObdData;
}

export interface ControlPanelProps {
  speedUnit: SpeedUnit;
  onToggleSpeedUnit: () => void;
  isConnected: boolean;
}

export interface GaugeInfo {
  color: string;
  zone: string;
}
