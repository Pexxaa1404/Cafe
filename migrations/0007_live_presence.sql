-- ============================================================================
-- MIGRASI 0007: LIVE PRESENCE & ACTIVITY TRACKING (ALA CANVA)
-- Menyimpan sesi aktif pengguna (siapa online, halaman, aktivitas, posisi kursor)
-- serta log aktivitas terbaru secara real-time.
-- ============================================================================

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
