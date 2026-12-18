-- ============================================================================
-- MIGRATION 0008: Update & Rekonsiliasi Data 07 Desember 2026 dari CSV
-- Sumber: LAPORAN PENJUALAN 01-30 DESEMBER(07122026).csv
--
-- Perbaikan:
-- 1. Hapus duplikat transaksi MBA AYI (TRX-20261207174614-824, Rp25.000 QRIS)
--    karena sudah tercatat di TRX-20261207170823-130 (menu HARIAN, tidak ubah STOK).
-- 2. Ubah transaksi MBA SUCI (TRX-20261207181554-898, Rp42.000) dari PIUTANG
--    menjadi QRIS sesuai CSV PEMBAYARAN QRIS, dan hapus piutang PTG-20261207181554-56.
-- 3. Tambahkan transaksi PIUTANG PAK RAMA yang belum masuk (JUS NANAS 1,
--    CHIKI TWIS 3, POTABEE 2 = Rp25.000), beserta detail, piutang, dan potong stok.
-- 4. Sinkronkan total_piutang_aktif di tabel pelanggan.
-- ============================================================================

-- 1. Hapus duplikat MBA AYI (TRX-20261207174614-824)
DELETE FROM detail_transaksi WHERE id_trx = 'TRX-20261207174614-824';
DELETE FROM transaksi WHERE id_trx = 'TRX-20261207174614-824';

-- 2. Ubah MBA SUCI (TRX-20261207181554-898) dari PIUTANG -> QRIS
UPDATE transaksi
SET metode_bayar = 'QRIS',
    nominal_qris = 42000,
    masuk_piutang_baru = 0,
    catatan = 'Update dari CSV 07 Des 2026: bayar QRIS'
WHERE id_trx = 'TRX-20261207181554-898';

DELETE FROM piutang WHERE id_piutang = 'PTG-20261207181554-56';

-- 3. Tambahkan transaksi PIUTANG PAK RAMA (idempotent: potong stok hanya jika transaksi belum ada)
UPDATE produk
SET stok_saat_ini = MAX(0, stok_saat_ini - 1)
WHERE kode = 'JJN-054'
  AND NOT EXISTS (SELECT 1 FROM transaksi WHERE id_trx = 'TRX-20261207-RAMA-01');

UPDATE produk
SET stok_saat_ini = MAX(0, stok_saat_ini - 3)
WHERE kode = 'JJN-013'
  AND NOT EXISTS (SELECT 1 FROM transaksi WHERE id_trx = 'TRX-20261207-RAMA-01');

UPDATE produk
SET stok_saat_ini = MAX(0, stok_saat_ini - 2)
WHERE kode = 'JJN-023'
  AND NOT EXISTS (SELECT 1 FROM transaksi WHERE id_trx = 'TRX-20261207-RAMA-01');

INSERT OR IGNORE INTO transaksi (
  id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas,
  subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan,
  metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru,
  kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan
) VALUES (
  'TRX-20261207-RAMA-01', '2026-12-07', '18:35:00', 'PAK RAMA', 'Karyawan',
  'JUS NANAS (1), CHIKI TWIS (3), POTABEE (2)',
  25000, 0, 25000, 0, 25000,
  'PIUTANG', 0, 0, 0, 25000,
  0, 15533, 9467, 'AKTIF', 'Import susulan dari CSV 07 Des 2026'
);

DELETE FROM detail_transaksi WHERE id_trx = 'TRX-20261207-RAMA-01';

INSERT INTO detail_transaksi (
  id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor,
  qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item
) VALUES
  ('TRX-20261207-RAMA-01', '2026-12-07', 'PAK RAMA', 'JJN-054', 'JUS NANAS', 'Persediaan - Jajanan', '-', 1, 6533, 6533, 10000, 10000, 'AKTIF', 'CSV 07 Des 2026'),
  ('TRX-20261207-RAMA-01', '2026-12-07', 'PAK RAMA', 'JJN-013', 'CHIKI TWIS', 'Persediaan - Jajanan', '-', 3, 1800, 5400, 3000, 9000, 'AKTIF', 'CSV 07 Des 2026'),
  ('TRX-20261207-RAMA-01', '2026-12-07', 'PAK RAMA', 'JJN-023', 'POTABEE', 'Persediaan - Jajanan', '-', 2, 1800, 3600, 3000, 6000, 'AKTIF', 'CSV 07 Des 2026');

INSERT OR IGNORE INTO piutang (
  id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian,
  nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan
) VALUES (
  'PTG-DES-20261207-RAMA', '2026-12-07', 'TRX-20261207-RAMA-01', 'PAK RAMA', 'Karyawan',
  'JUS NANAS 1, TWIS 3, POTABEE 2',
  25000, 0, 25000, 'BELUM_LUNAS', '', '', 'Import susulan dari CSV 07 Des 2026'
);

-- 4. Sinkronkan total_piutang_aktif semua pelanggan dengan tabel piutang BELUM_LUNAS
UPDATE pelanggan
SET total_piutang_aktif = COALESCE((
  SELECT SUM(sisa_piutang) FROM piutang
  WHERE piutang.nama_pelanggan = pelanggan.nama AND piutang.status = 'BELUM_LUNAS'
), 0);
