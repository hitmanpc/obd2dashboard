import { useEffect, useState } from 'react';

// Mount only for consecutive OFF frames. An ACC, START, RUN, missing or
// stale frame immediately drops this display-only overlay and its timer.
export default function SimulatedOff() {
  const [seconds, setSeconds] = useState(15);
  useEffect(() => {
    const deadline = performance.now() + 15000;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      setSeconds(left);
      if (!left) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  return <div className="simulated-off" role="timer" data-blank={!seconds}>
    {seconds ? `Simulated OFF · Display off in ${seconds} s` : null}
  </div>;
}
