const { test, expect } = require('@playwright/test');
const { readFileSync } = require('node:fs');

// Keep CI's font metrics independent of installed desktop fonts.
const fonts = [300, 400, 600, 700].map(weight => {
  const file = require.resolve(`@fontsource/roboto/files/roboto-latin-${weight}-normal.woff2`);
  return `@font-face {font-family:TestFont;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(file).toString('base64')})}`;
}).join('\n');

async function checkLayout(page) {
  const collisions = await page.evaluate(() => {
    const overlays = [...document.querySelectorAll('[role=status], [role=alert], button')];
    const readings = [...document.querySelectorAll('svg text, [id$="tachRim"], [id$="speedTicks"]')];
    const problems = [];
    for (const [index, element] of [...overlays, ...readings].entries()) {
      const box = element.getBoundingClientRect();
      const label = element.id || element.textContent;
      if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
        problems.push(`Clipped: ${label}`);
      for (const overlay of overlays.slice(0, index)) {
        const other = overlay.getBoundingClientRect();
        if (box.left < other.right && box.right > other.left &&
            box.top < other.bottom && box.bottom > other.top)
          problems.push(`${overlay.textContent} overlaps ${label}`);
      }
    }
    return problems;
  });
  expect(collisions).toEqual([]);
}

for (const [width, height] of [[2560, 1440], [1920, 480], [800, 480], [640, 240]]) {
  test(`combined warnings at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.routeWebSocket('**/ws', socket => {
      socket.send(JSON.stringify({
        Source: 'simulated', SpeedUnit: 'km/h', Speed: '123', RPM: '6420',
        Gear: '4', GearSelector: 'D', DriveMode: 'S+', CoolantTemp: '110',
        FuelLevel: '10', ModuleVoltage: '14.2', DiagnosticCode: 'P0301',
        TransTemp: '180', EngineTemp: '210', OilPressure: '48',
        Odometer: '12345.6', RangeToEmpty: '32',
      }));
    });
    await page.goto('http://127.0.0.1:8135/?kiosk=1');
    await page.addStyleTag({ content: fonts + '.mustang-dashboard, .speed-toggle {font-family: TestFont}' });
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('High coolant temperature · Low fuel · DTC P0301');
    await page.evaluate(() => document.fonts.ready);
    await checkLayout(page);
    await expect(page).toHaveScreenshot(`cluster-${width}x${height}.png`);
    await page.clock.fastForward(3100);
    await expect(page.getByRole('status')).toHaveText('Stale');
    await expect(alert).toHaveCount(0);
    await expect(page.locator('[aria-label="Speed unavailable"]')).toHaveCount(1);
    await checkLayout(page);
    if (width === 800) await expect(page).toHaveScreenshot('stale.png');
  });
}

test('Wisecoco kiosk gauge test at 1920x720', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 720 });
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  // Serve the production build under the exact kiosk origin without contacting a Pi.
  await page.route('http://127.0.0.1:3000/**', route =>
    route.continue({ url: route.request().url().replace(':3000/', ':8135/') }));
  await page.route('http://127.0.0.1:3081/**', route => route.abort());
  let socket;
  const send = () => socket.send(JSON.stringify({
    Source: 'simulated', SpeedUnit: 'mph', Speed: '42', RPM: '2260',
  }));
  await page.routeWebSocket('**/ws', client => {
    socket = client;
    send();
  });
  await page.goto('http://127.0.0.1:3000/?kiosk=1');
  await expect(page.getByRole('status')).toHaveText('Simulated');
  await page.mouse.move(100, 100);
  await page.getByRole('button', { name: 'Kiosk settings' }).click();
  await page.getByRole('button', { name: 'Run gauge test' }).click();
  await expect(page.getByRole('status')).toHaveText('Gauge test');
  for (let second = 2; second <= 52; second += 2) {
    await page.clock.fastForward(2000);
    send();
    await expect(page.getByRole('status')).toHaveText('Gauge test');
    if (second === 32) {
      await expect(page.getByLabel('Transmission in D')).toHaveCount(1);
      await expect(page.getByLabel('Selected gear 6')).toHaveCount(1);
      await checkLayout(page);
    }
  }
  await expect(page.getByRole('alert')).toContainText('Low fuel · DTC P0301');
  await checkLayout(page);
  await page.clock.fastForward(3100);
  await expect(page.getByRole('status')).toHaveText('Stale');
  await expect(page.getByRole('alert')).toHaveCount(0);
  send();
  await expect(page.getByLabel('Speed 42 miles per hour')).toHaveCount(1);
});

test('Show desktop releases modal focus before the helper replies', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 720 });
  await page.route('http://127.0.0.1:3000/**', route =>
    route.continue({ url: route.request().url().replace(':3000/', ':8135/') }));
  await page.route('http://127.0.0.1:3081/**', route => route.abort());
  const headers = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:3000' };
  let status = 204;
  let respond;
  const pending = new Promise(resolve => { respond = resolve; });
  await page.route('http://127.0.0.1:3081/show-desktop', async route => {
    if (route.request().method() === 'POST') await pending;
    await route.fulfill({ status, headers });
  });
  await page.routeWebSocket('**/ws', client => client.send(JSON.stringify({
    Source: 'simulated', SpeedUnit: 'mph', Speed: '42', RPM: '2260',
  })));
  await page.goto('http://127.0.0.1:3000/?kiosk=1');
  await expect(page.getByRole('status')).toHaveText('Simulated');
  await page.mouse.move(100, 100);
  const gear = page.getByRole('button', { name: 'Kiosk settings' });
  await gear.click();
  await page.getByRole('button', { name: 'Show desktop' }).click();
  await expect(page.locator('dialog')).toBeHidden();
  await expect(gear).toBeHidden();
  respond();
  await expect(gear).toBeVisible();
  await expect(page.locator('dialog')).toBeHidden();
  status = 503;
  await gear.click();
  await page.getByRole('button', { name: 'Show desktop' }).click();
  const failure = page.locator('dialog [role="alert"]');
  await expect(failure).toContainText('Could not minimize');
  await expect(failure).toBeInViewport();
});

test('Wisecoco ACC simulation restores the display and stops on stale data', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 720 });
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.route('http://127.0.0.1:3000/**', route =>
    route.continue({ url: route.request().url().replace(':3000/', ':8135/') }));
  await page.route('http://127.0.0.1:3081/**', route => route.fulfill({
    status: 204, headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:3000' },
  }));
  let socket;
  const send = () => socket.send(JSON.stringify({
    Source: 'simulated', SpeedUnit: 'mph', Speed: '42', RPM: '2260',
  }));
  await page.routeWebSocket('**/ws', client => { socket = client; send(); });
  await page.goto('http://127.0.0.1:3000/?kiosk=1');
  await expect(page.getByRole('status')).toHaveText('Simulated');
  await page.mouse.move(100, 100);
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Kiosk settings').click();
  await expect(button('Show desktop')).toBeVisible();
  await expect(button('Exit to desktop')).toBeInViewport({ ratio: 1 });
  await button('Run ignition test').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Delay').selectOption('5');
  await button('OFF').click();
  for (let i = 0; i < 5; i++) {
    await page.clock.fastForward(1000);
    send();
  }
  await expect(dialog.getByRole('status')).toContainText('shutdown complete');
  await button('ACC').click();
  await expect(dialog.getByRole('status')).toHaveText('ACC · Dashboard on');
  await expect(button('End test')).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('status')).toBeInViewport({ ratio: 1 });
  await page.clock.fastForward(3100);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Stale');
});

test('controlled alerts keep the highest priority visible and expose the whole list', async ({ page }) => {
  let socket;
  await page.routeWebSocket('**/ws', client => { socket = client; });
  await page.setViewportSize({ width: 1920, height: 720 });
  await page.goto('http://127.0.0.1:8135/');
  await expect.poll(() => !!socket).toBe(true);
  const send = (alerts) => socket.send(JSON.stringify({
    Source: 'simulated', SpeedUnit: 'mph', SimulationMode: 'manual', Ignition: 'RUN',
    Speed: '65', RPM: '2200', Gear: '6', GearSelector: 'D', OilPressure: '34',
    OilTemp: '208', TransTemp: '256', HeadTemp: '211', ConverterSlip: '0',
    ConverterLocked: '1', SimulationAlerts: JSON.stringify(alerts),
  }));
  send([{ severity: 'advisory', message: 'DTC P0729' },
    { severity: 'critical', message: 'High transmission temperature' }]);
  const banner = page.getByRole('alert');
  await expect(banner).toContainText('High transmission temperature');
  await checkLayout(page);
  await page.getByRole('button', { name: 'Show all simulated alerts (2)' }).click();
  await expect(page.getByRole('dialog')).toContainText('DTC P0729');
  await page.getByRole('button', { name: 'Close' }).click();
  send([]);
  await expect(banner).toHaveCount(0);
});

test('Wisecoco keeps desktop controls available through remote OFF and paused blanking', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 720 });
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.route('http://127.0.0.1:3000/**', route =>
    route.continue({ url: route.request().url().replace(':3000/', ':8135/') }));
  await page.route('http://127.0.0.1:3081/**', route => route.fulfill({
    status: 204, headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:3000' },
  }));
  let socket;
  const send = (Ignition, SimulationOffSeconds) => socket.send(JSON.stringify({
    Source: 'simulated', SpeedUnit: 'mph', Speed: '0', RPM: '0',
    SimulationMode: 'shutdown', Ignition, SimulationOffSeconds,
  }));
  await page.routeWebSocket('**/ws', client => { socket = client; send('RUN'); });
  await page.goto('http://127.0.0.1:3000/?kiosk=1');
  const show = page.getByRole('button', { name: 'Show desktop' });
  const exit = page.getByRole('button', { name: 'Exit to desktop' });
  await expect(page.getByRole('status')).toContainText('RUN');
  await page.keyboard.press('Control+Alt+d');
  await expect(show).toBeVisible();
  send('OFF', '1');
  await expect(page.getByRole('timer')).toContainText('14 s');
  await expect(exit).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  send('OFF', '16');
  await expect(page.getByRole('timer')).toHaveAttribute('data-blank', 'true');
  await expect(page.getByRole('switch')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+d');
  await expect(show).toBeInViewport();
  await expect(exit).toBeInViewport();
});
