const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  use: { reducedMotion: 'reduce' },
  webServer: {
    command: 'python3 -m http.server 8135 --bind 127.0.0.1 --directory ../../frontend/build',
    url: 'http://127.0.0.1:8135/',
  },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001 } },
});
