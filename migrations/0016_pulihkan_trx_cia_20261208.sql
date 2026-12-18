-- ============================================================================
-- MIGRATION 0016: Pulihkan transaksi MBA CIA (TRX-20261208165826-282, Rp35.000)
--                 yang sebelumnya sempat dibatalkan.
-- ============================================================================

-- Potong kembali stok 1 pcs untuk item transaksi ini (hanya jika status masih BATAL)
UPDATE produk
SET stok_saat_ini = MAX(0, stok_saat_ini - 1)
WHERE kode IN ('LNC-001', 'LNC-144', 'SNK-005')
  AND EXISTS (SELECT 1 FROM transaksi WHERE id_trx = 'TRX-20261208165826-282' AND status_trx = 'BATAL');

-- Aktifkan kembali detail transaksi & transaksi utama
UPDATE detail_transaksi
SET status_item = 'AKTIF'
WHERE id_trx = 'TRX-20261208165826-282';

UPDATE transaksi
SET status_trx = 'AKTIF',
    catatan = 'Dipulihkan kembali'
WHERE id_trx = 'TRX-20261208165826-282';
