# Technical Requirements: Build System & Module Boundaries

## Build System: Vite Configuration

**File**: `vite.config.ts`

```typescript
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'public',
  build: {
    outDir: '../dist',
    minify: 'terser',
    sourcemap: false,
    target: 'ES2020',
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
```

**Integration with Express**: Add Vite middleware to `server.js` for dev mode:

```typescript
import express from 'express';
import { createServer as createViteServer } from 'vite';

const app = express();
const isDev = process.env.NODE_ENV !== 'production';

if (isDev) {
  const vite = await createViteServer({
    server: { middlewareMode: true },
  });
  app.use(vite.middlewares);
} else {
  app.use(express.static('dist'));
}

app.use(express.static('public'));
// ... rest of API routes
```

## TypeScript Configuration

**File**: `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ES2020",
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "moduleResolution": "node",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": false,
    "declarationMap": false,
    "sourceMap": true,
    "outDir": "public",
    "noImplicitAny": true,
    "strictNullChecks": true,
    "strictFunctionTypes": true,
    "strictBindCallApply": true,
    "strictPropertyInitialization": true,
    "alwaysStrict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "resolveJsonModule": true,
    "allowSyntheticDefaultImports": true
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "public", "dist"]
}
```

## NPM Scripts

**File**: `package.json` (scripts section)

```json
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "type-check": "tsc --noEmit --strict",
    "type-check:watch": "tsc --noEmit --strict --watch",
    "lint": "oxlint",
    "format": "oxfmt --write"
  }
}
```

**Dependencies**:
```bash
npm install --save-dev vite typescript @types/node @types/marked @types/mermaid
npm install --save-dev oxlint oxfmt
```

## Type Dependencies

**Install**:
```bash
npm install --save-dev typescript esbuild @types/node
npm install --save-dev @types/marked @types/mermaid
```

**For turndown & svg-pan-zoom**: Use vendor types or declare global:

```typescript
// src/types.d.ts
declare module 'turndown' {
  export interface TurndownServiceOptions {
    headingStyle?: 'atx' | 'setext';
    codeBlockStyle?: 'fenced' | 'indented';
    bulletListMarker?: '-' | '*' | '+';
  }
  export class TurndownService {
    constructor(options?: TurndownServiceOptions);
    addRule(name: string, rule: any): void;
    turndown(html: string): string;
  }
}

declare module 'svg-pan-zoom' {
  export interface SvgPanZoomOptions {
    zoomEnabled?: boolean;
    controlIconsEnabled?: boolean;
    fit?: boolean;
    center?: boolean;
    minZoom?: number;
    maxZoom?: number;
  }
  export interface PanZoomInstance {
    zoomIn(): void;
    zoomOut(): void;
    resetZoom(): void;
    center(): void;
    destroy(): void;
  }
  export default function svgPanZoom(svg: SVGElement, options?: SvgPanZoomOptions): PanZoomInstance;
}
```

## Module Import Boundaries (Dependency Graph)

```
domHelpers.ts
  (no imports except globals)

state.ts
  import EventEmitter (or use native events)

fileManager.ts
  import StateManager from './state'
  import { STORAGE_KEY } from './state'
  (no imports from rendering, viewModes, search, copyPopover)

rendering.ts
  import StateManager from './state'
  import FileManager from './fileManager'
  import { resolveAssetUrl, escapeAttr } from './domHelpers'

viewModes.ts
  import StateManager from './state'
  import RenderingEngine from './rendering'
  import { getElement } from './domHelpers'

searchManager.ts
  import StateManager from './state'
  import { filterList, expandAncestors } from './domHelpers'

copyPopover.ts
  import StateManager from './state'
  import FileManager from './fileManager'
  import { getSelectionAsMarkdown, copyToClipboard, getTurndownService } from './domHelpers'

app.ts
  import StateManager from './state'
  import FileManager from './fileManager'
  import RenderingEngine from './rendering'
  import ViewModeManager from './viewModes'
  import SearchManager from './searchManager'
  import CopyPopoverManager from './copyPopover'
  import * as initFunctions from './init'
```

**Verification**: Run `npm run type-check` to ensure no cycles.

## Module Max Line Counts

| Module | Target | Content |
|--------|--------|---------|
| state.ts | <150 | StateManager class, interfaces, persistence logic |
| fileManager.ts | <150 | FileManager class, cache/tabs/scroll tracking |
| rendering.ts | <150 | RenderingEngine, marked config, mermaid setup |
| viewModes.ts | <100 | ViewModeManager, button toggles |
| searchManager.ts | <150 | SearchManager, tree filter, content search |
| copyPopover.ts | <150 | CopyPopoverManager, popover positioning, clipboard integration |
| domHelpers.ts | <200 | Utility functions, TurndownService, selection logic |
| app.ts | <100 | Init, event wiring, orchestration |

## External Vendor Libraries (esbuild External)

These are loaded in `index.html` before the bundle and must NOT be bundled:

```html
<script src="/vendor/marked/marked.umd.js"></script>
<script src="/vendor/mermaid/mermaid.min.js"></script>
<script src="/vendor/svg-pan-zoom/svg-pan-zoom.min.js"></script>
<script src="/vendor/turndown/turndown.js"></script>
<script src="/app.bundle.js"></script>
```

Modules reference these as globals:
```typescript
declare const marked: any;
declare const mermaid: any;
declare function svgPanZoom(svg: SVGElement, opts?: any): any;
declare class TurndownService { ... }
```

## Performance & Bundle Size Targets

| Metric | Target | Notes |
|--------|--------|-------|
| Dev server startup | <500ms | Vite instant startup (no bundle needed) |
| HMR (Hot Module Replacement) | <100ms | Vite's ESM-native HMR |
| Build time (production) | <1s | Rolldown-backed Vite build |
| Bundle size (gzipped) | ≤150KB | Production minified + optimized |
| Type coverage | >90% | TypeScript strict mode |
| Lint time | <1s | Oxlint (1000x faster than ESLint) |

## Development Workflow

1. `npm run dev` starts Vite dev server (<500ms startup)
2. Edit a `.ts` or `.tsx` file in `src/`
3. Vite detects change and applies HMR (<100ms)
4. Browser updates automatically (no manual refresh)
5. `npm run type-check` runs TypeScript in parallel (fast feedback)
6. `npm run lint` catches issues with Oxlint instantly

## CI/CD Integration

```bash
npm run type-check    # Fails if TS errors (strict mode)
npm run lint          # Oxlint code quality (fast)
npm run build         # Vite production build (<1s)
npm start             # Start Express server with built assets
```
