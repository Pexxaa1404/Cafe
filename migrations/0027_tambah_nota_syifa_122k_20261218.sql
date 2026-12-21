-- Migrasi 0027: Tambahan Nota Syifa 18 Des 2026 (Ayam Kecap 6, Perkedel 3, Marmer Cake 2 = Rp 122.000)
INSERT OR REPLACE INTO mutasi_stok
  (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
VALUES
  ('LPJ-202612W3-25', '2026-12-18', '18:00:00', 'BELANJA_LPJ', 'LPJ-UM',
   'Syifa, Tambahan Lunch & Snack tgl 18 (Ayam Kecap 6, Perkedel 3, Marmer 2)',
   'Reguler', 'SYIFA', 1, 122000, 122000,
   'LPJ UM Minggu 3 Des (14-18 Des 2026) — TF SeaBank Rp 122.000');
