-- ============================================================================
-- MIGRATION 0012: Aktifkan kembali menu Meeting / Order (tipe_stok = 'PESANAN')
--
-- Menu pesanan / box meeting (Meeting - OWL, Meeting - Training) bersifat order
-- tanpa stok fisik, sehingga tetap aktif di katalog (aktif = 1, stok = 0) dan
-- bisa langsung dicari & dipesan kapan saja saat ada meeting.
-- ============================================================================

UPDATE produk
SET aktif = 1, stok_saat_ini = 0
WHERE tipe_stok = 'PESANAN' OR kategori LIKE 'Meeting%';
