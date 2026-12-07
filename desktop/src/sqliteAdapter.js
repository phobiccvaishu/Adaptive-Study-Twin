/**
 * SQLite adapter for the shared store, using Node's built-in `node:sqlite`
 * (bundled with Electron 45 / Node 24). No native addon is needed, which
 * matters on Windows PCs with Smart App Control and keeps packaging simple.
 */
import { DatabaseSync } from 'node:sqlite';

const bind = (params = []) => params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
// node:sqlite returns null-prototype rows; give IPC and callers plain objects.
const plain = (row) => (row ? { ...row } : row);

export function openSqlite(path) {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = db.prepare(sql);
      if (cache.size > 200) cache.clear();
      cache.set(sql, s);
    }
    return s;
  };
  return {
    async exec(sql) { db.exec(sql); },
    async run(sql, params) {
      const r = stmt(sql).run(...bind(params));
      return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
    },
    async all(sql, params) { return stmt(sql).all(...bind(params)).map(plain); },
    async get(sql, params) { return plain(stmt(sql).get(...bind(params))); },
    close() { db.close(); },
  };
}
