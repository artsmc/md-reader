const path = require('path');
const fs = require('fs');
const express = require('express');

const ROOT_DIR = path.resolve(process.env.MD_READER_ROOT || '/home/artsmc/applications');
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

app.use('/vendor/mermaid', express.static(path.join(__dirname, 'node_modules/mermaid/dist')));
app.use('/vendor/svg-pan-zoom', express.static(path.join(__dirname, 'node_modules/svg-pan-zoom/dist')));
app.use('/vendor/marked', express.static(path.join(__dirname, 'node_modules/marked/lib')));
app.use('/vendor/turndown', express.static(path.join(__dirname, 'node_modules/turndown/dist')));
app.use(express.static(path.join(__dirname, 'public')));

function resolveSafe(relPath) {
  const resolved = path.resolve(ROOT_DIR, relPath || '.');
  if (resolved !== ROOT_DIR && !resolved.startsWith(ROOT_DIR + path.sep)) {
    return null;
  }
  return resolved;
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
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      const fileAbs = path.join(dirAbs, entry.name);
      files.push({
        type: 'file',
        name: entry.name,
        path: path.relative(ROOT_DIR, fileAbs),
      });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}

app.get('/api/tree', (req, res) => {
  res.json({ root: ROOT_DIR, tree: buildTree(ROOT_DIR) });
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
    res.json({ path: rel, content });
  });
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

app.listen(PORT, HOST, () => {
  console.log(`md-reader serving ${ROOT_DIR} at http://${HOST}:${PORT}`);
});
