// adhocDb.js
'use strict';
const Database = require('better-sqlite3');
const fs       = require('fs');
const path     = require('path');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });   // no-op if already exists

const db = new Database(path.join(DATA_DIR, 'adhoc.sqlite3'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS adhoc_files (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    file_type  TEXT    NOT NULL CHECK(file_type IN ('md', 'html')),
    content    TEXT    NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

const stmtInsert = db.prepare(
  'INSERT INTO adhoc_files (name, file_type, content, created_at) VALUES (?, ?, ?, ?)'
);
const stmtList   = db.prepare(
  'SELECT id, name, file_type, created_at FROM adhoc_files ORDER BY created_at DESC'
);
const stmtGet    = db.prepare(
  'SELECT id, name, file_type, content, created_at FROM adhoc_files WHERE id = ?'
);
const stmtDelete = db.prepare(
  'DELETE FROM adhoc_files WHERE id = ?'
);

function saveAdhocFile(name, fileType, content) {
  try {
    const info = stmtInsert.run(name, fileType, content, Date.now());
    return { id: info.lastInsertRowid };
  } catch (err) {
    console.error('[adhocDb] saveAdhocFile failed:', err.message);
    return null;
  }
}

function listAdhocFiles() {
  const rows = stmtList.all();
  return rows.map((row) => ({
    id:        row.id,
    name:      row.name,
    fileType:  row.file_type,
    createdAt: row.created_at,
  }));
}

function getAdhocFile(id) {
  const row = stmtGet.get(id);
  if (!row) return null;
  return {
    id:        row.id,
    name:      row.name,
    fileType:  row.file_type,
    content:   row.content,
    createdAt: row.created_at,
  };
}

function deleteAdhocFile(id) {
  const info = stmtDelete.run(id);
  return { deleted: info.changes };
}

module.exports = { saveAdhocFile, listAdhocFiles, getAdhocFile, deleteAdhocFile };
