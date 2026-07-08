import { defineConfig } from 'vite';

export default defineConfig({
  root: 'public',
  build: {
    outDir: '../dist',
    minify: 'terser',
    sourcemap: false,
    target: 'es2020',
    lib: undefined,
    rollupOptions: {
      input: 'public/index.html',
      external: ['marked', 'mermaid', 'svg-pan-zoom', 'turndown'],
      output: {
        entryFileNames: '[name].bundle.js',
      },
    },
  },
  server: {
    middlewareMode: true,
    fs: {
      allow: ['.'],
    },
  },
  optimizeDeps: {
    include: [],
  },
});
