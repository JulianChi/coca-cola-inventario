import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function localDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  const migration = readFileSync(new URL('../drizzle/0000_inventory.sql', import.meta.url), 'utf8');
  if (!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'inventory_spaces'").get()) {
    db.exec(migration);
  }
  function execute(query) {
    if (/^\s*(SELECT|PRAGMA)\b/i.test(query.sql)) {
      const results = db.prepare(query.sql).all(...query.parameters);
      return { results, meta: { changes: 0 } };
    }
    const change = db.prepare(query.sql).run(...query.parameters);
    return { results: [], meta: { changes: Number(change.changes) } };
  }
  return {
    prepare(sql) {
      return {
        bind(...parameters) {
          const query = { sql, parameters };
          return {
            query,
            async run() { return execute(query); },
            async first() { return db.prepare(sql).get(...parameters) ?? null; },
          };
        },
      };
    },
    async batch(operations) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = operations.map(operation => execute(operation.query));
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close() { db.close(); },
  };
}
