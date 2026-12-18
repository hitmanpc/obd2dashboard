import React from 'react';
import { ControlPanelProps } from '../types';

const ControlPanel: React.FC<ControlPanelProps> = ({
  speedUnit,
  onToggleSpeedUnit,
  isConnected,
}) => (
  <button
    type="button"
    className="speed-toggle"
    aria-label={`Switch speed to ${speedUnit === 'mph' ? 'km/h' : 'mph'}`}
    disabled={!isConnected}
    onClick={onToggleSpeedUnit}
  >
    <span className={speedUnit === 'mph' ? 'active' : ''}>MPH</span>
    <span className={speedUnit === 'km/h' ? 'active' : ''}>KM/H</span>
  </button>
);

export default ControlPanel;
