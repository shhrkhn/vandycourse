import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    emptyOutDir: false,
    copyPublicDir: false,
    rollupOptions: { input: 'planner.html' },
  },
});
