import { useRef } from 'react';

const priorities = ['critical', 'warning', 'advisory'];
interface Warning { severity: string; message: string }

// The wire format nests JSON in a string to preserve the string-valued snapshot.
export function parseWarnings(encoded: string): Warning[] {
  try {
    const entries: unknown = JSON.parse(encoded);
    if (!Array.isArray(entries)) return [];
    return entries.filter(item => priorities.includes(item?.severity) &&
      typeof item.message === 'string' && item.message.trim())
      .sort((a, b) => priorities.indexOf(a.severity) - priorities.indexOf(b.severity));
  } catch {
    return [];
  }
}

export default function SimulationWarnings({ warnings }: { warnings: Warning[] }) {
  const list = useRef<HTMLDialogElement>(null);
  const first = warnings[0];
  return <>
    <div className="simulation-alert priority-alert" data-severity={first.severity}>
      <span role="alert"><strong>{first.severity}</strong> · {first.message}</span>
      <button aria-label={`Show all simulated alerts (${warnings.length})`} aria-haspopup="dialog"
        onClick={() => list.current?.showModal()}>{warnings.length} ›</button>
    </div>
    <dialog className="warning-list" ref={list} aria-label="Simulated alerts">
      <header>
        <strong>Simulated alerts ({warnings.length})</strong>
        <button onClick={() => list.current?.close()}>Close</button>
      </header>
      <ol>
        {warnings.map(({ severity, message }, i) =>
          <li key={i}><strong data-severity={severity}>{severity}</strong> {message}</li>
        )}
      </ol>
    </dialog>
  </>;
}
