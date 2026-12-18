-- ============================================================================
-- MIGRATION 0018: Tambah Pesanan Meeting OWL Tanggal 07 Desember 2026 (PIUTANG)
-- Sumber: LAPORAN PENJUALAN 01-30 DESEMBER(07122026).csv (baris 28-41)
-- - KALEYO: NASI BEBEK (11 pcs) — Beli Rp620.500
-- - TUKU: KST, KST HOT, COKLAT, MILK TEA (14 pcs) — Beli Rp362.000
-- - BU MEY: SNACK BOX (14 pcs) — Beli Rp210.000
-- Total HPP = Rp1.192.500 | Total Tagihan Jual OWL (14 pax @115k) = Rp1.610.000
-- Margin = Rp417.500
-- ============================================================================

INSERT OR IGNORE INTO produk (
  kode, kategori, tipe_stok, vendor, nama_produk,
  harga_beli, harga_jual, isi_paket, harga_paket,
  stok_awal_bulan, stok_saat_ini, periode_aktif, aktif, selalu_tersedia
) VALUES
  ('MTG-012', 'Meeting - OWL', 'PESANAN', 'KALEYO', 'NASI BEBEK KALEYO', 56409, 76182, NULL, NULL, 0, 0, '2026-12', 1, 1);

DELETE FROM detail_transaksi WHERE id_trx = 'TRX-20261207-OWL-01';
DELETE FROM transaksi WHERE id_trx = 'TRX-20261207-OWL-01';
DELETE FROM piutang WHERE id_piutang = 'PTG-DES-20261207-OWL';

INSERT INTO transaksi (
  id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas,
  subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan,
  metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru,
  kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan
) VALUES (
  'TRX-20261207-OWL-01', '2026-12-07', '12:00:00', 'OWL', 'Departemen',
  'NASI BEBEK KALEYO (11), KOPI TUKU (14), SNACK BOX BU MEY (14) — Paket 14 pax @115rb',
  1610000, 0, 1610000, 0, 1610000,
  'PIUTANG', 0, 0, 0, 1610000,
  0, 1192500, 417500, 'AKTIF', 'Meeting OWL 7 Des 2026 dari CSV (14 pax @ Rp115.000)'
);

INSERT INTO detail_transaksi (
  id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor,
  qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item
) VALUES
  ('TRX-20261207-OWL-01', '2026-12-07', 'OWL', 'MTG-012', 'NASI BEBEK KALEYO', 'Meeting - OWL', 'KALEYO', 11, 56409, 620500, 76182, 838000, 'AKTIF', 'CSV 7 Des OWL'),
  ('TRX-20261207-OWL-01', '2026-12-07', 'OWL', 'MTG-011', 'KOPI TUKU', 'Meeting - OWL', 'TUKU', 14, 25857, 362000, 35143, 492000, 'AKTIF', 'KST, KST HOT, COKLAT, MILK TEA'),
  ('TRX-20261207-OWL-01', '2026-12-07', 'OWL', 'MTG-004', 'SNACK MEETING / SNACK BOX', 'Meeting - OWL', 'BU MEY', 14, 15000, 210000, 20000, 280000, 'AKTIF', 'Snack Box Bu Mey');

INSERT INTO piutang (
  id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian,
  nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan
) VALUES (
  'PTG-DES-20261207-OWL', '2026-12-07', 'TRX-20261207-OWL-01', 'OWL', 'Departemen',
  'NASI BEBEK KALEYO (11), KOPI TUKU (14), SNACK BOX BU MEY (14)',
  1610000, 0, 1610000, 'BELUM_LUNAS', '', '', 'Tagihan Meeting OWL 7 Des 2026 (14 pax @ Rp115.000)'
);

UPDATE pelanggan
SET total_piutang_aktif = COALESCE((
  SELECT SUM(sisa_piutang) FROM piutang
  WHERE piutang.nama_pelanggan = pelanggan.nama AND piutang.status = 'BELUM_LUNAS'
), 0)
WHERE nama = 'OWL';
