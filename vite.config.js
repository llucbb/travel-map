import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  server: {
    port: 5173,
    open: false
  },
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: false
  }
});
