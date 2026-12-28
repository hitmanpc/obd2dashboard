import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // Release packaging and the visual tests read frontend/build.
  build: { outDir: 'build', sourcemap: true },
  server: {
    port: 3000,
    strictPort: true,
    // Docker bind mounts do not always deliver file change events.
    watch: { usePolling: process.env.CHOKIDAR_USEPOLLING === 'true' },
  },
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
    mockReset: true,
    setupFiles: './src/setupTests.ts',
  },
});
