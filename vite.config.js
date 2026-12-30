import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // In development the game runs on Vite and the rooms on `npm run server`.
  server: { host: true, proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } } },
  preview: { host: true },
  build: {
    chunkSizeWarningLimit: 6000, // rapier3d-compat inlines its WebAssembly
  },
});
