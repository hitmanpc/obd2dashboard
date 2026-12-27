const { test, expect } = require('@playwright/test');

const serial = {
  mode: 'serial', remainingSeconds: 0, speed: 0, rpm: 750, throttle: 0, fuel: 65,
  coolant: 90, voltage: 14.2, selector: 'P', gear: 1, ignition: 'RUN', faults: [],
  oilPressure: 35, oilTemp: 205, headTemp: 200, transTemp: 180, slip: 0, fuelRate: 2,
  axleRatio: 3.31, tireDiameter: 27, codes: '', missing: [], severity: 'auto',
  rate: 1, paused: false,
  limits: Object.fromEntries([
    ['coolant', 110, 115], ['oilTemp', 255, 280], ['headTemp', 240, 260],
    ['transTemp', 225, 250], ['oilPressure', 15, 7], ['voltage', 12, 11],
    ['slip', 800, 1500], ['rpm', 6500, 7200], ['fuel', 10, 3], ['range', 35, 10],
  ].map(([name, warning, critical]) => [name, { warning, critical }])),
};

test('phone panel validates limits and keeps saved presets local until Apply', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const posts = [];
  await page.route('**/api/simulation', route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: serial });
    posts.push(request.postDataJSON());
    return route.fulfill({ json: { ...posts.at(-1), remainingSeconds: 900 } });
  });
  await page.routeWebSocket('**/ws', () => {});
  await page.goto('http://127.0.0.1:8135/emulator.html');
  const mode = page.getByLabel('Driving mode');
  await mode.selectOption('manual');
  await page.getByText('Alert limits and severity').click();
  const critical = page.locator('#transTemp-critical');
  await critical.fill('220');
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await expect(critical).toBeFocused();
  expect(await critical.evaluate(input => input.validity.customError)).toBe(true);
  expect(posts).toHaveLength(0);

  await critical.fill('240');
  await page.getByText('Local presets').click();
  const name = '<b>Transmission</b>';
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.locator('#presets option')).toHaveText(name);
  await page.reload();
  await expect(mode).toHaveValue('serial');
  await page.getByText('Local presets').click();
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await expect(mode).toHaveValue('manual');
  await expect(critical).toHaveValue('240');
  expect(posts).toHaveLength(0);
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await expect(page.locator('#readouts')).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ mode: 'manual', limits: { transTemp: { warning: 225, critical: 240 } } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
