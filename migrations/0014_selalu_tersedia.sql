-- ============================================================================
-- MIGRATION 0014: Tambah kolom selalu_tersedia (1 = Selalu Ada, 0 = Pakai Stok)
--
-- Menu dengan selalu_tersedia = 1:
-- - Selalu muncul di Kasir walau stok 0 (badge Order) & tetap bisa dijual
-- - Tidak ikut dikosongkan/diarsipkan saat auto-reset ganti hari / tutup sore
-- - Jika punya stok fisik (> 0), stok tetap otomatis berkurang saat terjual
-- ============================================================================

ALTER TABLE produk ADD COLUMN selalu_tersedia INTEGER NOT NULL DEFAULT 0;

-- Aktifkan selalu_tersedia = 1 untuk: Nasi Putih, Jus-jusan, Mie instan, Bumbu Mie Nyemek, & Meeting/Order
UPDATE produk
SET selalu_tersedia = 1,
    aktif = 1
WHERE kode = 'LNC-001'
   OR nama_produk = 'NASI PUTIH'
   OR nama_produk LIKE 'JUS %'
   OR nama_produk LIKE 'ES JERUK%'
   OR nama_produk LIKE '%INDOMIE%'
   OR nama_produk LIKE '%MIE SEDAP%'
   OR nama_produk LIKE '%BUMBU MIE%'
   OR tipe_stok = 'PESANAN'
   OR kategori LIKE 'Meeting%';
