-- ============================================================================
-- MIGRATION 0013: Tambah pilihan menu Meeting / Order (termasuk beli dari luar)
-- Semua bertipe PESANAN (tanpa stok fisik, tetap aktif setiap hari).
-- ============================================================================

INSERT OR IGNORE INTO produk (
  kode, kategori, tipe_stok, vendor, nama_produk,
  harga_beli, harga_jual, isi_paket, harga_paket,
  stok_awal_bulan, stok_saat_ini, periode_aktif, aktif
) VALUES
  ('MTG-004', 'Meeting - OWL', 'PESANAN', 'VENDOR LUAR', 'SNACK MEETING / SNACK BOX', 15000, 20000, NULL, NULL, 0, 0, '2026-12', 1),
  ('MTG-005', 'Meeting - OWL', 'PESANAN', 'VENDOR LUAR', 'NASI BOX MEETING', 30000, 35000, NULL, NULL, 0, 0, '2026-12', 1),
  ('MTG-006', 'Meeting - OWL', 'PESANAN', 'VENDOR LUAR', 'KOPI / TEH / MINUMAN MEETING', 15000, 20000, NULL, NULL, 0, 0, '2026-12', 1),
  ('MTG-007', 'Meeting - OWL', 'PESANAN', 'VENDOR LUAR', 'BUAH / DESSERT / PUDING MEETING', 15000, 20000, NULL, NULL, 0, 0, '2026-12', 1),
  ('MTG-008', 'Meeting - OWL', 'PESANAN', 'VENDOR LUAR', 'GORENGAN / KUE BASAH MEETING', 20000, 25000, NULL, NULL, 0, 0, '2026-12', 1),
  ('MTG-009', 'Meeting - OWL', 'PESANAN', 'VENDOR LUAR', 'PESANAN LUAR / CUSTOM MEETING', 0, 10000, NULL, NULL, 0, 0, '2026-12', 1);
