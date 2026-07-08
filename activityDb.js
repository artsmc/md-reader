// activityDb.js
'use strict';
const Database = require('better-sqlite3');
const fs       = require('fs');
const path     = require('path');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });   // no-op if already exists

const db = new Database(path.join(DATA_DIR, 'activity.sqlite3'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    type       TEXT    NOT NULL,
    root       TEXT    NOT NULL,
    created_at INTEGER NOT NULL,
    data       TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_type_root_created
    ON events(type, root, created_at);
`);

const stmtInsert    = db.prepare(
  'INSERT INTO events (type, root, created_at, data) VALUES (?, ?, ?, ?)'
);
const stmtGetAsk    = db.prepare(
  'SELECT * FROM events WHERE type = ? AND root = ? ORDER BY created_at DESC LIMIT ?'
);
const stmtDeleteAsk = db.prepare(
  'DELETE FROM events WHERE type = ? AND root = ?'
);

function logEvent(type, root, dataObj) {
  try {
    stmtInsert.run(type, root, Date.now(), JSON.stringify(dataObj));
  } catch (err) {
    console.error('[activityDb] logEvent failed:', err.message);
  }
}

function getAskHistory({ root, limit }) {
  const cap  = Math.min(limit || 50, 200);
  const rows = stmtGetAsk.all('ask', root, cap);
  return rows.map((row) => {
    let d = {};
    try { d = JSON.parse(row.data); } catch { /* leave empty */ }
    return {
      id:        row.id,
      root:      row.root,
      createdAt: row.created_at,
      question:  d.question ?? '',
      answer:    d.answer   ?? '',
      sources:   d.sources  ?? [],
      model:     d.model    ?? 'cheap',
    };
  });
}

function deleteAskHistory(root) {
  const info = stmtDeleteAsk.run('ask', root);
  return { deleted: info.changes };
}

module.exports = { logEvent, getAskHistory, deleteAskHistory };
