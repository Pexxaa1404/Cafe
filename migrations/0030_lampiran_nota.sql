-- Tabel penyimpanan foto nota / lampiran LPJ agar bisa disimpan permanen di Cloudflare D1
CREATE TABLE IF NOT EXISTS lampiran_nota (
  id TEXT PRIMARY KEY,
  tanggal TEXT NOT NULL,
  keterangan TEXT NOT NULL DEFAULT '',
  nominal INTEGER NOT NULL DEFAULT 0,
  is_gabungan INTEGER NOT NULL DEFAULT 0,
  rincian_gabungan TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  data_url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lampiran_nota_tanggal ON lampiran_nota(tanggal DESC);
