import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import KioskControls from './KioskControls';

const originalFetch = window.fetch;
const settings = () => screen.queryByRole('button', { name: 'Kiosk settings' });

beforeEach(() => {
  jest.useFakeTimers();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  if (originalFetch) window.fetch = originalFetch;
  else Reflect.deleteProperty(window, 'fetch');
});

test('mouse or touch reveals controls for five seconds after the last interaction', () => {
  render(<KioskControls />);
  expect(settings()).toBeNull();
  fireEvent.pointerMove(window);
  expect(settings()).toBeVisible();
  act(() => jest.advanceTimersByTime(4900));
  fireEvent.pointerDown(window, { pointerType: 'touch' });
  act(() => jest.advanceTimersByTime(4900));
  expect(settings()).toBeVisible();
  act(() => jest.advanceTimersByTime(100));
  expect(settings()).toBeNull();
});

test('the shortcut requires confirmation, cancel sends nothing and failure permits retry', async () => {
  window.fetch = jest.fn().mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 503 }).mockResolvedValue({ status: 202 });
  render(<KioskControls />);
  fireEvent.keyDown(window, { code: 'KeyD', ctrlKey: true, altKey: true });
  act(() => jest.advanceTimersByTime(6000));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(window.fetch).toHaveBeenCalledTimes(1); // Read-only capability check.
  fireEvent.click(screen.getByRole('button', { name: 'Kiosk settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Exit to desktop' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Exit to desktop' }));
  expect(window.fetch).toHaveBeenCalledWith('http://127.0.0.1:3081/desktop',
    expect.objectContaining({ method: 'POST', body: 'exit-emulator' }));
  expect(await screen.findByRole('button', { name: 'Exiting…' })).toBeDisabled();
  act(() => jest.advanceTimersByTime(10000));
  expect(screen.getByRole('button', { name: 'Exit to desktop' })).toBeEnabled();
});

test('Show desktop minimizes without stopping the emulator and closes settings on success', async () => {
  window.fetch = jest.fn().mockResolvedValueOnce({ status: 204 })
    .mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce({ status: 204 });
  render(<KioskControls />);
  fireEvent.keyDown(window, { code: 'KeyD', ctrlKey: true, altKey: true });
  const button = await screen.findByRole('button', { name: 'Show desktop' });
  fireEvent.click(button);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not minimize');
  fireEvent.click(button);
  expect(window.fetch).toHaveBeenLastCalledWith('http://127.0.0.1:3081/show-desktop',
    expect.objectContaining({ method: 'POST', body: 'minimize' }));
  await waitFor(() => expect(settings()).toBeVisible());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(window.fetch).not.toHaveBeenCalledWith('http://127.0.0.1:3081/desktop', expect.anything());
});
