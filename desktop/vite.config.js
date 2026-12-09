import { defineConfig } from 'vite';

// Tauri expects a fixed dev port; strictPort avoids silent drift.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] }
  },
  build: {
    target: 'es2021',
    chunkSizeWarningLimit: 1600
  }
});
