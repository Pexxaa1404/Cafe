/**
 * Entrypoint Cloudflare Workers + D1 Database (Opsi 1: Cloud Gratis + Siap Custom Domain)
 * Melayani file statis UI (`public/index.html` via env.ASSETS) dan seluruh endpoint REST `/api/*`.
 */
import adapterPkg from './db/adapter.js';
import repoPkg from './db/repository.js';

const { createD1Adapter } = adapterPkg;
const { createRepository } = repoPkg;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Layani API JSON di bawah /api/*
    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method harus POST.' }, 405);
      }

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

        if (!env.DB) {
          throw new Error('Binding database Cloudflare D1 (DB) belum terpasang di wrangler.toml.');
        }

        const repo = createRepository(createD1Adapter(env.DB));
        const payload = body.payload || {};

        let data;
        switch (action) {
          case 'ambilDataAwal':
            data = await repo.ambilDataAwal();
            break;
          case 'simpanTransaksi':
            data = await repo.simpanTransaksi(payload);
            break;
          case 'batalkanTransaksi':
            data = await repo.batalkanTransaksi(payload.idTrx, payload.alasan);
            break;
          case 'lunasiPiutang':
            data = await repo.lunasiPiutang(payload);
            break;
          case 'simpanMutasiStok':
            data = await repo.simpanMutasiStok(payload);
            break;
          case 'tutupKasirSore':
            data = await repo.tutupKasirSore(payload.tanggal);
            break;
          case 'tutupBukuBulanan':
            data = await repo.tutupBukuBulanan(payload.periodeTutup, payload.periodeBaru);
            break;
          case 'ambilKartuStokBulanan':
            data = await repo.ambilKartuStokBulanan(payload.periode);
            break;
          case 'simpanProdukBaruAtauEdit':
            data = await repo.simpanProdukBaruAtauEdit(payload);
            break;
          case 'hapusProduk':
            data = await repo.hapusProduk(payload);
            break;
          case 'simpanUangMuka':
            data = await repo.simpanUangMuka(payload);
            break;
          case 'ambilDaftarUangMuka':
            data = await repo.ambilDaftarUangMuka();
            break;
          case 'ambilLaporanRekap':
            data = await repo.ambilLaporanRekap(payload.tanggalMulai, payload.tanggalSelesai);
            break;
          default:
            return jsonResponse({ error: `Endpoint /api/${action} tidak dikenal.` }, 404);
        }

        return jsonResponse({ data });
      } catch (err) {
        return jsonResponse({ error: err.message || 'Terjadi kesalahan server.' }, 400);
      }
    }

    // Layani antarmuka Web App statis dari folder public/
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('MIG Cafe Worker aktif.', { status: 200 });
  }
};
