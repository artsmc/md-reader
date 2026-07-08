import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: 'public',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    minify: 'terser',
    sourcemap: false,
    target: 'es2020',
    rollupOptions: {
      input: 'public/index.html',
      output: {
        // marked/mermaid/svg-pan-zoom/turndown are UMD globals loaded via
        // <script> tags (see public/index.html + src/types.d.ts), not part
        // of this module graph, so the entry point is just the app's own
        // code - keeps app.bundle.js well under the 150KB gzip budget.
        entryFileNames: 'app.bundle.js',
        chunkFileNames: '[name].js',
        // Vite names the CSS it auto-collects for an HTML entry after that
        // entry ("index.css"), not the linked <link rel="stylesheet"> file
        // it came from - special-case it back to style.css.
        assetFileNames: (assetInfo) => {
          const name = assetInfo.name ?? assetInfo.names?.[0] ?? '';
          return name.endsWith('.css') ? 'style.css' : '[name][extname]';
        },
      },
    },
  },
  server: {
    fs: {
      allow: [projectRoot],
    },
  },
});
