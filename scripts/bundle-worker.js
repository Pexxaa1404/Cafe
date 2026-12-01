/**
 * Menggabungkan logika inti, adapter D1, repositori SQL, dan antarmuka HTML
 * ke dalam satu ES module murni untuk deployment cepat ke Cloudflare Workers.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const logic = fs.readFileSync(path.join(root, 'src', 'core', 'logic.js'), 'utf8').replace(/\/\/ Ekspor modul[\s\S]*$/m, '').trim();
const adapter = fs.readFileSync(path.join(root, 'src', 'db', 'adapter.js'), 'utf8').replace(/module\.exports[\s\S]*$/m, '').trim();
const repo = fs.readFileSync(path.join(root, 'src', 'db', 'repository.js'), 'utf8')
  .replace(/const \{[\s\S]*?require\('\.\.\/core\/logic'\);/m, '')
  .replace(/module\.exports[\s\S]*$/m, '')
  .trim();
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

const workerCode = `${logic}

${adapter}

${repo}

const INDEX_HTML = ${JSON.stringify(html)};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'POST') return jsonResponse({ error: 'Method harus POST.' }, 405);
      try {
        const pinSistem = String(env.MIG_PIN || '1234').trim();
        const body = await request.json().catch(() => ({}));
        const pinClient = String(request.headers.get('x-mig-pin') || body.pin || '').trim();
        const action = url.pathname.replace('/api/', '');

        if (action === 'verifikasiPin') {
          if (pinClient !== pinSistem) {
            return jsonResponse({ error: 'PIN akses salah. Masukkan PIN pengelola cafe yang benar.' }, 401);
          }
          return jsonResponse({ data: { ok: true } });
        }

        if (pinClient !== pinSistem) {
          return jsonResponse({ error: 'Sesi PIN tidak valid. Silakan login ulang.' }, 401);
        }

        const repoInst = createRepository(createD1Adapter(env.DB));
        const payload = body.payload || {};
        let data;

        if (action === 'batalkanTransaksi') data = await repoInst.batalkanTransaksi(payload.idTrx, payload.alasan);
        else if (action === 'tutupKasirSore') data = await repoInst.tutupKasirSore(payload.tanggal);
        else if (action === 'tutupBukuBulanan') data = await repoInst.tutupBukuBulanan(payload.periodeTutup, payload.periodeBaru);
        else if (action === 'ambilKartuStokBulanan') data = await repoInst.ambilKartuStokBulanan(payload.periode);
        else if (action === 'ambilLaporanRekap') data = await repoInst.ambilLaporanRekap(payload.tanggalMulai, payload.tanggalSelesai);
        else if (typeof repoInst[action] === 'function') data = await repoInst[action](payload);
        else return jsonResponse({ error: 'Endpoint tidak dikenal.' }, 404);

        return jsonResponse({ data });
      } catch (err) {
        console.error(JSON.stringify({ level: 'error', message: err.message }));
        return jsonResponse({ error: err.message || 'Terjadi kesalahan server.' }, 400);
      }
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response(INDEX_HTML, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
};
`;

const outFile = process.argv[2] || path.join(root, 'src', 'worker.mjs');
fs.writeFileSync(outFile, workerCode, 'utf8');
console.log(`Bundel Worker berhasil ditulis ke ${outFile} (${workerCode.length} bytes)`);
