import React, { useState } from 'react';
import SimulatedOff from './components/SimulatedOff';
import './Dashboard.css';
import { isLocalKiosk, useWebSocket } from './hooks/useWebSocket';
import { useGaugeTest } from './hooks/useGaugeTest';
import KioskControls from './components/KioskControls';
import ControlPanel from './components/ControlPanel';
import MustangDashboard from './components/MustangDashboard';


const nightKey = 'dashboard-night-mode';

function App(): JSX.Element {
  const [night, setNight] = useState(() => {
    try { return localStorage.getItem(nightKey) === 'true'; }
    catch { return false; }
  });
  function toggleNight() {
    setNight(!night);
    try { localStorage.setItem(nightKey, String(!night)); }
    catch { /* Session-only when storage is blocked. */ }
  }
  const { data, speedUnit, toggleSpeedUnit, isConnected, isStale } = useWebSocket();

  const simulated = isConnected && !isStale && data.Source === 'simulated';
  const remote = simulated && !!data.SimulationMode;
  const off = remote && data.Ignition === 'OFF';
  const kiosk = simulated && isLocalKiosk(new URL(window.location.href));
  const canTest = kiosk && !remote && data.Speed !== undefined && data.RPM !== undefined;
  const { preview, toggle } = useGaugeTest(canTest, speedUnit);

  return (
    <main className="dashboard-stage" data-night={night}>
      <MustangDashboard data={preview ?? data} gaugeTest={!!preview} speedUnit={speedUnit} isStale={isStale} />
      {off ? <SimulatedOff key={data.SimulationMode} elapsed={data.SimulationOffSeconds} /> : <>
        <ControlPanel
          speedUnit={speedUnit}
          onToggleSpeedUnit={toggleSpeedUnit}
          isConnected={isConnected}
        />
        <button className="night-toggle" type="button" role="switch" aria-label="Night mode"
          aria-checked={night} onClick={toggleNight}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
            <path d="M21 14A10 10 0 0 1 10 3a9 9 0 1 0 11 11Z" stroke="currentColor"
              strokeWidth="2" fill={night ? 'currentColor' : 'none'} />
          </svg>
        </button>
        {kiosk && <KioskControls remote={remote} testing={!!preview} onGaugeTest={canTest ? toggle : undefined} />}
      </>}
    </main>
  );
}

export default App;
