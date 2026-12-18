-- ============================================================================
-- MIGRATION 0017: Input Pesanan Meeting OWL Tanggal 08 Desember 2026 (PIUTANG)
-- Sumber 3 struk:
-- 1. Nota Bumey: 17x Snack Box @ Rp15.000 = Rp255.000 (pakai MTG-004)
-- 2. ShopeeFood HokBen: Paket D (13 box) = Rp746.000 (MTG-010: HOKBEN)
-- 3. ShopeeFood Kopi Tuku: 10 cup / paket = Rp362.000 (MTG-011: KOPI TUKU)
-- Total Tagihan Piutang OWL = Rp1.363.000 (bisa direvisi jika ada markup)
-- ============================================================================

INSERT OR IGNORE INTO produk (
  kode, kategori, tipe_stok, vendor, nama_produk,
  harga_beli, harga_jual, isi_paket, harga_paket,
  stok_awal_bulan, stok_saat_ini, periode_aktif, aktif, selalu_tersedia
) VALUES
  ('MTG-010', 'Meeting - OWL', 'PESANAN', 'HOKBEN', 'HOKBEN', 746000, 746000, NULL, NULL, 0, 0, '2026-12', 1, 1),
  ('MTG-011', 'Meeting - OWL', 'PESANAN', 'TOKO KOPI TUKU', 'KOPI TUKU', 362000, 362000, NULL, NULL, 0, 0, '2026-12', 1, 1);

DELETE FROM detail_transaksi WHERE id_trx = 'TRX-20261208-OWL-01';
DELETE FROM transaksi WHERE id_trx = 'TRX-20261208-OWL-01';
DELETE FROM piutang WHERE id_piutang = 'PTG-DES-20261208-OWL';

INSERT INTO transaksi (
  id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas,
  subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan,
  metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru,
  kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan
) VALUES (
  'TRX-20261208-OWL-01', '2026-12-08', '13:40:00', 'OWL', 'Departemen',
  'SNACK MEETING / SNACK BOX (17), HOKBEN (1), KOPI TUKU (1)',
  1363000, 0, 1363000, 0, 1363000,
  'PIUTANG', 0, 0, 0, 1363000,
  0, 1363000, 0, 'AKTIF', 'Meeting OWL 8 Des: Bumey 17 box, HokBen Paket D 13 box, Kopi Tuku 10 cup'
);

INSERT INTO detail_transaksi (
  id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor,
  qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item
) VALUES
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-004', 'SNACK MEETING / SNACK BOX', 'Meeting - OWL', 'BUMEY', 17, 15000, 255000, 15000, 255000, 'AKTIF', 'Nota Bumey 8 Des'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-010', 'HOKBEN', 'Meeting - OWL', 'HOKBEN', 1, 746000, 746000, 746000, 746000, 'AKTIF', 'Paket D 13 box (ShopeeFood)'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-011', 'KOPI TUKU', 'Meeting - OWL', 'TOKO KOPI TUKU', 1, 362000, 362000, 362000, 362000, 'AKTIF', '10 cup / paket (ShopeeFood)');

INSERT INTO piutang (
  id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian,
  nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan
) VALUES (
  'PTG-DES-20261208-OWL', '2026-12-08', 'TRX-20261208-OWL-01', 'OWL', 'Departemen',
  'SNACK BOX BUMEY (17), HOKBEN PAKET D (13), KOPI TUKU (10 CUP)',
  1363000, 0, 1363000, 'BELUM_LUNAS', '', '', 'Tagihan Meeting OWL 8 Des 2026'
);

UPDATE pelanggan
SET total_piutang_aktif = COALESCE((
  SELECT SUM(sisa_piutang) FROM piutang
  WHERE piutang.nama_pelanggan = pelanggan.nama AND piutang.status = 'BELUM_LUNAS'
), 0)
WHERE nama = 'OWL';
