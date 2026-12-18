-- ============================================================================
-- MIGRASI 0006: AUTO-RESET MENU HARIAN TIAP GANTI HARI
-- Mengosongkan & mengarsipkan seluruh menu harian (Snack, Makan Siang,
-- Konsinyasi, Meeting) agar setiap hari Sifa mulai dari kosong dan isi sendiri.
-- Seluruh barang non-harian (Jajanan, Es Krim, Bahan Operasional) TETAP UTUH.
-- ============================================================================

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

UPDATE produk
SET stok_saat_ini = 0, aktif = 0
WHERE tipe_stok IN ('HARIAN', 'KONSINYASI', 'PESANAN');

INSERT OR REPLACE INTO app_meta (key, value)
VALUES ('last_daily_reset_date', '2026-12-08');
