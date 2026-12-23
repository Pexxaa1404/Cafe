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
      const action = url.pathname.replace('/api/', '');

      // Endpoint publik (tanpa PIN) khusus untuk halaman menu karyawan (/menu.html) — tanpa data HPP/keuangan
      if (action === 'menuPublik' && (request.method === 'GET' || request.method === 'POST')) {
        try {
          if (!env.DB) throw new Error('Binding database Cloudflare D1 (DB) belum terpasang.');
          const d1Adapter = createD1Adapter(env.DB);
          await createRepository(d1Adapter).pastikanResetHarianOtomatis();
          const rows = await d1Adapter.all(
            "SELECT kode, kategori, nama_produk, harga_jual, isi_paket, harga_paket, stok_saat_ini FROM produk WHERE aktif = 1 AND tipe_stok != 'OPERASIONAL' AND stok_saat_ini > 0 ORDER BY kategori, nama_produk"
          );
          return jsonResponse({
            data: {
              produk: rows.map(r => ({
                Kode: r.kode,
                Kategori: r.kategori,
                Nama_Produk: r.nama_produk,
                Harga_Jual: Number(r.harga_jual) || 0,
                Isi_Paket: r.isi_paket ? Number(r.isi_paket) : null,
                Harga_Paket: r.harga_paket ? Number(r.harga_paket) : null,
                Stok_Saat_Ini: Number(r.stok_saat_ini) || 0
              }))
            }
          });
        } catch (err) {
          return jsonResponse({ error: err.message || 'Gagal memuat katalog publik.' }, 500);
        }
      }

      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method harus POST.' }, 405);
      }

      try {
        const accounts = {
          admin: {
            pass: String(env.USER_ADMIN_PASS || env.MIG_PIN || '1234').trim(),
            role: 'ADMIN',
            displayName: 'Admin'
          },
          sifa: {
            pass: String(env.USER_SIFA_PASS || 'sifa123').trim(),
            role: 'PENGELOLA',
            displayName: 'Sifa (Pengelola)'
          },
          ratih: {
            pass: String(env.USER_RATIH_PASS || 'ratih123').trim(),
            role: 'KEUANGAN',
            displayName: 'Ratih (Keuangan)'
          }
        };

        const body = await request.json().catch(() => ({}));
        const userClient = String(request.headers.get('x-mig-user') || body.username || 'admin').trim().toLowerCase();
        const passClient = String(request.headers.get('x-mig-pin') || body.password || body.pin || '').trim();

        const acc = accounts[userClient];
        const valid = Boolean(acc && passClient && passClient === acc.pass);
        const role = valid ? acc.role : null;

        if (action === 'verifikasiPin' || action === 'login') {
          if (!valid) {
            return jsonResponse({ error: 'Username atau Password salah. Silakan cek kembali.' }, 401);
          }
          if (env.DB) {
            const loginRepo = createRepository(createD1Adapter(env.DB));
            await loginRepo.catatAktivitas({
              username: userClient,
              displayName: acc.displayName,
              role: acc.role,
              aksi: 'login',
              ringkasan: `Login ke aplikasi sebagai ${acc.displayName}`
            }).catch(() => {});
          }
          return jsonResponse({
            data: { ok: true, username: userClient, displayName: acc.displayName, role: acc.role }
          });
        }

        if (!valid) {
          return jsonResponse({ error: 'Sesi login tidak valid. Silakan login ulang.' }, 401);
        }

        // Pembatasan akses per role di sisi server
        const allowedByRole = {
          PENGELOLA: new Set([
            'ambilDataAwal', 'simpanTransaksi', 'simpanOrderMeetingBesar', 'ambilDaftarMeeting',
            'batalkanTransaksi', 'lunasiPiutang',
            'ambilTransaksiPerTanggal', 'ambilDetailTransaksi', 'revisiTransaksi',
            'simpanMutasiStok', 'tutupKasirSore', 'ambilKartuStokBulanan', 'simpanProdukBaruAtauEdit',
            'hapusProduk', 'aktifkanProduk', 'toggleSelaluTersedia',
            'ambilRiwayatPelanggan', 'simpanPelanggan', 'ambilLaporanRekap',
            'simpanLampiranNota', 'ambilDaftarLampiranNota', 'hapusLampiranNota',
            'heartbeatPresence', 'keluarPresence', 'ambilRiwayatAktivitas'
          ]),
          KEUANGAN: new Set([
            'ambilDataAwal', 'lunasiPiutang', 'ambilKartuStokBulanan', 'tutupBukuBulanan',
            'ambilTransaksiPerTanggal', 'ambilDetailTransaksi',
            'simpanUangMuka', 'hapusUangMuka', 'tambahBelanjaUM', 'editBelanjaUM', 'hapusBelanjaUM',
            'ambilDaftarUangMuka', 'ambilLaporanRekap', 'ambilRiwayatPelanggan',
            'simpanLampiranNota', 'ambilDaftarLampiranNota', 'hapusLampiranNota',
            'heartbeatPresence', 'keluarPresence', 'ambilRiwayatAktivitas'
          ])
        };

        if (role !== 'ADMIN' && !allowedByRole[role]?.has(action)) {
          return jsonResponse({ error: `Akses ditolak: akun ${acc.displayName} tidak memiliki izin untuk aksi ini.` }, 403);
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
          case 'simpanOrderMeetingBesar':
            data = await repo.simpanOrderMeetingBesar(payload);
            break;
          case 'ambilDaftarMeeting':
            data = await repo.ambilDaftarMeeting(payload);
            break;
          case 'batalkanTransaksi':
            data = await repo.batalkanTransaksi(payload.idTrx, payload.alasan);
            break;
          case 'ambilTransaksiPerTanggal':
            data = await repo.ambilTransaksiPerTanggal(payload.tanggal);
            break;
          case 'ambilDetailTransaksi':
            data = await repo.ambilDetailTransaksi(payload.idTrx);
            break;
          case 'revisiTransaksi':
            data = await repo.revisiTransaksi(payload);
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
          case 'aktifkanProduk':
            data = await repo.aktifkanProduk(payload);
            break;
          case 'toggleSelaluTersedia':
            data = await repo.toggleSelaluTersedia(payload);
            break;
          case 'simpanUangMuka':
            data = await repo.simpanUangMuka(payload);
            break;
          case 'hapusUangMuka':
            data = await repo.hapusUangMuka(payload.idUm);
            break;
          case 'tambahBelanjaUM':
            data = await repo.tambahBelanjaUM(payload);
            break;
          case 'editBelanjaUM':
            data = await repo.editBelanjaUM(payload);
            break;
          case 'hapusBelanjaUM':
            data = await repo.hapusBelanjaUM(payload.idLog);
            break;
          case 'ambilDaftarUangMuka':
            data = await repo.ambilDaftarUangMuka();
            break;
          case 'simpanLampiranNota':
            data = await repo.simpanLampiranNota(payload);
            break;
          case 'ambilDaftarLampiranNota':
            data = await repo.ambilDaftarLampiranNota();
            break;
          case 'hapusLampiranNota':
            data = await repo.hapusLampiranNota(payload.id);
            break;
          case 'ambilLaporanRekap':
            data = await repo.ambilLaporanRekap(payload.tanggalMulai, payload.tanggalSelesai);
            break;
          case 'ambilRiwayatPelanggan':
            data = await repo.ambilRiwayatPelanggan(payload.namaPelanggan);
            break;
          case 'simpanPelanggan':
            data = await repo.simpanPelanggan(payload);
            break;
          case 'hapusPelanggan':
            data = await repo.hapusPelanggan(payload.nama);
            break;
          case 'heartbeatPresence':
            data = await repo.heartbeatPresence({
              ...payload,
              username: userClient,
              displayName: acc.displayName,
              role: acc.role
            });
            break;
          case 'keluarPresence':
            data = await repo.keluarPresence(payload.sessionId);
            break;
          case 'ambilRiwayatAktivitas':
            data = await repo.ambilRiwayatAktivitas(payload);
            break;
          default:
            return jsonResponse({ error: `Endpoint /api/${action} tidak dikenal.` }, 404);
        }

        // Catat otomatis aksi penting ke Riwayat Penggunaan Fitur agar bisa dipantau siapa ubah apa
        const fmtRp = (n) => `Rp${Number(n || 0).toLocaleString('id-ID')}`;
        const aksiLog = {
          simpanTransaksi: () => {
            const jmlItem = (payload.items || []).reduce((a, b) => a + (Number(b.qty) || 0), 0);
            const total = data?.totalBelanja ?? payload.totalBelanja ?? 0;
            const tgl = payload.tanggal ? ` · tgl ${payload.tanggal}` : '';
            return `Simpan nota ${payload.namaPelanggan || 'UMUM'} (${jmlItem} item, ${fmtRp(total)}, ${payload.metodeBayar || 'QRIS'}${tgl})`;
          },
          simpanOrderMeetingBesar: () => {
            const tgl = payload.tanggal ? ` · tgl ${payload.tanggal}` : '';
            return `Simpan Tagihan Meeting ${data?.namaPelanggan || payload.namaPelanggan || ''} (${data?.jumlahPax || payload.jumlahPax || 1} pax, Tagihan ${fmtRp(data?.totalTagihan)}, Modal ${fmtRp(data?.totalModal)}, Margin ${fmtRp(data?.margin)}${tgl})`;
          },
          revisiTransaksi: () => {
            const jmlItem = (payload.items || []).reduce((a, b) => a + (Number(b.qty) || 0), 0);
            const tgl = payload.tanggal ? `, tgl ${payload.tanggal}` : '';
            return `Revisi nota ${payload.idTrx || ''} → ${payload.namaPelanggan || 'UMUM'} (${jmlItem} item, ${payload.metodeBayar || 'QRIS'}${tgl})`;
          },
          batalkanTransaksi: () => `Batalkan nota ${payload.idTrx || ''}${payload.alasan ? ` · Alasan: ${payload.alasan}` : ''}`,
          lunasiPiutang: () => `Lunasi hutang ${payload.namaPelanggan || ''} ${fmtRp(payload.nominalBayar)} (${payload.metode || 'QRIS'}${payload.catatan ? ` · ${payload.catatan}` : ''})`,
          simpanProdukBaruAtauEdit: () => `${payload.kode ? 'Edit' : 'Tambah'} menu "${String(payload.namaProduk || '').toUpperCase()}" (Beli ${fmtRp(payload.hargaBeli)} / Jual ${fmtRp(payload.hargaJual)}, Stok ${payload.stokAwal ?? 0})`,
          hapusProduk: () => `Arsipkan/nonaktifkan menu ${payload.kode || ''}`,
          aktifkanProduk: () => `Pulihkan menu ${payload.kode || ''}`,
          toggleSelaluTersedia: () => `Ubah mode menu ${payload.kode || ''} → ${data?.selaluTersedia ? 'Selalu Ada' : 'Pakai Stok'}`,
          simpanMutasiStok: () => {
            const daftar = (payload.items || []).slice(0, 3).map(i => `${i.namaProduk || i.kode} (${i.qty})`).join(', ');
            const sisa = (payload.items || []).length > 3 ? ` +${payload.items.length - 3} lainnya` : '';
            return `Update stok [${payload.jenisMutasi || 'STOK_MASUK'}]: ${daftar}${sisa}`;
          },
          tutupKasirSore: () => `Jalankan Tutup Kasir Sore (${data?.jumlahDireset ?? 0} menu harian direset)`,
          tutupBukuBulanan: () => `Tutup buku bulanan ${payload.periodeTutup || ''} → ${payload.periodeBaru || ''}`,
          simpanUangMuka: () => `Simpan Uang Muka "${payload.judulUm || ''}" (${fmtRp(payload.nominalUm)})`,
          hapusUangMuka: () => `Hapus Uang Muka ${payload.idUm || ''}`,
          tambahBelanjaUM: () => `Tambah belanja UM "${payload.namaProduk || ''}" (${fmtRp(payload.totalHpp || (Number(payload.qty || 1) * Number(payload.hargaBeli || 0)))})`,
          editBelanjaUM: () => `Edit belanja UM "${payload.namaProduk || ''}" (${fmtRp(Number(payload.qty || 1) * Number(payload.hargaBeli || 0))})`,
          hapusBelanjaUM: () => `Hapus belanja UM ${payload.idLog || ''}`,
          simpanPelanggan: () => `Simpan pelanggan "${String(payload.nama || '').toUpperCase()}" (${payload.tipe || 'Karyawan'})`,
          hapusPelanggan: () => `Hapus pelanggan "${String(payload.nama || '').toUpperCase()}"`
        };
        if (aksiLog[action]) {
          await repo.catatAktivitas({
            username: userClient,
            displayName: acc.displayName,
            role: acc.role,
            aksi: action,
            ringkasan: aksiLog[action]()
          }).catch(() => {});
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
