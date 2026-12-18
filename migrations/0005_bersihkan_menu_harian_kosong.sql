-- ============================================================================
-- MIGRASI 0005: BERSIHKAN MENU HARIAN / KONSINYASI / MEETING STOK 0
-- Mengarsipkan (aktif = 0) item harian/konsinyasi/meeting bawaan yang stoknya 0
-- agar layar Kasir bersih & Sifa bebas input menu harian sendiri setiap pagi.
-- Menu yang sedang ada stok hari ini, seluruh Jajanan & Es Krim (STOK),
-- serta seluruh histori transaksi lama 100% tetap utuh.
-- ============================================================================

UPDATE produk
SET aktif = 0
WHERE tipe_stok IN ('HARIAN', 'KONSINYASI', 'PESANAN')
  AND stok_saat_ini <= 0
  AND aktif = 1;
