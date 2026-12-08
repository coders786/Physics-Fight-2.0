import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    open: false,
    // The dev server is meant to be reached from phones on the LAN and from the
    // Arena live-preview hostname, so Vite's host allow-list (DNS-rebinding
    // protection) is disabled. This is a dev-only server — never expose it publicly.
    allowedHosts: true,
    cors: true,
    hmr: {
      host: '0.0.0.0',
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 1500,
    // Modern target: every supported browser understands <link rel="modulepreload">.
    // Skipping the polyfill avoids a startup fetch() on older WebViews.
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        // Keep the engine in its own long-cached chunk (function form works with Rollup + Rolldown)
        manualChunks(id) {
          if (id.includes('node_modules/phaser')) return 'phaser';
          return undefined;
        },
      },
    },
  },
  // Phaser 4 + Vite: keep assets in public/ and reference as /assets/...
  publicDir: 'public',
});
