-- Migrasi 0026: Input 4 Tahap Uang Muka (UM) Nov-Des 2026 & Rincian Belanja LPJ Minggu 3 (14-18 Des 2026)
-- Sumber: LPJ UM Cafe DESEMBER(1)(4).xlsx

INSERT OR REPLACE INTO uang_muka (id_um, judul_um, tgl_pengajuan, tgl_mulai_pakai, tgl_selesai_pakai, nominal_um, status_um, catatan) VALUES
  ('UM-202611-W4', 'Minggu 4 Nov (23–27 Nov 2026) — UM Tahap 1', '2026-11-24', '2026-11-23', '2026-11-27', 10900000, 'AKTIF', 'Sumber: LPJ UM Cafe DESEMBER(1)(4).xlsx (Sheet LPJ 23 - 27 Nov)'),
  ('UM-202612-W1', 'Minggu 1 Des (02–06 Des 2026) — UM Tahap 1', '2026-12-02', '2026-12-02', '2026-12-06', 3400000, 'AKTIF', 'Sumber: LPJ UM Cafe DESEMBER(1)(4).xlsx (UM Tahap 1 Desember)'),
  ('UM-202612-W2', 'Minggu 2 Des (07–11 Des 2026) — UM Tahap 2 (+Sisa UM 1)', '2026-12-08', '2026-12-07', '2026-12-11', 5851425, 'AKTIF', 'UM Tahap 2 Rp5.850.000 + Sisa UM Tahap 1 Rp1.425'),
  ('UM-202612-W3', 'Minggu 3 Des (14–18 Des 2026) — UM Tahap 3', '2026-12-15', '2026-12-14', '2026-12-18', 5850000, 'AKTIF', 'Sumber: LPJ UM Cafe DESEMBER(1)(4).xlsx (UM Tahap 3: 14-18 Des 2026)');

-- Rincian Belanja LPJ Minggu 3 Des (14-18 Des 2026) — 24 item, Total Rp 6.847.700
INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan) VALUES
  ('LPJ-202612W3-01', '2026-12-14', '12:00:00', 'MASUK', 'LPJ-UM', 'Sedayu, lunch 15 box, tgl 14', 'Meeting OWL', 'SEDAYU', 15, 30800, 462000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-02', '2026-12-14', '12:00:00', 'MASUK', 'LPJ-UM', 'Tuku, kopi 15 gelas, tgl 14', 'Meeting OWL', 'KOPI TUKU', 15, 27300, 409500, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-03', '2026-12-14', '12:00:00', 'MASUK', 'LPJ-UM', 'Snack, 15 box, tgl 14', 'Meeting OWL', 'BU MEY', 15, 17000, 255000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-04', '2026-12-14', '12:00:00', 'MASUK', 'LPJ-UM', 'Mangga, 4,3 kg', 'Persediaan', 'PASAR / TOKO', 1, 100000, 100000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-05', '2026-12-15', '12:00:00', 'MASUK', 'LPJ-UM', 'Bebek Kaleyo, 11 box, tgl 15', 'Meeting OWL', 'BEBEK KALEYO', 11, 42000, 462000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-06', '2026-12-15', '12:00:00', 'MASUK', 'LPJ-UM', 'Tuku, kopi 11 gelas, tgl 15', 'Meeting OWL', 'KOPI TUKU', 11, 28500, 313500, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-07', '2026-12-15', '12:00:00', 'MASUK', 'LPJ-UM', 'Snack, 10 box, tgl 15', 'Meeting OWL', 'BU MEY', 10, 15000, 150000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-08', '2026-12-15', '12:00:00', 'MASUK', 'LPJ-UM', 'Syifa, Snack, Lunch, tgl 14', 'Reguler', 'SYIFA', 1, 185000, 185000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-09', '2026-12-15', '12:00:00', 'MASUK', 'LPJ-UM', 'Syifa, Snack, Lunch, tgl 15', 'Reguler', 'SYIFA', 1, 81500, 81500, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-10', '2026-12-16', '12:00:00', 'MASUK', 'LPJ-UM', 'Ayam Taliwang As''ad, 12 box, tgl 16', 'Meeting OWL', 'AYAM TALIWANG AS''AD', 12, 59250, 711000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-11', '2026-12-16', '12:00:00', 'MASUK', 'LPJ-UM', 'Tuku, kopi 12 gelas, tgl 16', 'Meeting OWL', 'KOPI TUKU', 12, 26750, 321000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-12', '2026-12-16', '12:00:00', 'MASUK', 'LPJ-UM', 'Snack, 15 box, tgl 16 (Bu Mey)', 'Meeting OWL', 'BU MEY', 15, 15000, 225000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-13', '2026-12-16', '12:00:00', 'MASUK', 'LPJ-UM', 'Syifa, Snack, Lunch, tgl 16', 'Reguler', 'SYIFA', 1, 320000, 320000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-14', '2026-12-17', '12:00:00', 'MASUK', 'LPJ-UM', 'RME / Enggal Sae CV, 15 box, tgl 17', 'Meeting OWL', 'RME / ENGGAL SAE CV', 15, 45500, 682500, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-15', '2026-12-17', '12:00:00', 'MASUK', 'LPJ-UM', 'Toko Duta Indah, Cleo 220ml 20 pcs', 'Persediaan', 'TOKO DUTA INDAH', 20, 2400, 48000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-16', '2026-12-17', '12:00:00', 'MASUK', 'LPJ-UM', 'Tuku, kopi 12 gelas, tgl 17', 'Meeting OWL', 'KOPI TUKU', 12, 26542, 318500, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-17', '2026-12-17', '12:00:00', 'MASUK', 'LPJ-UM', 'Bebek Goreng H. Slamet, 2 box, tgl 17', 'Meeting OWL', 'BEBEK H. SLAMET', 2, 42000, 84000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-18', '2026-12-17', '12:00:00', 'MASUK', 'LPJ-UM', 'Snack, 16 box, tgl 17 (Bu Mey)', 'Meeting OWL', 'BU MEY', 16, 15000, 240000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-19', '2026-12-17', '12:00:00', 'MASUK', 'LPJ-UM', 'Syifa, Snack, Lunch, tgl 17', 'Reguler', 'SYIFA', 1, 327000, 327000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-20', '2026-12-18', '12:00:00', 'MASUK', 'LPJ-UM', 'Pagi Sore Cipete, 13 box, tgl 18', 'Meeting OWL', 'PAGI SORE CIPETE', 13, 48400, 629200, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-21', '2026-12-18', '12:00:00', 'MASUK', 'LPJ-UM', 'Tuku, kopi 13 gelas, tgl 18', 'Meeting OWL', 'KOPI TUKU', 13, 27692, 360000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-22', '2026-12-18', '12:00:00', 'MASUK', 'LPJ-UM', 'Snack, 16 box, tgl 18 (Bu Mey)', 'Meeting OWL', 'BU MEY', 16, 15000, 240000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-23', '2026-12-18', '12:00:00', 'MASUK', 'LPJ-UM', 'Syifa, Snack, Lunch, tgl 18', 'Reguler', 'SYIFA', 1, 118000, 118000, 'LPJ UM Minggu 3 Des (14-18 Des 2026)'),
  ('LPJ-202612W3-24', '2026-12-18', '12:00:00', 'MASUK', 'LPJ-UM', 'Biaya Admin Transfer BI Fast (15-17 Des)', 'Biaya Admin', 'BANK', 1, 12500, 12500, 'LPJ UM Minggu 3 Des (14-18 Des 2026)');
