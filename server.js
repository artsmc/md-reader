const path = require('path');
const fs = require('fs');
const express = require('express');
const { logEvent, getAskHistory, deleteAskHistory } = require('./activityDb');
const { saveAdhocFile, listAdhocFiles, getAdhocFile, deleteAdhocFile } = require('./adhocDb');

// Crash observability: server.js previously had no equivalent of ai-service's
// Phase 13 handlers, so an unhandled error (e.g. tonight's PayloadTooLargeError
// incident) could kill the whole process silently, with no stderr trail to
// diagnose why the app went dark.
process.on('uncaughtException', (err) => {
  console.error('[server.js] uncaughtException — process will exit:', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  console.error('[server.js] unhandledRejection (continuing):', reason);
});

let ROOT_DIR = path.resolve(process.env.MD_READER_ROOT || '/home/artsmc/applications');
const PORT = parseInt(process.env.MD_READER_PORT || '4400', 10);
const HOST = process.env.MD_READER_HOST || '127.0.0.1';

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.venv', 'venv',
  '__pycache__', '.turbo', '.cache', 'coverage',
]);

// Assets markdown files commonly reference. Deliberately narrow — this route serves files
// by path without the .md restriction /api/file has, so it must not become a general file server.
const ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.bmp', '.ico', '.pdf',
]);

const app = express();

// Default express.json() limit is 100kb — too small for legitimate larger
// payloads (e.g. saving a large ad-hoc file) and was hit by an oversized
// request tonight (PayloadTooLargeError in the dev log).
app.use(express.json({ limit: '5mb' }));

app.use('/vendor/mermaid', express.static(path.join(__dirname, 'node_modules/mermaid/dist')));
app.use('/vendor/svg-pan-zoom', express.static(path.join(__dirname, 'node_modules/svg-pan-zoom/dist')));
app.use('/vendor/marked', express.static(path.join(__dirname, 'node_modules/marked/lib')));
app.use('/vendor/turndown', express.static(path.join(__dirname, 'node_modules/turndown/dist')));

// Never routed through Vite (it's referenced only via a runtime string in
// src/app.ts, invisible to Vite's static module-graph analysis) - served
// directly from source so a cache-version bump takes effect immediately.
app.get('/sw.js', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'sw.js'));
});

function resolveSafe(relPath) {
  const resolved = path.resolve(ROOT_DIR, relPath || '.');
  if (resolved !== ROOT_DIR && !resolved.startsWith(ROOT_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

// Pure-string path normalization — no Node `path` module (hrefs use forward slashes, not OS sep).
// `href`: href as written in markdown source; `filePath`: root-relative path of the linking file.
// MUST stay a character-for-character logic mirror of domHelpers.ts's normalizeRelativePath.
function normalizeRelativePath(href, filePath) {
  const base = href.startsWith('/')
    ? ''
    : filePath.includes('/')
      ? filePath.slice(0, filePath.lastIndexOf('/'))
      : '';
  const combined = (base ? base + '/' : '') + href.replace(/^\//, '');
  const stack = [];
  for (const part of combined.split('/')) {
    if (part === '..') stack.pop();
    else if (part === '.' || part === '') continue;
    else stack.push(part);
  }
  return stack.join('/');
}

function extractLinks(content) {
  const results = [];
  const re = /\[[^\[\]]*\]\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    const raw = m[1].trim();
    if (
      !raw ||
      raw.startsWith('#') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('data:') ||
      /^([a-z][a-z0-9+.-]*:)?\/\//i.test(raw)
    ) continue;
    const withoutFragment = raw.split('#')[0];
    if (!withoutFragment) continue; // was fragment-only after stripping
    if (!withoutFragment.toLowerCase().endsWith('.md')) continue;
    results.push(withoutFragment);
  }
  return results;
}

function buildTree(dirAbs) {
  let entries;
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs = [];
  const files = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.claude') continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const childAbs = path.join(dirAbs, entry.name);
      dirs.push({
        type: 'dir',
        name: entry.name,
        path: path.relative(ROOT_DIR, childAbs),
        children: buildTree(childAbs),
      });
    } else if (entry.isFile() && /\.(md|html?)$/i.test(entry.name)) {
      const fileAbs = path.join(dirAbs, entry.name);
      const fileType = entry.name.toLowerCase().endsWith('.md') ? 'md' : 'html';
      files.push({
        type: 'file',
        name: entry.name,
        path: path.relative(ROOT_DIR, fileAbs),
        fileType,
      });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}

app.get('/api/root', (req, res) => {
  res.json({ root: ROOT_DIR });
});

app.post('/api/root', (req, res) => {
  const raw = req.body && req.body.path;
  if (typeof raw !== 'string' || !raw.trim()) {
    return res.status(400).json({ error: 'invalid_path' });
  }
  const resolved = path.resolve(raw.trim());
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return res.status(400).json({ error: 'not_found' });
  }
  if (!stat.isDirectory()) {
    return res.status(400).json({ error: 'not_a_directory' });
  }
  const previousRoot = ROOT_DIR;
  ROOT_DIR = resolved;
  logEvent('root_switch', resolved, { from: previousRoot, to: resolved });
  res.json({ root: ROOT_DIR });
});

app.get('/api/tree', (req, res) => {
  res.json({ root: ROOT_DIR, tree: buildTree(ROOT_DIR) });
});

app.get('/api/all-files', (req, res) => {
  const files = [];
  collectMdFiles(ROOT_DIR, files);
  res.json({
    files: files.map((abs) => ({
      path: path.relative(ROOT_DIR, abs),
      name: path.basename(abs),
    })),
  });
});

app.get('/api/backlinks', (req, res) => {
  const rel = req.query.path;
  if (typeof rel !== 'string' || !rel.toLowerCase().endsWith('.md')) {
    return res.status(400).json({ error: 'invalid path' });
  }
  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).json({ error: 'invalid path' });

  // Canonical root-relative forward-slash path for the target
  const target = path.relative(ROOT_DIR, abs).split(path.sep).join('/');

  const allFiles = [];
  collectMdFiles(ROOT_DIR, allFiles);

  const backlinks = [];
  for (const fileAbs of allFiles) {
    const fileRel = path.relative(ROOT_DIR, fileAbs).split(path.sep).join('/');
    if (fileRel === target) continue; // exclude self-references
    let content;
    try { content = fs.readFileSync(fileAbs, 'utf8'); } catch { continue; }
    const hrefs = extractLinks(content);
    for (const href of hrefs) {
      if (normalizeRelativePath(href, fileRel) === target) {
        backlinks.push({ path: fileRel, name: path.basename(fileRel) });
        break; // one match per file is sufficient
      }
    }
  }

  backlinks.sort((a, b) => a.path.localeCompare(b.path));
  res.json({ path: target, backlinks });
});

app.get('/api/file', (req, res) => {
  const rel = req.query.path;
  if (typeof rel !== 'string' || !rel.toLowerCase().endsWith('.md')) {
    return res.status(400).json({ error: 'invalid path' });
  }
  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).json({ error: 'invalid path' });

  fs.readFile(abs, 'utf8', (err, content) => {
    if (err) return res.status(404).json({ error: 'not found' });
    fs.stat(abs, (statErr, stat) => {
      const mtimeMs = statErr ? Date.now() : stat.mtimeMs;
      logEvent('file_view', ROOT_DIR, { path: rel });
      res.json({ path: rel, content, mtimeMs });
    });
  });
});

app.put('/api/file', (req, res) => {
  const { path: rel, content, expectedMtimeMs } = req.body || {};

  // Validate path
  if (typeof rel !== 'string' || !rel.toLowerCase().endsWith('.md')) {
    return res.status(400).json({ error: 'invalid path' });
  }

  // Path-traversal guard — MANDATORY, same as GET /api/file
  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).json({ error: 'invalid path' });

  // Validate content type
  if (typeof content !== 'string') {
    return res.status(400).json({ error: 'invalid content' });
  }

  // Stat for conflict check (and existence validation)
  fs.stat(abs, (statErr, stat) => {
    if (statErr) return res.status(404).json({ error: 'not found' });

    // Conflict check
    if (expectedMtimeMs !== undefined && stat.mtimeMs !== expectedMtimeMs) {
      return fs.readFile(abs, 'utf8', (readErr, currentContent) => {
        if (readErr) return res.status(500).json({ error: 'conflict_read_failed' });
        return res.status(409).json({
          error: 'conflict',
          currentContent,
          currentMtimeMs: stat.mtimeMs,
        });
      });
    }

    // Write
    fs.writeFile(abs, content, 'utf8', (writeErr) => {
      if (writeErr) return res.status(500).json({ error: 'write failed' });

      // Get new mtime after write
      fs.stat(abs, (statErr2, newStat) => {
        const newMtime = statErr2 ? Date.now() : newStat.mtimeMs;
        logEvent('file_write', ROOT_DIR, { path: rel });
        res.json({ path: rel, mtimeMs: newMtime });
      });
    });
  });
});

app.post('/api/rename', (req, res) => {
  const { path: rel, newName } = req.body || {};
  if (typeof rel !== 'string' || !rel.toLowerCase().endsWith('.md')) {
    return res.status(400).json({ error: 'invalid_path' });
  }
  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).json({ error: 'invalid_path' });

  if (typeof newName !== 'string' || !newName.trim()) {
    return res.status(400).json({ error: 'invalid_name' });
  }
  const trimmedName = newName.trim();
  // Rename stays within the same directory - no '/' or '\' (no moving via this
  // route), no '.'/'..' segments, and the .md extension is mandatory.
  if (
    trimmedName.includes('/') ||
    trimmedName.includes('\\') ||
    trimmedName === '.' ||
    trimmedName === '..' ||
    !trimmedName.toLowerCase().endsWith('.md')
  ) {
    return res.status(400).json({ error: 'invalid_name' });
  }

  if (!fs.existsSync(abs)) return res.status(404).json({ error: 'not_found' });

  const newAbs = path.join(path.dirname(abs), trimmedName);
  const newRel = path.relative(ROOT_DIR, newAbs);
  // Re-validate the computed destination through resolveSafe too, same as
  // every other route that touches the filesystem — belt-and-suspenders
  // even though same-directory + no '..' segments already can't escape ROOT_DIR.
  if (!resolveSafe(newRel)) return res.status(400).json({ error: 'invalid_name' });
  if (fs.existsSync(newAbs)) return res.status(409).json({ error: 'already_exists' });

  try {
    fs.renameSync(abs, newAbs);
  } catch {
    return res.status(500).json({ error: 'rename_failed' });
  }
  logEvent('file_rename', ROOT_DIR, { from: rel, to: newRel });
  res.json({ path: newRel });
});

function collectMdFiles(dirAbs, out) {
  let entries;
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.claude') continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectMdFiles(path.join(dirAbs, entry.name), out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(path.join(dirAbs, entry.name));
    }
  }
}

const MAX_SEARCH_RESULTS = 50;

app.get('/api/nearby-dirs', (req, res) => {
  const rawPath = (req.query.path || '').toString().trim();
  if (!rawPath) {
    return res.status(400).json({ error: 'invalid_path' });
  }

  const typed = path.resolve(rawPath);
  let parentDir;
  let prefix = '';

  // Determine parentDir and prefix based on whether typed path is an existing directory
  let stat;
  try {
    stat = fs.statSync(typed);
  } catch {
    stat = null;
  }

  if (stat && stat.isDirectory()) {
    parentDir = path.dirname(typed);
    prefix = '';
  } else {
    parentDir = path.dirname(typed);
    prefix = path.basename(typed).toLowerCase();
  }

  // Read parent directory
  let entries;
  try {
    entries = fs.readdirSync(parentDir, { withFileTypes: true });
  } catch {
    return res.json({ dirs: [] });
  }

  const dirs = [];

  for (const entry of entries) {
    // Skip dot-prefixed entries and SKIP_DIRS
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;

    let isDir = false;

    if (entry.isDirectory()) {
      isDir = true;
    } else if (entry.isSymbolicLink()) {
      // Handle symlinks
      try {
        const linkStat = fs.statSync(path.join(parentDir, entry.name));
        if (linkStat.isDirectory()) {
          isDir = true;
        }
      } catch {
        // Skip broken symlinks
        continue;
      }
    }

    if (!isDir) continue;

    // Filter by prefix if applicable
    if (prefix && !entry.name.toLowerCase().startsWith(prefix)) continue;

    dirs.push(entry.name);
  }

  // Sort by localeCompare
  dirs.sort((a, b) => a.localeCompare(b));

  // Cap at 20 entries and map to absolute paths
  const result = dirs.slice(0, 20).map((name) => path.join(parentDir, name));

  res.json({ dirs: result });
});

app.get('/api/search', (req, res) => {
  const q = (req.query.q || '').toString().trim();
  if (q.length < 2) return res.json({ query: q, results: [], truncated: false });

  const qLower = q.toLowerCase();
  const files = [];
  collectMdFiles(ROOT_DIR, files);

  const results = [];
  let matchCount = 0;
  for (const abs of files) {
    let content;
    try {
      content = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const idx = content.toLowerCase().indexOf(qLower);
    if (idx === -1) continue;

    matchCount++;
    if (results.length >= MAX_SEARCH_RESULTS) continue;

    const start = Math.max(0, idx - 40);
    const end = Math.min(content.length, idx + q.length + 40);
    let snippet = content.slice(start, end).replace(/\s+/g, ' ').trim();
    if (start > 0) snippet = '…' + snippet;
    if (end < content.length) snippet += '…';

    results.push({ path: path.relative(ROOT_DIR, abs), snippet });
  }

  res.json({ query: q, results, truncated: matchCount > results.length });
  logEvent('search', ROOT_DIR, {
    query: q,
    resultCount: results.length,
    truncated: matchCount > results.length,
  });
});

app.get('/api/search-multi', (req, res) => {
  const q = (req.query.q || '').toString().trim();
  if (q.length < 2) return res.json({ query: q, results: [], truncated: false });

  const rawRoots = (req.query.roots || '').toString().split(',').map((r) => r.trim()).filter(Boolean);

  const validRoots = [];
  for (const rawRoot of rawRoots) {
    try {
      const stat = fs.statSync(rawRoot);
      if (stat.isDirectory()) validRoots.push(rawRoot);
    } catch {
      // skip silently
    }
  }

  const qLower = q.toLowerCase();
  const results = [];
  let matchCount = 0;

  for (const root of validRoots) {
    const files = [];
    collectMdFiles(root, files);

    for (const abs of files) {
      let content;
      try {
        content = fs.readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      const idx = content.toLowerCase().indexOf(qLower);
      if (idx === -1) continue;

      matchCount++;
      if (results.length >= MAX_SEARCH_RESULTS) continue;

      const start = Math.max(0, idx - 40);
      const end = Math.min(content.length, idx + q.length + 40);
      let snippet = content.slice(start, end).replace(/\s+/g, ' ').trim();
      if (start > 0) snippet = '…' + snippet;
      if (end < content.length) snippet += '…';

      results.push({ path: path.relative(root, abs), root, snippet });
    }
  }

  res.json({ query: q, results, truncated: matchCount > results.length });
  logEvent('search', validRoots[0] || ROOT_DIR, {
    query: q,
    roots: validRoots,
    resultCount: results.length,
  });
});

app.get('/assets/*', (req, res) => {
  const rel = req.params[0];
  const ext = path.extname(rel).toLowerCase();
  if (!ASSET_EXTENSIONS.has(ext)) return res.status(404).end();

  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).end();

  res.sendFile(abs, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

app.get('/raw-html', (req, res) => {
  const rel = req.query.path;
  if (typeof rel !== 'string' || !/\.html?$/i.test(rel)) {
    return res.status(400).end();
  }

  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).end();

  res.sendFile(abs, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

app.post('/api/ask', async (req, res) => {
  const { question, root, model } = req.body || {};
  if (typeof question !== 'string' || !question.trim())
    return res.status(400).json({ error: 'invalid_request' });
  const effectiveRoot  = root  || ROOT_DIR;
  const effectiveModel = model || 'cheap';
  try {
    const r = await fetch('http://127.0.0.1:4401/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, root: effectiveRoot, model: effectiveModel }),
      // Phase 13: tree-search retrieval uses multi-turn agentic tool calling
      // (up to MAX_READ_CALLS round trips), which is inherently slower than
      // Phase 9's single-pass embedding retrieval — 30s was tuned for that
      // older, faster path and caused false proxy_error failures on
      // legitimately-successful multi-tool-call answers (observed ~29-30s
      // with the smart model against a 1,611-file root).
      signal: AbortSignal.timeout(90_000),
    });
    const body = await r.json();
    if (r.ok) {
      logEvent('ask', effectiveRoot, {
        question,
        model:   effectiveModel,
        answer:  body.answer,
        sources: body.sources,
      });
    }
    return res.status(r.ok ? 200 : 502).json(body);
  } catch (err) {
    const down = err.code === 'ECONNREFUSED' || err.name === 'TypeError';
    return res.status(503).json({ error: down ? 'service_unavailable' : 'proxy_error' });
  }
});

app.post('/api/suggest-edit', async (req, res) => {
  const { snippet, context, model, instruction } = req.body || {};
  if (typeof snippet !== 'string' || !snippet.trim())
    return res.status(400).json({ error: 'invalid_request' });
  if (typeof instruction !== 'string' || !instruction.trim())
    return res.status(400).json({ error: 'invalid_request' });
  const effectiveContext = typeof context === 'string' ? context : '';
  const effectiveModel   = model || 'cheap';
  try {
    const r = await fetch('http://127.0.0.1:4401/suggest-edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snippet, context: effectiveContext, model: effectiveModel, instruction }),
      // Single-shot completion, no multi-turn tool-calling loop (unlike /api/ask's
      // 90s), so a much shorter timeout is correct here.
      signal: AbortSignal.timeout(30_000),
    });
    const body = await r.json();
    if (r.ok) {
      logEvent('suggest_edit', ROOT_DIR, {
        snippetLength: snippet.length,
        model: effectiveModel,
      });
    }
    return res.status(r.ok ? 200 : 502).json(body);
  } catch (err) {
    const down = err.code === 'ECONNREFUSED' || err.name === 'TypeError';
    return res.status(503).json({ error: down ? 'service_unavailable' : 'proxy_error' });
  }
});

app.get('/api/ask-history', (req, res) => {
  const root = (req.query.root || '').toString().trim();
  if (!root) return res.status(400).json({ error: 'root_required' });
  const limit = parseInt(req.query.limit, 10) || 50;
  res.json({ history: getAskHistory({ root, limit }) });
});

app.delete('/api/ask-history', (req, res) => {
  const root = (req.query.root || '').toString().trim();
  if (!root) return res.status(400).json({ error: 'root_required' });
  res.json(deleteAskHistory(root));
});

app.post('/api/activity', (req, res) => {
  const { type, root, data } = req.body || {};
  if (type !== 'quick_open')
    return res.status(400).json({ error: 'invalid_type' });
  if (typeof root !== 'string' || !root)
    return res.status(400).json({ error: 'root_required' });
  if (typeof data?.path !== 'string' || data.path.length >= 2000)
    return res.status(400).json({ error: 'invalid_data' });
  logEvent('quick_open', root, { path: data.path });
  res.status(204).end();
});

const MAX_ADHOC_CONTENT_LENGTH = 10_485_760;

app.post('/api/adhoc', (req, res) => {
  // No resolveSafe() needed — content goes to SQLite, not the filesystem.
  const { name, fileType, content } = req.body || {};
  if (typeof name !== 'string' || !name.length || typeof content !== 'string') {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (fileType !== 'md' && fileType !== 'html') {
    return res.status(400).json({ error: 'Invalid fileType' });
  }
  if (content.length > MAX_ADHOC_CONTENT_LENGTH) {
    return res.status(413).json({ error: 'Content too large (max 10 MB)' });
  }

  const result = saveAdhocFile(name, fileType, content);
  if (!result) {
    return res.status(500).json({ error: 'Failed to save file' });
  }

  logEvent('adhoc_open', ROOT_DIR, { name, fileType });
  res.status(200).json({ id: result.id });
});

app.get('/api/adhoc', (req, res) => {
  try {
    res.status(200).json(listAdhocFiles());
  } catch {
    res.status(500).json({ error: 'Failed to list files' });
  }
});

app.get('/api/adhoc/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id < 1) {
    return res.status(400).json({ error: 'Invalid id' });
  }
  const file = getAdhocFile(id);
  if (!file) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.status(200).json(file);
});

app.delete('/api/adhoc/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id < 1) {
    return res.status(400).json({ error: 'Invalid id' });
  }
  try {
    const result = deleteAdhocFile(id);
    res.status(200).json({ deleted: result.deleted });
  } catch {
    res.status(500).json({ error: 'Failed to delete file' });
  }
});

// Vite runs as Express middleware (middlewareMode) rather than its own HTTP
// server: this Express process already owns port 4400 (/api/*, /vendor/*,
// /assets/*, /sw.js), and Vite fills in everything else - transforming
// index.html + /src/app.ts on the fly and serving public/'s other static
// files (style.css, manifest, icons) as publicDir passthrough - with full HMR.
async function start() {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: path.join(__dirname, 'vite.config.ts'),
    server: { middlewareMode: true },
    appType: 'custom',
  });
  app.use(vite.middlewares);

  // appType: 'custom' means Vite's HTML fallback (serving + transforming
  // index.html for "/") is our job, not Vite's - transformIndexHtml injects
  // the HMR client and rewrites the /src/app.ts entry to a servable URL.
  app.use(async (req, res, next) => {
    try {
      const raw = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
      const html = await vite.transformIndexHtml(req.originalUrl, raw);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) {
      next(err);
    }
  });

  app.listen(PORT, HOST, () => {
    console.log(`md-reader serving ${ROOT_DIR} at http://${HOST}:${PORT}`);
  });
}

start();
