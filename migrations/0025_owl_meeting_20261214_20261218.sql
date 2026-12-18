-- Input 5 order Meeting OWL minggu 14 - 18 Desember 2026 sesuai LPJ UM Cafe DESEMBER(1).xlsx
-- Tarif Full Board OWL: Rp115.000 / pax (semua SUM(subtotal_jual) == total_belanja, 0 selisih)

-- ============================================================
-- 1. OWL SENIN 14 DESEMBER 2026 (15 pax @ Rp115.000 = Rp1.725.000, Modal Rp1.126.500)
-- ============================================================
INSERT INTO transaksi
  (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
VALUES
  ('TRX-20261214-OWL-01', '2026-12-14', '14:00:00', 'OWL', 'Departemen',
   'SEDAYU LUNCH (15), KOPI TUKU (15), SNACK BOX BU MEY (15)',
   1725000, 0, 1725000, 0, 1725000, 'PIUTANG', 0, 0, 0, 1725000, 0, 1126500, 598500, 'AKTIF',
   'Paket 15 pax x Rp115.000 (Full Board 14 Des: Sedayu Rp462.000 + Tuku Rp409.500 + Snack Rp255.000)');

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261214-OWL-01', '2026-12-14', 'OWL', 'MTG-001', 'SEDAYU LUNCH', 'Meeting - OWL', 'SEDAYU', 15, 30800, 462000, 47164, 707457, 'AKTIF', 'Paket 15 pax x Rp115.000'),
  ('TRX-20261214-OWL-01', '2026-12-14', 'OWL', 'MTG-001', 'KOPI TUKU', 'Meeting - OWL', 'KOPI TUKU', 15, 27300, 409500, 41804, 627064, 'AKTIF', 'Paket 15 pax x Rp115.000'),
  ('TRX-20261214-OWL-01', '2026-12-14', 'OWL', 'MTG-001', 'SNACK BOX BU MEY', 'Meeting - OWL', 'BU MEY', 15, 17000, 255000, 26032, 390479, 'AKTIF', 'Paket 15 pax x Rp115.000');

INSERT INTO piutang
  (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
VALUES
  ('PTG-DES-20261214-OWL', '2026-12-14', 'TRX-20261214-OWL-01', 'OWL', 'Departemen',
   'SEDAYU LUNCH (15), KOPI TUKU (15), SNACK BOX BU MEY (15)',
   1725000, 0, 1725000, 'BELUM_LUNAS', '', '', 'Paket 15 pax x Rp115.000 (Full Board 14 Des)');

-- ============================================================
-- 2. OWL SELASA 15 DESEMBER 2026 (11 pax @ Rp115.000 = Rp1.265.000, Modal Rp925.500)
-- ============================================================
INSERT INTO transaksi
  (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
VALUES
  ('TRX-20261215-OWL-01', '2026-12-15', '14:00:00', 'OWL', 'Departemen',
   'BEBEK GORENG H. SLAMET (11), KOPI TUKU (11), SNACK BOX BU MEY (10)',
   1265000, 0, 1265000, 0, 1265000, 'PIUTANG', 0, 0, 0, 1265000, 0, 925500, 339500, 'AKTIF',
   'Paket 11 pax x Rp115.000 (Full Board 15 Des: Bebek Rp462.000 + Tuku Rp313.500 + Snack Rp150.000)');

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261215-OWL-01', '2026-12-15', 'OWL', 'MTG-001', 'BEBEK GORENG H. SLAMET', 'Meeting - OWL', 'BEBEK H. SLAMET', 11, 42000, 462000, 57407, 631475, 'AKTIF', 'Paket 11 pax x Rp115.000'),
  ('TRX-20261215-OWL-01', '2026-12-15', 'OWL', 'MTG-001', 'KOPI TUKU', 'Meeting - OWL', 'KOPI TUKU', 11, 28500, 313500, 38954, 428499, 'AKTIF', 'Paket 11 pax x Rp115.000'),
  ('TRX-20261215-OWL-01', '2026-12-15', 'OWL', 'MTG-001', 'SNACK BOX BU MEY', 'Meeting - OWL', 'BU MEY', 10, 15000, 150000, 20503, 205026, 'AKTIF', 'Paket 11 pax x Rp115.000');

INSERT INTO piutang
  (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
VALUES
  ('PTG-DES-20261215-OWL', '2026-12-15', 'TRX-20261215-OWL-01', 'OWL', 'Departemen',
   'BEBEK GORENG H. SLAMET (11), KOPI TUKU (11), SNACK BOX BU MEY (10)',
   1265000, 0, 1265000, 'BELUM_LUNAS', '', '', 'Paket 11 pax x Rp115.000 (Full Board 15 Des)');

-- ============================================================
-- 3. OWL RABU 16 DESEMBER 2026 (15 pax @ Rp115.000 = Rp1.725.000, Modal Rp1.257.000)
-- ============================================================
INSERT INTO transaksi
  (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
VALUES
  ('TRX-20261216-OWL-01', '2026-12-16', '14:00:00', 'OWL', 'Departemen',
   'AYAM TALIWANG AS''AD (12), KOPI TUKU (12), SNACK BOX BU MEY (15)',
   1725000, 0, 1725000, 0, 1725000, 'PIUTANG', 0, 0, 0, 1725000, 0, 1257000, 468000, 'AKTIF',
   'Paket 15 pax x Rp115.000 (Full Board 16 Des: Ayam Taliwang As''ad Rp711.000 + Tuku Rp321.000 + Snack Rp225.000)');

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261216-OWL-01', '2026-12-16', 'OWL', 'MTG-001', 'AYAM TALIWANG AS''AD', 'Meeting - OWL', 'AYAM TALIWANG AS''AD', 12, 59250, 711000, 81310, 975716, 'AKTIF', 'Paket 15 pax x Rp115.000'),
  ('TRX-20261216-OWL-01', '2026-12-16', 'OWL', 'MTG-001', 'KOPI TUKU', 'Meeting - OWL', 'KOPI TUKU', 12, 26750, 321000, 36709, 440513, 'AKTIF', 'Paket 15 pax x Rp115.000'),
  ('TRX-20261216-OWL-01', '2026-12-16', 'OWL', 'MTG-001', 'SNACK BOX BU MEY', 'Meeting - OWL', 'BU MEY', 15, 15000, 225000, 20585, 308771, 'AKTIF', 'Paket 15 pax x Rp115.000');

INSERT INTO piutang
  (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
VALUES
  ('PTG-DES-20261216-OWL', '2026-12-16', 'TRX-20261216-OWL-01', 'OWL', 'Departemen',
   'AYAM TALIWANG AS''AD (12), KOPI TUKU (12), SNACK BOX BU MEY (15)',
   1725000, 0, 1725000, 'BELUM_LUNAS', '', '', 'Paket 15 pax x Rp115.000 (Full Board 16 Des)');

-- ============================================================
-- 4. OWL KAMIS 17 DESEMBER 2026 (16 pax @ Rp115.000 = Rp1.840.000, Modal Rp1.325.000)
-- ============================================================
INSERT INTO transaksi
  (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
VALUES
  ('TRX-20261217-OWL-01', '2026-12-17', '14:00:00', 'OWL', 'Departemen',
   'RME / ENGGAL SAE CV (15), BEBEK GORENG H. SLAMET (2), KOPI TUKU (12), SNACK BOX BU MEY (16)',
   1840000, 0, 1840000, 0, 1840000, 'PIUTANG', 0, 0, 0, 1840000, 0, 1325000, 515000, 'AKTIF',
   'Paket 16 pax x Rp115.000 (Full Board 17 Des: RME Rp682.500 + Bebek Rp84.000 + Tuku Rp318.500 + Snack Rp240.000)');

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261217-OWL-01', '2026-12-17', 'OWL', 'MTG-001', 'RME / ENGGAL SAE CV', 'Meeting - OWL', 'ENGGAL SAE CV', 15, 45500, 682500, 63185, 947774, 'AKTIF', 'Paket 16 pax x Rp115.000'),
  ('TRX-20261217-OWL-01', '2026-12-17', 'OWL', 'MTG-001', 'BEBEK GORENG H. SLAMET', 'Meeting - OWL', 'BEBEK H. SLAMET', 2, 42000, 84000, 58325, 116649, 'AKTIF', 'Paket 16 pax x Rp115.000'),
  ('TRX-20261217-OWL-01', '2026-12-17', 'OWL', 'MTG-001', 'KOPI TUKU', 'Meeting - OWL', 'KOPI TUKU', 12, 26542, 318500, 36858, 442294, 'AKTIF', 'Paket 16 pax x Rp115.000'),
  ('TRX-20261217-OWL-01', '2026-12-17', 'OWL', 'MTG-001', 'SNACK BOX BU MEY', 'Meeting - OWL', 'BU MEY', 16, 15000, 240000, 20830, 333283, 'AKTIF', 'Paket 16 pax x Rp115.000');

INSERT INTO piutang
  (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
VALUES
  ('PTG-DES-20261217-OWL', '2026-12-17', 'TRX-20261217-OWL-01', 'OWL', 'Departemen',
   'RME / ENGGAL SAE CV (15), BEBEK GORENG H. SLAMET (2), KOPI TUKU (12), SNACK BOX BU MEY (16)',
   1840000, 0, 1840000, 'BELUM_LUNAS', '', '', 'Paket 16 pax x Rp115.000 (Full Board 17 Des)');

-- ============================================================
-- 5. OWL JUMAT 18 DESEMBER 2026 (16 pax @ Rp115.000 = Rp1.840.000, Modal Rp1.229.200)
-- ============================================================
INSERT INTO transaksi
  (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
VALUES
  ('TRX-20261218-OWL-01', '2026-12-18', '14:00:00', 'OWL', 'Departemen',
   'PAGI SORE CIPETE (13), KOPI TUKU (13), SNACK BOX BU MEY (16)',
   1840000, 0, 1840000, 0, 1840000, 'PIUTANG', 0, 0, 0, 1840000, 0, 1229200, 610800, 'AKTIF',
   'Paket 16 pax x Rp115.000 (Full Board 18 Des: Pagi Sore Rp629.200 + Tuku Rp360.000 + Snack Rp240.000)');

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261218-OWL-01', '2026-12-18', 'OWL', 'MTG-001', 'PAGI SORE CIPETE', 'Meeting - OWL', 'PAGI SORE', 13, 48400, 629200, 72449, 941840, 'AKTIF', 'Paket 16 pax x Rp115.000'),
  ('TRX-20261218-OWL-01', '2026-12-18', 'OWL', 'MTG-001', 'KOPI TUKU', 'Meeting - OWL', 'KOPI TUKU', 13, 27692, 360000, 41454, 538900, 'AKTIF', 'Paket 16 pax x Rp115.000'),
  ('TRX-20261218-OWL-01', '2026-12-18', 'OWL', 'MTG-001', 'SNACK BOX BU MEY', 'Meeting - OWL', 'BU MEY', 16, 15000, 240000, 22454, 359260, 'AKTIF', 'Paket 16 pax x Rp115.000');

INSERT INTO piutang
  (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
VALUES
  ('PTG-DES-20261218-OWL', '2026-12-18', 'TRX-20261218-OWL-01', 'OWL', 'Departemen',
   'PAGI SORE CIPETE (13), KOPI TUKU (13), SNACK BOX BU MEY (16)',
   1840000, 0, 1840000, 'BELUM_LUNAS', '', '', 'Paket 16 pax x Rp115.000 (Full Board 18 Des)');

-- Update total_piutang_aktif pelanggan OWL
UPDATE pelanggan
SET total_piutang_aktif = (
  SELECT COALESCE(SUM(sisa_piutang), 0)
  FROM piutang
  WHERE nama_pelanggan = 'OWL' AND status = 'BELUM_LUNAS'
)
WHERE nama = 'OWL';
