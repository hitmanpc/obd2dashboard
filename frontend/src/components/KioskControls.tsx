import { useEffect, useRef, useState } from 'react';
import IgnitionTest from './IgnitionTest';
import './KioskControls.css';

interface Props {
  testing?: boolean;
  remote?: boolean;
  onGaugeTest?: () => void;
}

const helper = 'http://127.0.0.1:3081';

export default function KioskControls({ remote, testing, onGaugeTest }: Props) {
  const [ignition, setIgnition] = useState(false);
  const [visible, setVisible] = useState(false);
  const [canMinimize, setCanMinimize] = useState(false);
  const [pending, setPending] = useState<'show-desktop' | 'desktop' | null>(null);
  const [error, setError] = useState('');
  const sending = pending !== null;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (remote && ignition) {
      setIgnition(false);
      dialog.current?.close();
    }
  }, [remote, ignition]);

  useEffect(() => {
    // Only the updated X11 launcher exposes temporary desktop access.
    const controller = new AbortController();
    async function checkSupport() {
      try {
        const response = await fetch(helper + '/show-desktop', { signal: controller.signal });
        if (response.status === 204) setCanMinimize(true);
      } catch {
        // Older launchers still support Exit to desktop.
      }
    }
    checkSupport();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let hide: number;
    const reveal = () => {
      setVisible(true);
      document.documentElement.classList.add('kiosk-interacting');
      window.clearTimeout(hide);
      hide = window.setTimeout(() => {
        if (!dialog.current?.open) {
          setVisible(false);
          document.documentElement.classList.remove('kiosk-interacting');
        }
      }, 5000);
    };
    const key = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.altKey && event.code === 'KeyD') {
        event.preventDefault();
        reveal();
        if (!dialog.current?.open) dialog.current?.showModal();
      }
    };
    const panel = dialog.current;
    panel?.addEventListener('close', reveal);
    window.addEventListener('pointermove', reveal);
    window.addEventListener('pointerdown', reveal);
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(hide);
      document.documentElement.classList.remove('kiosk-interacting');
      panel?.removeEventListener('close', reveal);
      window.removeEventListener('pointermove', reveal);
      window.removeEventListener('pointerdown', reveal);
      window.removeEventListener('keydown', key);
    };
  }, []);

  // The helper acknowledges the job before the supervisor shuts down.
  // If the desktop operation fails, leave the user a way to retry.
  useEffect(() => {
    if (pending !== 'desktop') return;
    const retry = window.setTimeout(() => {
      setPending(null);
      setError('Could not exit. Check the kiosk launcher or use the desktop workflow.');
    }, 10000);
    return () => window.clearTimeout(retry);
  }, [pending]);

  async function request(action: 'show-desktop' | 'desktop') {
    setPending(action);
    setError('');
    const minimize = action === 'show-desktop';
    // Closing a modal restores focus to the gear. Finish that before X11
    // hides Chromium so the click cannot bring the window back up.
    if (minimize) dialog.current?.close();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(helper + '/' + action, {
        method: 'POST', body: minimize ? 'minimize' : 'exit-emulator', signal: controller.signal,
      });
      if (response.status !== (minimize ? 204 : 202)) throw new Error();
      if (minimize) setPending(null);
    } catch {
      setPending(null);
      if (minimize && !dialog.current?.open) dialog.current?.showModal();
      setError(minimize
        ? 'Could not minimize the dashboard. Select the kiosk window and try again.'
        : 'Could not exit. Check the kiosk launcher or use the desktop workflow.');
    } finally {
      window.clearTimeout(timeout);
    }
  }

  return <>
    {visible && pending !== 'show-desktop' && <button className="kiosk-settings" aria-label="Kiosk settings"
      aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>⚙</button>}
    <dialog className="kiosk-dialog" ref={dialog} aria-labelledby="kiosk-question"
      onCancel={event => { if (sending) event.preventDefault(); }}
      onClose={() => {
        if (!dialog.current?.open) {
          setError('');
          setIgnition(false);
        }
      }}>
      {ignition ? <IgnitionTest finish={() => dialog.current?.close()} /> : <>
      <h2 id="kiosk-question">Kiosk settings</h2>
      {error && <p role="alert">{error}</p>}
      {canMinimize && <>
        <p>Keep the dashboard running. Return with Alt+Tab or the taskbar.</p>
        <button disabled={sending} onClick={() => request('show-desktop')}>
          {pending === 'show-desktop' ? 'Minimizing…' : 'Show desktop'}
        </button>
      </>}
      {onGaugeTest && <>
        <p>Preview simulated gauges, shifts and warnings on this screen for one minute.</p>
        <button disabled={sending} onClick={() => {
          onGaugeTest();
          dialog.current?.close();
        }}>{testing ? 'Stop gauge test' : 'Run gauge test'}</button>
      </>}
      {remote ? <p>Remote simulation active. Reset to the serial emulator to run local tests.</p>
        : <button className="ignition-launch" disabled={sending || testing}
        onClick={() => setIgnition(true)}>Run ignition test</button>}
      <h3>Exit to desktop?</h3>
      <p>This stops the emulator and takes the dashboard offline for all browsers.</p>
      <div>
        <button disabled={sending} onClick={() => dialog.current?.close()}>Cancel</button>
        <button disabled={sending} onClick={() => request('desktop')}>{pending === 'desktop' ? 'Exiting…' : 'Exit to desktop'}</button>
      </div>
      </>}
    </dialog>
  </>;
}
