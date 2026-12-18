-- Bersihkan item-item meeting sekali-pakai dari katalog produk agar Kasir & Daftar Menu tidak tercampur menu Meeting
-- (Histori detail_transaksi & laporan lama tetap 100% aman dan tidak berubah)

UPDATE produk
SET aktif = 0,
    stok_saat_ini = 0
WHERE kategori LIKE 'Meeting%'
  AND kode NOT IN ('MTG-001', 'MTG-002');

-- Pastikan MTG-001 = Meeting - OWL dan MTG-002 = Meeting - Training sebagai kode referensi internal
UPDATE produk
SET kategori = 'Meeting - OWL',
    nama_produk = 'ORDER MEETING OWL',
    stok_saat_ini = 0,
    tipe_stok = 'PESANAN',
    aktif = 1
WHERE kode = 'MTG-001';

UPDATE produk
SET kategori = 'Meeting - Training',
    nama_produk = 'ORDER MEETING TRAINING',
    stok_saat_ini = 0,
    tipe_stok = 'PESANAN',
    aktif = 1
WHERE kode = 'MTG-002';
