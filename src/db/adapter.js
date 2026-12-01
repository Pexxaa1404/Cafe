/**
 * Adapter Database Universal:
 * Membungkus Cloudflare D1 (`env.DB` async) maupun Node.js `node:sqlite` (`DatabaseSync`)
 * dalam satu antarmuka async seragam agar query SQL berjalan 100% identik di Cloud maupun Lokal/Test.
 */

function createD1Adapter(d1Database) {
  return {
    async all(sql, params = []) {
      const stmt = d1Database.prepare(sql).bind(...params);
      const res = await stmt.all();
      return res.results || [];
    },
    async first(sql, params = []) {
      const stmt = d1Database.prepare(sql).bind(...params);
      const row = await stmt.first();
      return row || null;
    },
    async run(sql, params = []) {
      const stmt = d1Database.prepare(sql).bind(...params);
      return await stmt.run();
    },
    async batch(operations) {
      if (!operations || operations.length === 0) return [];
      const stmts = operations.map(op => d1Database.prepare(op.sql).bind(...(op.params || [])));
      return await d1Database.batch(stmts);
    }
  };
}

function createNodeSqliteAdapter(sqliteDb) {
  return {
    async all(sql, params = []) {
      return sqliteDb.prepare(sql).all(...params).map(r => ({ ...r }));
    },
    async first(sql, params = []) {
      const row = sqliteDb.prepare(sql).get(...params);
      return row ? { ...row } : null;
    },
    async run(sql, params = []) {
      return sqliteDb.prepare(sql).run(...params);
    },
    async batch(operations) {
      if (!operations || operations.length === 0) return [];
      sqliteDb.exec('BEGIN TRANSACTION');
      try {
        const out = [];
        for (const op of operations) {
          out.push(sqliteDb.prepare(op.sql).run(...(op.params || [])));
        }
        sqliteDb.exec('COMMIT');
        return out;
      } catch (err) {
        sqliteDb.exec('ROLLBACK');
        throw err;
      }
    }
  };
}

module.exports = {
  createD1Adapter,
  createNodeSqliteAdapter
};
