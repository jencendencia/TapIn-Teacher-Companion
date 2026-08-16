import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' is required so the built bundle resolves assets over file:// in Electron.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    // 5174 — TapIn School's kiosk dev server uses 5173, so both can run at once.
    port: 5174,
    strictPort: true,
    host: '127.0.0.1',
    // Portal dev: run `node dist-electron/server/index.js`, then visit
    // http://127.0.0.1:5174/?portal — /api calls proxy to the server.
    proxy: {
      '/api': 'http://127.0.0.1:4000',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
