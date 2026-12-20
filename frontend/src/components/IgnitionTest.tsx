import { useEffect, useRef, useState } from 'react';

const positions = ['OFF', 'ACC', 'RUN', 'START'] as const;
type Position = typeof positions[number] | 'ON';

// Display-only test. No power requests, telemetry changes or persisted state.
export default function IgnitionTest({ finish }: { finish: () => void }) {
  const [position, setPosition] = useState<Position>('RUN');
  const [bench, setBench] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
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

  useEffect(() => {
    if (!bench) return;
    let stopped = false;
    let next: number;
    let previous: string;
    const controller = new AbortController();

    async function poll() {
      const timeout = window.setTimeout(() => controller.abort(), 1500);
      try {
        const response = await fetch('http://127.0.0.1:3082/switch', {
          signal: controller.signal, cache: 'no-store',
        });
        const value = await response.text();
        if (!response.ok || (value !== 'ON' && value !== 'OFF')) throw new Error();
        if (stopped) return;
        if (value !== previous) {
          previous = value;
          setRemaining(value === 'OFF' ? delay : 0);
          setPosition(value);
        }
        next = window.setTimeout(poll, 250);
      } catch {
        if (!stopped) {
          setPosition('RUN');
          setBench(false);
          setUnavailable(true);
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }

    poll();
    return () => {
      stopped = true;
      controller.abort();
      window.clearTimeout(next);
    };
  }, [bench, delay]);

  function turn(key: Position) {
    setUnavailable(false);
    if (key === position) return;
    setRemaining(key === 'OFF' ? delay : 0);
    setPosition(key);
  }

  return <section className="ignition-test" data-power={off ? remaining ? 'delay' : 'off' : 'on'}>
    <h2 id="kiosk-question">{bench ? 'Bench switch simulation' : 'Ignition simulation'}</h2>
    <span role="status">{unavailable ? 'Bench switch unavailable' : off
      ? remaining ? `Simulated shutdown in ${remaining} s` : 'Simulated shutdown complete'
      : position === 'START' ? 'Cranking · Dashboard on' : `${position} · Dashboard on`}</span>
    <div role="group" aria-label="Key position">
      {bench ? <button onClick={() => {
        setBench(false);
        turn('RUN');
      }}>Use on-screen keys</button> : <>
      {positions.map(key => <button key={key} ref={key === 'RUN' ? selected : undefined}
        aria-pressed={key === position} onClick={() => turn(key)}>{key}</button>)}
      <button disabled={off} onClick={() => {
        setUnavailable(false);
        setBench(true);
      }}>Use bench switch</button>
      </>}
    </div>
    <label>Delay <select disabled={off || bench} value={delay} onChange={e => setDelay(Number(e.target.value))}>
      {[5, 15, 30, 60].map(seconds => <option key={seconds} value={seconds}>{seconds} s</option>)}
    </select></label>
    <button onClick={finish}>End test</button>
  </section>;
}
