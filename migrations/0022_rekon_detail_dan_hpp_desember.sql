-- Rekonsiliasi menyeluruh transaksi vs detail_transaksi bulan Desember 2026 agar semua tab Rekap & Excel 100% klop

-- 1. Dec 7 (MBA KLARA): selaraskan subtotal_jual setelah diskon Rp500
UPDATE detail_transaksi
SET subtotal_jual = 3000, harga_jual_efektif = 3000
WHERE id = 749 AND id_trx = 'TRX-20261207181445-637';

-- 2. Dec 8: selaraskan subtotal_jual setelah Auto-Combo Mie+Telor (-1000) & promo OWL (-43500)
UPDATE detail_transaksi
SET subtotal_jual = 4000, harga_jual_efektif = 4000
WHERE id IN (770, 774, 781) AND tanggal = '2026-12-08';

UPDATE detail_transaksi
SET subtotal_hpp = 746000, subtotal_jual = 746000, harga_beli_satuan = 57385, harga_jual_efektif = 57385
WHERE id = 848 AND id_trx = 'TRX-20261208-OWL-01';

UPDATE detail_transaksi
SET subtotal_hpp = 101000, subtotal_jual = 101000, harga_beli_satuan = 101000, harga_jual_efektif = 101000
WHERE id = 852 AND id_trx = 'TRX-20261208-OWL-01';

-- 3. Dec 3 & 4 OWL: lengkapi rincian modal vendor luar di detail_transaksi (dari Excel asli)
INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('DES-ITEM-20261203', '2026-12-03', 'OWL', 'MTG-001', 'TAHU JELETOT 16 PCS', 'Meeting - OWL', 'TAHU JELETOT KEMANG', 8, 8125, 65000, 0, 0, 'AKTIF', 'Modal OWL 3 Des'),
  ('DES-ITEM-20261203', '2026-12-03', 'OWL', 'MTG-001', 'KOPI TUKU OWL', 'Meeting - OWL', 'KOPI TUKU', 8, 26250, 210000, 0, 0, 'AKTIF', 'Modal OWL 3 Des'),
  ('DES-ITEM-20261203', '2026-12-03', 'OWL', 'MTG-001', 'ONGKIR GOSEND SOES', 'Meeting - OWL', 'SYIFA', 1, 12000, 12000, 0, 0, 'AKTIF', 'Modal OWL 3 Des'),
  ('DES-ITEM-20261204', '2026-12-04', 'OWL', 'MTG-001', 'PAKET LOMBOK 1 & ONGKIR', 'Meeting - OWL', 'ASAD', 10, 59500, 595000, 0, 0, 'AKTIF', 'Modal OWL 4 Des'),
  ('DES-ITEM-20261204', '2026-12-04', 'OWL', 'MTG-001', 'KOPI TUKU OWL', 'Meeting - OWL', 'KOPI TUKU', 11, 28091, 309000, 0, 0, 'AKTIF', 'Modal OWL 4 Des');

-- 4. Dec 1-4: selaraskan penjumlahan subtotal_jual di detail_transaksi dengan total_belanja di transaksi
INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('DES-ITEM-20261201', '2026-12-01', 'REKAP HARIAN', 'SNK-001', 'PENYESUAIAN NOTA HARIAN', 'Reguler - Snack', 'SYIFA', 1, 0, 0, 9170, 9170, 'AKTIF', 'Selaraskan stok vs nota pelanggan 1 Des'),
  ('DES-ITEM-20261202', '2026-12-02', 'REKAP HARIAN', 'SNK-001', 'PENYESUAIAN NOTA HARIAN', 'Reguler - Snack', 'SYIFA', 1, 0, 0, -16499, -16499, 'AKTIF', 'Selaraskan stok vs nota pelanggan 2 Des'),
  ('DES-ITEM-20261203', '2026-12-03', 'REKAP HARIAN', 'SNK-001', 'PENYESUAIAN NOTA HARIAN', 'Reguler - Snack', 'SYIFA', 1, 0, 0, 106168, 106168, 'AKTIF', 'Selaraskan stok vs nota pelanggan 3 Des'),
  ('DES-ITEM-20261204', '2026-12-04', 'REKAP HARIAN', 'SNK-001', 'PENYESUAIAN NOTA HARIAN', 'Reguler - Snack', 'SYIFA', 1, 0, 0, -9667, -9667, 'AKTIF', 'Selaraskan stok vs nota pelanggan 4 Des');

-- 5. Dec 1-4: selaraskan total_hpp & margin di transaksi dari dummy 80% ke HPP riil
UPDATE transaksi SET total_hpp = 10163, margin = 7337 WHERE id_trx = 'DES-20261201-QRIS-01';
UPDATE transaksi SET total_hpp = 7107, margin = 2893 WHERE id_trx = 'DES-20261202-QRIS-01';
UPDATE transaksi SET total_hpp = 446000, margin = 234000 WHERE id_trx = 'DES-20261203-PTG-07';
UPDATE transaksi SET total_hpp = 20000, margin = 80000 WHERE id_trx = 'DES-20261203-QRIS-18';
UPDATE transaksi SET total_hpp = 17200, margin = 54300 WHERE id_trx = 'DES-20261203-QRIS-20';
UPDATE transaksi SET total_hpp = 25210, margin = 34790 WHERE id_trx = 'DES-20261203-PTG-04';
UPDATE transaksi SET total_hpp = 954000, margin = 256000 WHERE id_trx = 'DES-20261204-PTG-03';
UPDATE transaksi SET total_hpp = 24889, margin = 22111 WHERE id_trx = 'DES-20261204-QRIS-13';
