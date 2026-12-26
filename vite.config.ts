import { defineConfig } from 'vite';

// Relative base so the built `dist/` works from any sub-path (GitHub Pages project sites, Netlify, file shares...).
export default defineConfig({
  base: './',
  server: { port: 5173, host: true },
  preview: { port: 4173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
});
