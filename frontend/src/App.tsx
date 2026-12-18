import React from 'react';
import './Dashboard.css';
import { isLocalKiosk, useWebSocket } from './hooks/useWebSocket';
import KioskControls from './components/KioskControls';
import ControlPanel from './components/ControlPanel';
import MustangDashboard from './components/MustangDashboard';


function App(): JSX.Element {
  const { data, speedUnit, toggleSpeedUnit, isConnected, isStale } = useWebSocket();

  return (
    <main className="dashboard-stage">
      <MustangDashboard data={data} speedUnit={speedUnit} isStale={isStale} />
      <ControlPanel
        speedUnit={speedUnit}
        onToggleSpeedUnit={toggleSpeedUnit}
        isConnected={isConnected}
      />
      {isLocalKiosk(new URL(window.location.href)) && isConnected && !isStale &&
        data.Source === 'simulated' && <KioskControls />}
    </main>
  );
}

export default App;
