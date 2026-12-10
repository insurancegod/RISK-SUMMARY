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
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        // Split heavy vendor libs into separate lazy-loadable chunks so
        // they aren't fetched unless the user opens PDF export or the vault.
        manualChunks: {
          'vendor-pdf': ['jspdf', 'html2canvas'],
          'vendor-pdfjs': ['pdfjs-dist']
        }
      }
    }
  }
});
