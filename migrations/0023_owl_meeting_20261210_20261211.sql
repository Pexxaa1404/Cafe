-- Input 2 order OWL dari WA & struk Sifa (10 Des 2026 Full Board 9 pax & 11 Des 2026 Kaleyo 3 pax)

-- ============================================================
-- 1. OWL KAMIS 10 DESEMBER 2026 (9 pax Full Board @ Rp115.000 = Rp1.035.000, Modal Rp786.260)
-- ============================================================
INSERT INTO transaksi
  (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
VALUES
  ('TRX-20261210-OWL-01', '2026-12-10', '14:00:00', 'OWL', 'Departemen',
   'WARUNG BU KRIS - PAKET RME (9), ONGKIR LUNCH BU KRIS (1), TUKU - KST HOT (1), TUKU - ICED CHOCOLATE (2), TUKU - PAKET #TUKUTIAPHARI 1 (1), TUKU - ES KST (1), SNACK BOX BU MEY (9)',
   1035000, 0, 1035000, 0, 1035000, 'PIUTANG', 0, 0, 0, 1035000, 0, 786260, 248740, 'AKTIF',
   'Paket 9 pax x Rp115.000 (Full Board: Bu Kris Rp409.500 + Ongkir Rp15.000 + Kopi Tuku Rp226.760 + Snack Bu Mey Rp135.000)');

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261210-OWL-01', '2026-12-10', 'OWL', 'MTG-001', 'WARUNG BU KRIS - PAKET RME', 'Meeting - OWL', 'WARUNG BU KRIS', 9, 45500, 409500, 59891, 539022, 'AKTIF', 'Paket 9 pax x Rp115.000'),
  ('TRX-20261210-OWL-01', '2026-12-10', 'OWL', 'MTG-001', 'ONGKIR LUNCH BU KRIS', 'Meeting - OWL', 'ONGKIR', 1, 15000, 15000, 19745, 19745, 'AKTIF', 'Paket 9 pax x Rp115.000'),
  ('TRX-20261210-OWL-01', '2026-12-10', 'OWL', 'MTG-001', 'TUKU - KOPI SUSU TETANGGA (HOT)', 'Meeting - OWL', 'KOPI TUKU', 1, 22496, 22496, 29611, 29611, 'AKTIF', 'Paket 9 pax x Rp115.000'),
  ('TRX-20261210-OWL-01', '2026-12-10', 'OWL', 'MTG-001', 'TUKU - ICED CHOCOLATE', 'Meeting - OWL', 'KOPI TUKU', 2, 31495, 62989, 41456, 82912, 'AKTIF', 'Paket 9 pax x Rp115.000'),
  ('TRX-20261210-OWL-01', '2026-12-10', 'OWL', 'MTG-001', 'TUKU - PAKET #TUKUTIAPHARI 1', 'Meeting - OWL', 'KOPI TUKU', 1, 116979, 116979, 153979, 153979, 'AKTIF', 'Paket 9 pax x Rp115.000'),
  ('TRX-20261210-OWL-01', '2026-12-10', 'OWL', 'MTG-001', 'TUKU - ES KOPI SUSU TETANGGA', 'Meeting - OWL', 'KOPI TUKU', 1, 24296, 24296, 31981, 31981, 'AKTIF', 'Paket 9 pax x Rp115.000'),
  ('TRX-20261210-OWL-01', '2026-12-10', 'OWL', 'MTG-001', 'SNACK BOX BU MEY', 'Meeting - OWL', 'BU MEY', 9, 15000, 135000, 19750, 177750, 'AKTIF', 'Paket 9 pax x Rp115.000');

INSERT INTO piutang
  (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
VALUES
  ('PTG-DES-20261210-OWL', '2026-12-10', 'TRX-20261210-OWL-01', 'OWL', 'Departemen',
   'WARUNG BU KRIS - PAKET RME (9), ONGKIR LUNCH BU KRIS (1), TUKU - KST HOT (1), TUKU - ICED CHOCOLATE (2), TUKU - PAKET #TUKUTIAPHARI 1 (1), TUKU - ES KST (1), SNACK BOX BU MEY (9)',
   1035000, 0, 1035000, 'BELUM_LUNAS', '', '', 'Paket 9 pax x Rp115.000 (Full Board 10 Des)');

-- ============================================================
-- 2. OWL JUMAT 11 DESEMBER 2026 (3 pax Kaleyo @ Rp70.000 = Rp210.000, Modal Rp165.800)
-- ============================================================
INSERT INTO transaksi
  (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
VALUES
  ('TRX-20261211-OWL-01', '2026-12-11', '16:58:00', 'OWL', 'Departemen',
   'KALEYO - NASI + BEBEK MUDA 1/2 EKOR (2), KALEYO - AYAM KAMPUNG 1/2 EKOR (1)',
   210000, 0, 210000, 0, 210000, 'PIUTANG', 0, 0, 0, 210000, 0, 165800, 44200, 'AKTIF',
   'Paket 3 pax x Rp70.000 (Modal ShopeeFood Kaleyo + Ongkir Rp165.800, +15k/pax)');

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261211-OWL-01', '2026-12-11', 'OWL', 'MTG-001', 'KALEYO - NASI + BEBEK MUDA 1/2 EKOR', 'Meeting - OWL', 'KALEYO', 2, 55750, 111500, 70611, 141222, 'AKTIF', 'Paket 3 pax x Rp70.000'),
  ('TRX-20261211-OWL-01', '2026-12-11', 'OWL', 'MTG-001', 'KALEYO - AYAM KAMPUNG 1/2 EKOR', 'Meeting - OWL', 'KALEYO', 1, 54300, 54300, 68778, 68778, 'AKTIF', 'Paket 3 pax x Rp70.000');

INSERT INTO piutang
  (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
VALUES
  ('PTG-DES-20261211-OWL', '2026-12-11', 'TRX-20261211-OWL-01', 'OWL', 'Departemen',
   'KALEYO - NASI + BEBEK MUDA 1/2 EKOR (2), KALEYO - AYAM KAMPUNG 1/2 EKOR (1)',
   210000, 0, 210000, 'BELUM_LUNAS', '', '', 'Paket 3 pax x Rp70.000 (Lunch Kaleyo 11 Des)');

-- Update total_piutang_aktif pelanggan OWL
UPDATE pelanggan
SET total_piutang_aktif = (
  SELECT COALESCE(SUM(sisa_piutang), 0)
  FROM piutang
  WHERE nama_pelanggan = 'OWL' AND status = 'BELUM_LUNAS'
)
WHERE nama = 'OWL';
