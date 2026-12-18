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
