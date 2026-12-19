import { useEffect, useRef, useState } from 'react';
import './KioskControls.css';

interface Props {
  testing?: boolean;
  onGaugeTest?: () => void;
}

export default function KioskControls({ testing, onGaugeTest }: Props) {
  const [visible, setVisible] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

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
    if (!sending) return;
    const retry = window.setTimeout(() => {
      setSending(false);
      setError(true);
    }, 10000);
    return () => window.clearTimeout(retry);
  }, [sending]);

  async function exit() {
    setSending(true);
    setError(false);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('http://127.0.0.1:3081/desktop', {
        method: 'POST', body: 'exit-emulator', signal: controller.signal,
      });
      if (response.status !== 202) throw new Error();
    } catch {
      setSending(false);
      setError(true);
    } finally {
      window.clearTimeout(timeout);
    }
  }

  return <>
    {visible && <button className="kiosk-settings" aria-label="Kiosk settings"
      aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>⚙</button>}
    <dialog className="kiosk-dialog" ref={dialog} aria-labelledby="kiosk-question"
      onCancel={event => { if (sending) event.preventDefault(); }}
      onClose={() => setError(false)}>
      <h2 id="kiosk-question">Kiosk settings</h2>
      {onGaugeTest && <>
        <p>Preview simulated gauges, shifts and warnings on this screen for one minute.</p>
        <button disabled={sending} onClick={() => {
          onGaugeTest();
          dialog.current?.close();
        }}>{testing ? 'Stop gauge test' : 'Run gauge test'}</button>
      </>}
      <h3>Exit to desktop?</h3>
      <p>This stops the emulator and takes the dashboard offline for all browsers.</p>
      {error && <p role="alert">Could not exit. Check the kiosk launcher or use the desktop workflow.</p>}
      <div>
        <button disabled={sending} onClick={() => dialog.current?.close()}>Cancel</button>
        <button disabled={sending} onClick={exit}>{sending ? 'Exiting…' : 'Exit to desktop'}</button>
      </div>
    </dialog>
  </>;
}
