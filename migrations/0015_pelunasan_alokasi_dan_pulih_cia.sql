-- ============================================================================
-- MIGRATION 0015: Tabel pelunasan_alokasi (agar batal nota otomatis kembalikan
--                 hutang lama yang ikut terbayar) + pulihkan hutang MBA CIA
--                 yang ikut terlunasi saat nota TRX-20261208165826-282 dibatalkan.
-- ============================================================================

CREATE TABLE IF NOT EXISTS pelunasan_alokasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_trx_pembayar TEXT NOT NULL,
  id_piutang TEXT NOT NULL,
  id_trx_asal TEXT NOT NULL,
  nominal INTEGER NOT NULL,
  metode TEXT NOT NULL DEFAULT 'QRIS'
);

CREATE INDEX IF NOT EXISTS idx_pelunasan_pembayar ON pelunasan_alokasi(id_trx_pembayar);

-- Pulihkan hutang tgl 7 Des MBA CIA (Rp25.000) karena nota bayar hari ini (TRX-20261208165826-282) dibatalkan
UPDATE piutang
SET nominal_terbayar = 0,
    sisa_piutang = 25000,
    status = 'BELUM_LUNAS',
    tgl_lunas = '',
    metode_pelunasan = ''
WHERE id_piutang = 'PTG-20261207175610-39'
  AND EXISTS (SELECT 1 FROM transaksi WHERE id_trx = 'TRX-20261208165826-282' AND status_trx = 'BATAL');

UPDATE transaksi
SET masuk_piutang_baru = 25000,
    nominal_qris = 0,
    metode_bayar = 'PIUTANG',
    catatan = ''
WHERE id_trx = 'TRX-20261207175610-798'
  AND EXISTS (SELECT 1 FROM transaksi WHERE id_trx = 'TRX-20261208165826-282' AND status_trx = 'BATAL');

UPDATE pelanggan
SET total_piutang_aktif = COALESCE((
  SELECT SUM(sisa_piutang) FROM piutang
  WHERE piutang.nama_pelanggan = pelanggan.nama AND piutang.status = 'BELUM_LUNAS'
), 0)
WHERE nama = 'MBA CIA';
