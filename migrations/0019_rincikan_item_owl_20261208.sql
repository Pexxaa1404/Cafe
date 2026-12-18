-- ============================================================================
-- MIGRATION 0019: Rincikan satu per satu item pesanan Meeting OWL 08 Des 2026
--                 (Snack Box Bumey, HokBen Paket D, & 6 varian Kopi Tuku)
--                 agar laporan per item & nota tagihan jelas dan terinci.
-- ============================================================================

INSERT OR IGNORE INTO produk (
  kode, kategori, tipe_stok, vendor, nama_produk,
  harga_beli, harga_jual, isi_paket, harga_paket,
  stok_awal_bulan, stok_saat_ini, periode_aktif, aktif, selalu_tersedia
) VALUES
  ('MTG-013', 'Meeting - OWL', 'PESANAN', 'HOKBEN', 'HOKBEN - PAKET D', 58500, 58500, NULL, NULL, 0, 0, '2026-12', 1, 1),
  ('MTG-014', 'Meeting - OWL', 'PESANAN', 'TOKO KOPI TUKU', 'TUKU - KOPI SUSU TETANGGA (HOT)', 25000, 25000, NULL, NULL, 0, 0, '2026-12', 1, 1),
  ('MTG-015', 'Meeting - OWL', 'PESANAN', 'TOKO KOPI TUKU', 'TUKU - ES KOPI SUSU TETANGGA (NO ICE)', 27000, 27000, NULL, NULL, 0, 0, '2026-12', 1, 1),
  ('MTG-016', 'Meeting - OWL', 'PESANAN', 'TOKO KOPI TUKU', 'TUKU - ES KOPI SUSU TETANGGA (NORMAL ICE)', 27000, 27000, NULL, NULL, 0, 0, '2026-12', 1, 1),
  ('MTG-017', 'Meeting - OWL', 'PESANAN', 'TOKO KOPI TUKU', 'TUKU - PAKET #TUKUTIAPHARI 1', 130000, 130000, NULL, NULL, 0, 0, '2026-12', 1, 1),
  ('MTG-018', 'Meeting - OWL', 'PESANAN', 'TOKO KOPI TUKU', 'TUKU - ICED EARL GREY MILK TEA', 35000, 35000, NULL, NULL, 0, 0, '2026-12', 1, 1),
  ('MTG-019', 'Meeting - OWL', 'PESANAN', 'TOKO KOPI TUKU', 'TUKU - ICED CHOCOLATE', 35000, 35000, NULL, NULL, 0, 0, '2026-12', 1, 1);

-- Perbarui rincian transaksi TRX-20261208-OWL-01 agar terpecah per item
UPDATE transaksi
SET rincian_ringkas = 'SNACK BOX BUMEY (17), HOKBEN PAKET D (13), TUKU KST HOT (3), ES KST NO ICE (1), ES KST NORMAL ICE (2), PAKET #TUKUTIAPHARI 1 (1), ICED EARL GREY MILK TEA (2), ICED CHOCOLATE (1)',
    subtotal_belanja = 1406500,
    diskon_potongan = 43500,
    total_belanja = 1363000,
    total_tagihan = 1363000,
    masuk_piutang_baru = 1363000,
    total_hpp = 1363000,
    margin = 0,
    catatan = 'Meeting OWL 8 Des (rincian per item; potongan promo ShopeeFood HokBen Rp14.500 + Tuku Rp29.000 = Rp43.500)'
WHERE id_trx = 'TRX-20261208-OWL-01';

DELETE FROM detail_transaksi WHERE id_trx = 'TRX-20261208-OWL-01';

INSERT INTO detail_transaksi (
  id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor,
  qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item
) VALUES
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-004', 'SNACK MEETING / SNACK BOX', 'Meeting - OWL', 'BUMEY', 17, 15000, 255000, 15000, 255000, 'AKTIF', 'Nota Bumey 8 Des'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-013', 'HOKBEN - PAKET D', 'Meeting - OWL', 'HOKBEN', 13, 58500, 760500, 58500, 760500, 'AKTIF', 'HokBen Kitchen Fatmawati'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-014', 'TUKU - KOPI SUSU TETANGGA (HOT)', 'Meeting - OWL', 'TOKO KOPI TUKU', 3, 25000, 75000, 25000, 75000, 'AKTIF', 'Split Sugar'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-015', 'TUKU - ES KOPI SUSU TETANGGA (NO ICE)', 'Meeting - OWL', 'TOKO KOPI TUKU', 1, 27000, 27000, 27000, 27000, 'AKTIF', 'Normal, No Ice'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-016', 'TUKU - ES KOPI SUSU TETANGGA (NORMAL ICE)', 'Meeting - OWL', 'TOKO KOPI TUKU', 2, 27000, 54000, 27000, 54000, 'AKTIF', 'Normal, Normal Ice'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-017', 'TUKU - PAKET #TUKUTIAPHARI 1', 'Meeting - OWL', 'TOKO KOPI TUKU', 1, 130000, 130000, 130000, 130000, 'AKTIF', 'Paket Tuku'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-018', 'TUKU - ICED EARL GREY MILK TEA', 'Meeting - OWL', 'TOKO KOPI TUKU', 2, 35000, 70000, 35000, 70000, 'AKTIF', 'Split Iced, Normal'),
  ('TRX-20261208-OWL-01', '2026-12-08', 'OWL', 'MTG-019', 'TUKU - ICED CHOCOLATE', 'Meeting - OWL', 'TOKO KOPI TUKU', 1, 35000, 35000, 35000, 35000, 'AKTIF', 'Split Iced');

UPDATE piutang
SET rincian = 'SNACK BOX BUMEY (17), HOKBEN PAKET D (13), TUKU KST HOT (3), ES KST NO ICE (1), ES KST NORMAL ICE (2), PAKET #TUKUTIAPHARI 1 (1), ICED EARL GREY MILK TEA (2), ICED CHOCOLATE (1)'
WHERE id_piutang = 'PTG-DES-20261208-OWL';
