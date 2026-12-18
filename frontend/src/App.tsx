import React from 'react';
import './Dashboard.css';
import { useWebSocket } from './hooks/useWebSocket';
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
    </main>
  );
}

export default App;
