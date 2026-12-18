// The kiosk URL is served from loopback, a secure context in Chromium.
export function setupKiosk() {
  if (new URLSearchParams(window.location.search).get('kiosk') !== '1') return;
  document.documentElement.classList.add('dashboard-kiosk');

  const { wakeLock } = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<unknown> };
  };

  // A hidden document loses its screen wake lock. Ask again when visible.
  function keepAwake() {
    if (document.visibilityState === 'visible') {
      wakeLock?.request('screen').catch(() => console.warn('Screen wake lock declined'));
    }
  }
  keepAwake();
  document.addEventListener('visibilitychange', keepAwake);
}
