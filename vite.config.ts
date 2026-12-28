import { defineConfig } from 'vite';

export default defineConfig(async ({ mode }) => {
  const native = mode === 'app' || mode === 'desktop';
  return {
    base: './',
    worker: { format: 'es' as const },
    server: {
      watch: { ignored: ['**/android/**', '**/.tooling/**', '**/.signing/**', '**/release/**', '**/.desktop-stage/**', '**/dist/**'] },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.signing/**', '**/.tooling/**'] },
    },
    build: {
      outDir: native ? 'dist/app' : 'dist/web',
      rollupOptions: { output: { manualChunks: { phaser: ['phaser'] } } },
      chunkSizeWarningLimit: 1600,
    },
    plugins: native ? [] : [(await import('@cloudflare/vite-plugin')).cloudflare()],
  };
});
