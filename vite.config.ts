import { defineConfig } from 'vite';

export default defineConfig({
  // Root defaults to the project root, with public/ auto-detected as
  // publicDir (Vite's own convention) - its contents (style.css, manifest,
  // icons, sw.js) are served/copied at the site root ("/style.css", etc.)
  // without going through the transform pipeline. index.html and src/ both
  // live under root, so the /src/app.ts entry resolves normally with no
  // fs.allow or out-of-root workarounds needed.
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    minify: 'terser',
    sourcemap: false,
    target: 'es2020',
    rollupOptions: {
      // Deliberately omitted: Vite defaults to "<root>/index.html".
      output: {
        // marked/mermaid/svg-pan-zoom/turndown are UMD globals loaded via
        // <script> tags (see index.html + src/types.d.ts), not part of this
        // module graph, so the entry point is just the app's own code -
        // keeps app.bundle.js well under the 150KB gzip budget.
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
});
