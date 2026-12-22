import { defineConfig } from 'vite';
export default defineConfig({
  root: 'client',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: { proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } } },
});
