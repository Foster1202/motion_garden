import { defineConfig } from 'vite';

export default defineConfig(async ({ mode }) => ({
  base: './',
  build: {
    rollupOptions: { output: { manualChunks: { phaser: ['phaser'] } } },
    chunkSizeWarningLimit: 1600,
  },
  // Desktop ships static local assets; the web target retains its Worker build.
  plugins: mode === 'desktop' ? [] : [(await import('@cloudflare/vite-plugin')).cloudflare()],
}));
