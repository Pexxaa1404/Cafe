-- ============================================================================
-- MIGRATION 0009: Hapus 5 baris pelunasan QRIS dobel di 2026-12-07 (Rp222.500)
--
-- Latar belakang:
-- Pada 07 Des 2026 (sebelum aturan baru bayar piutang QRIS aktif), 5 piutang
-- lama yang sudah lunas pada 3 & 4 Des 2026 diklik "Lunasi Piutang (QRIS)",
-- sehingga tercatat sebagai pemasukan QRIS dobel di tanggal 07 Des 2026.
-- Tabel `piutang` tidak diubah agar status piutang lama tetap LUNAS.
-- ============================================================================

DELETE FROM transaksi
WHERE id_trx IN (
  'PAY-20261207175039-60', -- MBA INTAN Rp29.000 (LUNAS TGL 4 DES)
  'PAY-20261207175058-88', -- MBA KLARA Rp8.000 (LUNAS 4 DES)
  'PAY-20261207175210-35', -- MBA CIA Rp47.000 (LUNAS TGL 3 DES)
  'PAY-20261207175319-78', -- MBA SUCI Rp79.000 (LUNAS TGL 3 DES)
  'PAY-20261207175410-29'  -- MEETING PAK IMAM Rp59.500 (LUNAS TGL 3 DES)
);
