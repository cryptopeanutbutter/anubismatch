import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  base: './',
  envDir: '..',
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 5173,
    host: true,
    allowedHosts: true, // lets a Cloudflare tunnel reach the dev server (step 2)
    proxy: { '/api': { target: 'http://localhost:3001', ws: true } },
    hmr: { clientPort: 443 },
  },
});
