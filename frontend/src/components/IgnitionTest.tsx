import { useEffect, useRef, useState } from 'react';

const positions = ['OFF', 'ACC', 'RUN', 'START'] as const;
type Position = typeof positions[number];

// Display-only test. No power requests, telemetry changes or persisted state.
export default function IgnitionTest({ finish }: { finish: () => void }) {
  const [position, setPosition] = useState<Position>('RUN');
  const [delay, setDelay] = useState(15);
  const [remaining, setRemaining] = useState(0);
  const off = position === 'OFF';
  const selected = useRef<HTMLButtonElement>(null);

  useEffect(() => { selected.current?.focus(); }, []);

  useEffect(() => {
    if (!off) return;
    const deadline = performance.now() + delay * 1000;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [off, delay]);

  function turn(key: Position) {
    if (key === position) return;
    setRemaining(key === 'OFF' ? delay : 0);
    setPosition(key);
  }

  return <section className="ignition-test" data-power={off ? remaining ? 'delay' : 'off' : 'on'}>
    <h2 id="kiosk-question">Ignition simulation</h2>
    <span role="status">{off
      ? remaining ? `Simulated shutdown in ${remaining} s` : 'Simulated shutdown complete'
      : position === 'START' ? 'Cranking · Dashboard on' : `${position} · Dashboard on`}</span>
    <div role="group" aria-label="Key position">
      {positions.map(key => <button key={key} ref={key === 'RUN' ? selected : undefined}
        aria-pressed={key === position} onClick={() => turn(key)}>{key}</button>)}
    </div>
    <label>Delay <select disabled={off} value={delay} onChange={e => setDelay(Number(e.target.value))}>
      {[5, 15, 30, 60].map(seconds => <option key={seconds} value={seconds}>{seconds} s</option>)}
    </select></label>
    <button onClick={finish}>End test</button>
  </section>;
}
