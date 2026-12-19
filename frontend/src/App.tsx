import React from 'react';
import './Dashboard.css';
import { isLocalKiosk, useWebSocket } from './hooks/useWebSocket';
import { useGaugeTest } from './hooks/useGaugeTest';
import KioskControls from './components/KioskControls';
import ControlPanel from './components/ControlPanel';
import MustangDashboard from './components/MustangDashboard';


function App(): JSX.Element {
  const { data, speedUnit, toggleSpeedUnit, isConnected, isStale } = useWebSocket();

  const kiosk = isLocalKiosk(new URL(window.location.href)) && isConnected && !isStale &&
    data.Source === 'simulated';
  const canTest = kiosk && data.Speed !== undefined && data.RPM !== undefined;
  const { preview, toggle } = useGaugeTest(canTest, speedUnit);

  return (
    <main className="dashboard-stage">
      <MustangDashboard data={preview ?? data} gaugeTest={!!preview} speedUnit={speedUnit} isStale={isStale} />
      <ControlPanel
        speedUnit={speedUnit}
        onToggleSpeedUnit={toggleSpeedUnit}
        isConnected={isConnected}
      />
      {kiosk && <KioskControls testing={!!preview} onGaugeTest={canTest ? toggle : undefined} />}
    </main>
  );
}

export default App;
