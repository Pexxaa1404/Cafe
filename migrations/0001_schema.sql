-- ============================================================================
-- MIG CAFE — SKEMA DATABASE CLOUDFLARE D1 / SQLITE JANGKA PANJANG
-- Mendukung: Kasir POS, Batal Nota, Stok Harian vs Bulanan, Cut-Off Akhir Bulan,
--            Piutang FIFO, Saldo Deposit, Belanja Bahan Baku, & Uang Muka (UM).
-- ============================================================================

CREATE TABLE IF NOT EXISTS produk (
  kode TEXT PRIMARY KEY,
  kategori TEXT NOT NULL,
  tipe_stok TEXT NOT NULL, -- 'HARIAN' | 'KONSINYASI' | 'STOK' | 'OPERASIONAL'
  vendor TEXT NOT NULL DEFAULT '-',
  nama_produk TEXT NOT NULL,
  harga_beli INTEGER NOT NULL DEFAULT 0,
  harga_jual INTEGER NOT NULL DEFAULT 0,
  isi_paket INTEGER DEFAULT NULL,
  harga_paket INTEGER DEFAULT NULL,
  stok_awal_bulan INTEGER NOT NULL DEFAULT 0,
  stok_saat_ini INTEGER NOT NULL DEFAULT 0,
  periode_aktif TEXT NOT NULL DEFAULT '2026-12',
  aktif INTEGER NOT NULL DEFAULT 1,
  selalu_tersedia INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_produk_kategori ON produk(kategori, aktif);

CREATE TABLE IF NOT EXISTS pelanggan (
  id_pelanggan TEXT PRIMARY KEY,
  nama TEXT NOT NULL UNIQUE,
  tipe TEXT NOT NULL DEFAULT 'Karyawan', -- 'Karyawan' | 'Departemen'
  saldo_deposit INTEGER NOT NULL DEFAULT 0,
  total_piutang_aktif INTEGER NOT NULL DEFAULT 0,
  catatan TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS transaksi (
  id_trx TEXT PRIMARY KEY,
  tanggal TEXT NOT NULL,
  waktu TEXT NOT NULL,
  nama_pelanggan TEXT NOT NULL,
  tipe_pelanggan TEXT NOT NULL,
  rincian_ringkas TEXT NOT NULL,
  subtotal_belanja INTEGER NOT NULL DEFAULT 0,
  diskon_potongan INTEGER NOT NULL DEFAULT 0,
  total_belanja INTEGER NOT NULL DEFAULT 0,
  bayar_piutang_lama INTEGER NOT NULL DEFAULT 0,
  total_tagihan INTEGER NOT NULL DEFAULT 0,
  metode_bayar TEXT NOT NULL,
  nominal_qris INTEGER NOT NULL DEFAULT 0,
  nominal_tunai INTEGER NOT NULL DEFAULT 0,
  pakai_deposit INTEGER NOT NULL DEFAULT 0,
  masuk_piutang_baru INTEGER NOT NULL DEFAULT 0,
  kelebihan_ke_deposit INTEGER NOT NULL DEFAULT 0,
  total_hpp INTEGER NOT NULL DEFAULT 0,
  margin INTEGER NOT NULL DEFAULT 0,
  status_trx TEXT NOT NULL DEFAULT 'AKTIF', -- 'AKTIF' | 'BATAL'
  catatan TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_trx_tanggal ON transaksi(tanggal, status_trx);
CREATE INDEX IF NOT EXISTS idx_trx_pelanggan ON transaksi(nama_pelanggan, status_trx);

CREATE TABLE IF NOT EXISTS detail_transaksi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_trx TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  nama_pelanggan TEXT NOT NULL,
  kode_produk TEXT NOT NULL,
  nama_produk TEXT NOT NULL,
  kategori TEXT NOT NULL,
  vendor TEXT NOT NULL,
  qty INTEGER NOT NULL,
  harga_beli_satuan INTEGER NOT NULL,
  subtotal_hpp INTEGER NOT NULL,
  harga_jual_efektif INTEGER NOT NULL,
  subtotal_jual INTEGER NOT NULL,
  status_item TEXT NOT NULL DEFAULT 'AKTIF', -- 'AKTIF' | 'BATAL'
  catatan_item TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_detail_tanggal ON detail_transaksi(tanggal, status_item);
CREATE INDEX IF NOT EXISTS idx_detail_trx ON detail_transaksi(id_trx);

CREATE TABLE IF NOT EXISTS piutang (
  id_piutang TEXT PRIMARY KEY,
  tgl_beli TEXT NOT NULL,
  id_trx TEXT NOT NULL,
  nama_pelanggan TEXT NOT NULL,
  tipe_pelanggan TEXT NOT NULL,
  rincian TEXT DEFAULT '',
  nominal_piutang INTEGER NOT NULL,
  nominal_terbayar INTEGER NOT NULL DEFAULT 0,
  sisa_piutang INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'BELUM_LUNAS', -- 'BELUM_LUNAS' | 'LUNAS' | 'BATAL'
  tgl_lunas TEXT DEFAULT '',
  metode_pelunasan TEXT DEFAULT '',
  keterangan TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_piutang_status ON piutang(status, nama_pelanggan);

CREATE TABLE IF NOT EXISTS pelunasan_alokasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_trx_pembayar TEXT NOT NULL,
  id_piutang TEXT NOT NULL,
  id_trx_asal TEXT NOT NULL,
  nominal INTEGER NOT NULL,
  metode TEXT NOT NULL DEFAULT 'QRIS'
);

CREATE INDEX IF NOT EXISTS idx_pelunasan_pembayar ON pelunasan_alokasi(id_trx_pembayar);

CREATE TABLE IF NOT EXISTS mutasi_stok (
  id_log TEXT PRIMARY KEY,
  tanggal TEXT NOT NULL,
  waktu TEXT NOT NULL,
  jenis_mutasi TEXT NOT NULL, -- 'STOK_MASUK' | 'RESTOCK' | 'BARANG_TIDAK_LAKU' | 'EXP_RUSAK_HILANG' | 'PEMAKAIAN_BAHAN' | 'KOREKSI'
  kode_produk TEXT NOT NULL,
  nama_produk TEXT NOT NULL,
  kategori TEXT NOT NULL,
  vendor TEXT NOT NULL,
  qty INTEGER NOT NULL,
  harga_beli_satuan INTEGER NOT NULL,
  total_hpp INTEGER NOT NULL,
  keterangan TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_mutasi_tanggal ON mutasi_stok(tanggal, jenis_mutasi);
CREATE INDEX IF NOT EXISTS idx_mutasi_produk ON mutasi_stok(kode_produk, tanggal);

CREATE TABLE IF NOT EXISTS snapshot_persediaan_bulanan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  periode_tutup TEXT NOT NULL, -- contoh: '2026-11'
  periode_baru TEXT NOT NULL,  -- contoh: '2026-12'
  tgl_proses TEXT NOT NULL,
  kode_produk TEXT NOT NULL,
  nama_produk TEXT NOT NULL,
  kategori TEXT NOT NULL,
  tipe_stok TEXT NOT NULL,
  stok_awal_bulan INTEGER NOT NULL,
  qty_masuk INTEGER NOT NULL,
  qty_terjual INTEGER NOT NULL,
  qty_rusak_tdk_laku INTEGER NOT NULL,
  stok_akhir_bulan INTEGER NOT NULL,
  stok_awal_bulan_baru INTEGER NOT NULL,
  harga_beli_satuan INTEGER NOT NULL,
  nilai_persediaan_akhir INTEGER NOT NULL,
  UNIQUE(periode_tutup, kode_produk)
);

CREATE TABLE IF NOT EXISTS uang_muka (
  id_um TEXT PRIMARY KEY,
  judul_um TEXT NOT NULL,
  tgl_pengajuan TEXT NOT NULL,
  tgl_mulai_pakai TEXT NOT NULL,
  tgl_selesai_pakai TEXT NOT NULL,
  nominal_um INTEGER NOT NULL,
  status_um TEXT NOT NULL DEFAULT 'AKTIF', -- 'AKTIF' | 'SELESAI'
  catatan TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS live_sessions (
  session_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,
  halaman TEXT NOT NULL DEFAULT 'Kasir',
  aktivitas TEXT NOT NULL DEFAULT 'Sedang melihat halaman',
  cursor_x REAL DEFAULT -1,
  cursor_y REAL DEFAULT -1,
  warna TEXT NOT NULL DEFAULT '#10b981',
  last_seen_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS live_activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  waktu_wib TEXT NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,
  aksi TEXT NOT NULL,
  ringkasan TEXT NOT NULL
);
