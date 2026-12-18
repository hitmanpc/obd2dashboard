/* eslint-disable testing-library/no-node-access */
import { setupKiosk } from './kiosk';

test('only kiosk sessions hide the pointer and renew wake locks on visibility changes', () => {
  const request = jest.fn().mockResolvedValue({});
  const visible = jest.spyOn(document, 'visibilityState', 'get');
  const listeners = jest.spyOn(document, 'addEventListener');
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  try {
    setupKiosk();
    expect(document.documentElement).not.toHaveClass('dashboard-kiosk');
    expect(request).not.toHaveBeenCalled();

    window.history.replaceState({}, '', '/?kiosk=1');
    visible.mockReturnValue('visible');
    setupKiosk();
    expect(document.documentElement).toHaveClass('dashboard-kiosk');
    expect(request).toHaveBeenCalledWith('screen');
    visible.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(1);
    visible.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    for (const [type, listener] of listeners.mock.calls) {
      if (type === 'visibilitychange') document.removeEventListener(type, listener);
    }
    jest.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'wakeLock');
    document.documentElement.classList.remove('dashboard-kiosk');
    window.history.replaceState({}, '', '/');
  }
});
