/**
 * Menghasilkan file migrasi SQL `migrations/0002_seed_november.sql` dari data master Excel November,
 * lengkap dengan bahan baku operasional (Gas, Minyak, Beras, dll) serta penguncian
 * sisa persediaan akhir November (2026-11) menjadi persediaan awal Desember (2026-12).
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const rawBatch = JSON.parse(fs.readFileSync(path.join(root, 'data', 'initial_seed.json'), 'utf8'));

const esc = (v) => `'${String(v ?? '').replace(/'/g, "''")}'`;
const num = (v) => (v === '' || v === null || v === undefined ? 'NULL' : Math.round(Number(v) || 0));

const prodRows = rawBatch.find(b => b.range.startsWith('Master_Produk')).data.slice(1);
const custRows = rawBatch.find(b => b.range.startsWith('Master_Pelanggan')).data.slice(1);
const ptgRows = rawBatch.find(b => b.range.startsWith('Daftar_Piutang')).data.slice(1);

// Tambahkan bahan baku operasional dari sheet 30112026 (tidak tampil di kasir jualan, tapi dihitung untuk belanja UM & stok)
const bahanOperasional = [
  ['OPR-001', 'Bahan Baku & Operasional', 'OPERASIONAL', 'OPERASIONAL', 'GAS ELPIJI', 250000, 0, '', '', 1, 'YA'],
  ['OPR-002', 'Bahan Baku & Operasional', 'OPERASIONAL', 'OPERASIONAL', 'MINYAK GORENG', 43400, 0, '', '', 0, 'YA'],
  ['OPR-003', 'Bahan Baku & Operasional', 'OPERASIONAL', 'OPERASIONAL', 'GARAM / ROYCO BUMBU', 25000, 0, '', '', 0, 'YA'],
  ['OPR-004', 'Bahan Baku & Operasional', 'OPERASIONAL', 'OPERASIONAL', 'PLASTIK ES & KEMASAN', 15000, 0, '', '', 1, 'YA'],
  ['OPR-005', 'Bahan Baku & Operasional', 'OPERASIONAL', 'OPERASIONAL', 'CILOK BAHAN (100 PCS)', 400, 0, '', '', 76, 'YA'],
  ['OPR-006', 'Bahan Baku & Operasional', 'OPERASIONAL', 'OPERASIONAL', 'SAWI SAYURAN', 10000, 0, '', '', 1, 'YA']
];

const semuaProduk = [...prodRows, ...bahanOperasional];
const sqlLines = [
  '-- ============================================================================',
  '-- DATA AWAL MIG CAFE (HASIL CUT-OFF 30 NOVEMBER 2026 -> AWAL DESEMBER 2026)',
  '-- ============================================================================\n'
];

for (const r of semuaProduk) {
  const [kode, kategori, tipeStok, vendor, nama, hb, hj, isiPaket, hargaPaket, stokAkhirNov] = r;
  // Logika inti: Barang STOK & OPERASIONAL membawa sisa akhir bulan menjadi stok_awal_bulan baru,
  // sedangkan barang HARIAN / KONSINYASI mulai dari 0 di bulan/hari baru!
  const terbawaBulanBaru = (tipeStok === 'STOK' || tipeStok === 'OPERASIONAL') ? Math.round(Number(stokAkhirNov) || 0) : 0;

  sqlLines.push(
    `INSERT OR IGNORE INTO produk (kode, kategori, tipe_stok, vendor, nama_produk, harga_beli, harga_jual, isi_paket, harga_paket, stok_awal_bulan, stok_saat_ini, periode_aktif, aktif) VALUES (${esc(kode)}, ${esc(kategori)}, ${esc(tipeStok)}, ${esc(vendor || '-')}, ${esc(nama)}, ${Math.round(Number(hb) || 0)}, ${Math.round(Number(hj) || 0)}, ${num(isiPaket)}, ${num(hargaPaket)}, ${terbawaBulanBaru}, ${terbawaBulanBaru}, '2026-12', 1);`
  );

  // Rekam histori Cut-Off Persediaan November 2026 -> Desember 2026 untuk barang STOK & OPERASIONAL
  if (tipeStok === 'STOK' || tipeStok === 'OPERASIONAL') {
    const hbInt = Math.round(Number(hb) || 0);
    const nilaiAkhir = terbawaBulanBaru * hbInt;
    sqlLines.push(
      `INSERT OR IGNORE INTO snapshot_persediaan_bulanan (periode_tutup, periode_baru, tgl_proses, kode_produk, nama_produk, kategori, tipe_stok, stok_awal_bulan, qty_masuk, qty_terjual, qty_rusak_tdk_laku, stok_akhir_bulan, stok_awal_bulan_baru, harga_beli_satuan, nilai_persediaan_akhir) VALUES ('2026-11', '2026-12', '2026-11-30', ${esc(kode)}, ${esc(nama)}, ${esc(kategori)}, ${esc(tipeStok)}, ${terbawaBulanBaru}, 0, 0, 0, ${terbawaBulanBaru}, ${terbawaBulanBaru}, ${hbInt}, ${nilaiAkhir});`
    );
  }
}

sqlLines.push('\n-- MASTER PELANGGAN & DEPARTEMEN');
for (const c of custRows) {
  const [id, nama, tipe, deposit, piutangAktif, catatan] = c;
  sqlLines.push(
    `INSERT OR IGNORE INTO pelanggan (id_pelanggan, nama, tipe, saldo_deposit, total_piutang_aktif, catatan) VALUES (${esc(id)}, ${esc(nama)}, ${esc(tipe)}, ${Math.round(Number(deposit) || 0)}, ${Math.round(Number(piutangAktif) || 0)}, ${esc(catatan)});`
  );
}

sqlLines.push('\n-- DAFTAR PIUTANG AKTIF BAWAAN NOVEMBER 2026');
for (const p of ptgRows) {
  const [idPtg, tglBeli, idTrx, nama, tipe, rincian, nom, terbayar, sisa, status] = p;
  sqlLines.push(
    `INSERT OR IGNORE INTO piutang (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan) VALUES (${esc(idPtg)}, ${esc(tglBeli)}, ${esc(idTrx)}, ${esc(nama)}, ${esc(tipe)}, ${esc(rincian)}, ${Math.round(Number(nom) || 0)}, ${Math.round(Number(terbayar) || 0)}, ${Math.round(Number(sisa) || 0)}, ${esc(status)}, '', '', '');`
  );
}

fs.writeFileSync(path.join(root, 'migrations', '0002_seed_november.sql'), sqlLines.join('\n') + '\n', 'utf8');
console.log(`Berhasil membuat migrations/0002_seed_november.sql (${semuaProduk.length} produk, ${custRows.length} pelanggan, ${ptgRows.length} piutang).`);
