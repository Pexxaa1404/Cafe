-- ============================================================================
-- MIGRATION 0010: Hapus transaksi contoh MAS UWIN Rp4.000 (NASI PUTIH 1)
--
-- Transaksi TRX-20261207163640-357 dibuat saat demo cara pakai aplikasi ke Sifa
-- (diinput 07 Des jam 16:36:40 dengan tanggal mundur 2026-12-04).
-- NASI PUTIH bertipe HARIAN, sehingga penghapusan tidak mengubah stok barang.
-- ============================================================================

DELETE FROM detail_transaksi WHERE id_trx = 'TRX-20261207163640-357';
DELETE FROM transaksi WHERE id_trx = 'TRX-20261207163640-357';
