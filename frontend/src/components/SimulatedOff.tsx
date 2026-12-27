import { useEffect, useState } from 'react';

// Mount only for consecutive OFF frames. An ACC, START, RUN, missing or
// stale frame immediately drops this display-only overlay and its timer.
export default function SimulatedOff({ elapsed }: { elapsed?: string }) {
  // Route playback may be paused or accelerated. Manual OFF has no
  // playback clock and keeps its original wall-time countdown.
  const playback = elapsed !== undefined && /^\d+(?:\.\d+)?$/.test(elapsed);
  const [local, setSeconds] = useState(15);
  const seconds = playback ? Math.max(0, Math.ceil(15 - Number(elapsed))) : local;
  useEffect(() => {
    if (playback) return;
    const deadline = performance.now() + 15000;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      setSeconds(left);
      if (!left) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [playback]);

  return <div className="simulated-off" role="timer" data-blank={!seconds}>
    {seconds ? `Simulated OFF · Display off in ${seconds} s` : null}
  </div>;
}
