-- ============================================================================
-- MIGRASI 0004: SINKRONISASI STOK SO FISIK 3-4 DESEMBER 2026 & PENJUALAN 1-4 DES
-- Sumber: SO NOVEMBER.xlsx (Persediaan Akhir Nov -> SO Tgl 3/12 & 4/12)
-- Bersifat idempoten (aman dijalankan ulang tanpa menggandakan mutasi).
-- ============================================================================

-- 1. Tautkan kode_produk detail_transaksi 1-4 Des 2026 dari 'ITM-DES' ke kode produk asli
--    agar Kartu Stok Bulanan otomatis menghitung qty terjual 1-4 Desember per item.
UPDATE detail_transaksi
SET kode_produk = (
  SELECT kode FROM produk
  WHERE UPPER(TRIM(produk.nama_produk)) = UPPER(TRIM(detail_transaksi.nama_produk))
  LIMIT 1
)
WHERE tanggal >= '2026-12-01'
  AND tanggal <= '2026-12-04'
  AND kode_produk = 'ITM-DES'
  AND EXISTS (
    SELECT 1 FROM produk
    WHERE UPPER(TRIM(produk.nama_produk)) = UPPER(TRIM(detail_transaksi.nama_produk))
  );

UPDATE detail_transaksi
SET kode_produk = 'ICE-004'
WHERE tanggal >= '2026-12-01'
  AND tanggal <= '2026-12-04'
  AND kode_produk = 'ITM-DES'
  AND UPPER(TRIM(nama_produk)) LIKE 'FROSTBITE MOCHI%';

-- 2. Selaraskan 3 item saldo awal 30 Nov (stok_awal_bulan & arsip snapshot Nov) sesuai kolom D SO NOVEMBER.xlsx
UPDATE produk SET stok_awal_bulan = 35 WHERE kode = 'JJN-005';
UPDATE snapshot_persediaan_bulanan
SET stok_akhir_bulan = 35, stok_awal_bulan_baru = 35, nilai_persediaan_akhir = 31500
WHERE periode_tutup = '2026-11' AND kode_produk = 'JJN-005';

UPDATE produk SET stok_awal_bulan = 12 WHERE kode = 'JJN-006';
UPDATE snapshot_persediaan_bulanan
SET stok_akhir_bulan = 12, stok_awal_bulan_baru = 12, nilai_persediaan_akhir = 21996
WHERE periode_tutup = '2026-11' AND kode_produk = 'JJN-006';

UPDATE produk SET stok_awal_bulan = 6 WHERE kode = 'JJN-025';
UPDATE snapshot_persediaan_bulanan
SET stok_akhir_bulan = 6, stok_awal_bulan_baru = 6, nilai_persediaan_akhir = 10800
WHERE periode_tutup = '2026-11' AND kode_produk = 'JJN-025';

-- 3. Catat barang EXP (rusak/kedaluwarsa) hasil SO Fisik 3-4 Des 2026
INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-EXP-JJN-017', '2026-12-04', '17:00:00', 'EXP_RUSAK_HILANG', kode, nama_produk, kategori, vendor, -5, harga_beli, 5 * harga_beli, 'EXP (SO Fisik 3-4 Des 2026)' FROM produk WHERE kode = 'JJN-017';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-EXP-JJN-062', '2026-12-04', '17:00:00', 'EXP_RUSAK_HILANG', kode, nama_produk, kategori, vendor, -8, harga_beli, 8 * harga_beli, '8 EXP (SO Fisik 3-4 Des 2026)' FROM produk WHERE kode = 'JJN-062';

-- 4. Catat selisih KOREKSI SO Fisik (SO Fisik - (Stok Awal 30 Nov - Terjual 1-4 Des - EXP))
INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-003', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -2, harga_beli, 2 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-003';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-005', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, 1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-005';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-007', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-007';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-008', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -3, harga_beli, 3 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-008';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-009', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -4, harga_beli, 4 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-009';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-015', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -3, harga_beli, 3 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-015';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-019', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -4, harga_beli, 4 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-019';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-020', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -7, harga_beli, 7 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-020';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-021', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-021';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-023', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -2, harga_beli, 2 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-023';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-024', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-024';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-025', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, 6, harga_beli, 6 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-025';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-026', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-026';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-027', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-027';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-028', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -2, harga_beli, 2 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-028';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-031', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-031';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-033', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-033';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-034', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -2, harga_beli, 2 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-034';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-037', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-037';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-042', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, 2, harga_beli, 2 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-042';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-043', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -2, harga_beli, 2 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-043';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-062', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -7, harga_beli, 7 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-062';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-077', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-077';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-JJN-079', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, 5, harga_beli, 5 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'JJN-079';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-ICE-002', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'ICE-002';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-ICE-003', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -5, harga_beli, 5 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'ICE-003';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-ICE-009', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, 1, harga_beli, 1 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'ICE-009';

INSERT OR REPLACE INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
SELECT 'SO-20261204-KOR-ICE-011', '2026-12-04', '17:00:00', 'KOREKSI', kode, nama_produk, kategori, vendor, -6, harga_beli, 6 * harga_beli, 'Penyesuaian SO Fisik 3-4 Des 2026' FROM produk WHERE kode = 'ICE-011';

-- 5. Perbarui stok_saat_ini ke angka pasti SO Fisik tgl 3/12 & 4/12 (Kolom E SO NOVEMBER.xlsx)
UPDATE produk SET stok_saat_ini = 7  WHERE kode = 'JJN-003';
UPDATE produk SET stok_saat_ini = 4  WHERE kode = 'JJN-007';
UPDATE produk SET stok_saat_ini = 87 WHERE kode = 'JJN-008';
UPDATE produk SET stok_saat_ini = 0  WHERE kode = 'JJN-009';
UPDATE produk SET stok_saat_ini = 5  WHERE kode = 'JJN-015';
UPDATE produk SET stok_saat_ini = 16 WHERE kode = 'JJN-019';
UPDATE produk SET stok_saat_ini = 30 WHERE kode = 'JJN-020';
UPDATE produk SET stok_saat_ini = 29 WHERE kode = 'JJN-021';
UPDATE produk SET stok_saat_ini = 7  WHERE kode = 'JJN-023';
UPDATE produk SET stok_saat_ini = 11 WHERE kode = 'JJN-024';
UPDATE produk SET stok_saat_ini = 86 WHERE kode = 'JJN-026';
UPDATE produk SET stok_saat_ini = 4  WHERE kode = 'JJN-027';
UPDATE produk SET stok_saat_ini = 21 WHERE kode = 'JJN-028';
UPDATE produk SET stok_saat_ini = 15 WHERE kode = 'JJN-031';
UPDATE produk SET stok_saat_ini = 10 WHERE kode = 'JJN-033';
UPDATE produk SET stok_saat_ini = 22 WHERE kode = 'JJN-034';
UPDATE produk SET stok_saat_ini = 15 WHERE kode = 'JJN-037';
UPDATE produk SET stok_saat_ini = 4  WHERE kode = 'JJN-042';
UPDATE produk SET stok_saat_ini = 11 WHERE kode = 'JJN-062';
UPDATE produk SET stok_saat_ini = 2  WHERE kode = 'JJN-077';
UPDATE produk SET stok_saat_ini = 6  WHERE kode = 'ICE-002';
UPDATE produk SET stok_saat_ini = 28 WHERE kode = 'ICE-003';
UPDATE produk SET stok_saat_ini = 4  WHERE kode = 'ICE-009';
UPDATE produk SET stok_saat_ini = 20 WHERE kode = 'ICE-011';
