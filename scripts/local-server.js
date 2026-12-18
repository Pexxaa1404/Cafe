/**
 * Server Lokal Berbasis SQLite Permanen (`node:sqlite` -> `data/migcafe.sqlite`)
 * Menjalankan kode SQL & API yang 100% identik dengan Cloudflare Workers + D1.
 * Mendukung akses lokal (`http://localhost:3456`) maupun Wi-Fi lokal (`0.0.0.0:3456`).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { createNodeSqliteAdapter } = require('../src/db/adapter');
const { createRepository } = require('../src/db/repository');

const PORT = Number(process.env.PORT) || 3456;
const PIN_SISTEM = String(process.env.MIG_PIN || '1234').trim();
const rootDir = path.resolve(__dirname, '..');

function initDatabase(dbPath) {
  const isMemory = dbPath === ':memory:';
  if (!isMemory) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new DatabaseSync(dbPath);
  const schemaSql = fs.readFileSync(path.join(rootDir, 'migrations', '0001_schema.sql'), 'utf8');
  sqlite.exec(schemaSql);

  const countRow = sqlite.prepare('SELECT COUNT(*) AS cnt FROM produk').get();
  if (!countRow || Number(countRow.cnt) === 0) {
    const seedSql = fs.readFileSync(path.join(rootDir, 'migrations', '0002_seed_november.sql'), 'utf8');
    sqlite.exec('BEGIN TRANSACTION');
    try {
      sqlite.exec(seedSql);
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  return createRepository(createNodeSqliteAdapter(sqlite));
}

function createHttpServer(repo) {
  return http.createServer((req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && (parsedUrl.pathname === '/' || parsedUrl.pathname === '/index.html')) {
      const html = fs.readFileSync(path.join(rootDir, 'public', 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }

    if (req.method === 'POST' && parsedUrl.pathname.startsWith('/api/')) {
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(raw || '{}');
          const pinClient = String(req.headers['x-mig-pin'] || body.pin || '').trim();
          const action = parsedUrl.pathname.replace('/api/', '');

          if (action === 'verifikasiPin') {
            if (pinClient !== PIN_SISTEM) {
              res.writeHead(401, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: 'PIN akses salah. Masukkan PIN pengelola cafe yang benar.' }));
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ data: { ok: true } }));
          }

          if (pinClient !== PIN_SISTEM) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Sesi PIN tidak valid. Silakan login ulang.' }));
          }

          if (typeof repo[action] !== 'function') {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: `Endpoint /api/${action} tidak ditemukan.` }));
          }

          const payload = body.payload || {};
          let data;
          if (action === 'batalkanTransaksi') {
            data = await repo.batalkanTransaksi(payload.idTrx, payload.alasan);
          } else if (action === 'ambilTransaksiPerTanggal') {
            data = await repo.ambilTransaksiPerTanggal(payload.tanggal);
          } else if (action === 'ambilDetailTransaksi') {
            data = await repo.ambilDetailTransaksi(payload.idTrx);
          } else if (action === 'tutupKasirSore') {
            data = await repo.tutupKasirSore(payload.tanggal);
          } else if (action === 'tutupBukuBulanan') {
            data = await repo.tutupBukuBulanan(payload.periodeTutup, payload.periodeBaru);
          } else if (action === 'ambilKartuStokBulanan') {
            data = await repo.ambilKartuStokBulanan(payload.periode);
          } else if (action === 'ambilLaporanRekap') {
            data = await repo.ambilLaporanRekap(payload.tanggalMulai, payload.tanggalSelesai);
          } else {
            data = await repo[action](payload);
          }

          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ data }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err.message || 'Terjadi kesalahan.' }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });
}

if (require.main === module) {
  const dbFile = path.join(rootDir, 'data', 'migcafe.sqlite');
  const repo = initDatabase(dbFile);
  const server = createHttpServer(repo);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server SQLite MIG Cafe aktif di http://localhost:${PORT} (PIN: ${PIN_SISTEM})`);
    console.log(`Database permanen tersimpan di: ${dbFile}`);
  });
}

module.exports = { initDatabase, createHttpServer };
