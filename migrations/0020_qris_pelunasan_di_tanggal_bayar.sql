-- ============================================================================
-- MIGRATION 0020: Pindahkan pelunasan QRIS MBA KLARA (Rp33.000) & MBA CIA
--                 (Rp25.000) dari 2026-12-07 ke 2026-12-08 (tanggal bayar asli)
--                 agar 1-7 Des klop Rp2.509.000 & 8 Des sesuai mutasi BRI Merchant.
--                 Status piutang MBA KLARA & MBA CIA tetap LUNAS.
-- ============================================================================

-- 1. Kembalikan 3 nota tgl 7 Des ke status asal (PIUTANG) agar QRIS 1-7 Des pas Rp2.509.000
UPDATE transaksi
SET masuk_piutang_baru = 23000,
    nominal_qris = 0,
    metode_bayar = 'PIUTANG',
    catatan = 'Lunas pada 2026-12-08'
WHERE id_trx = 'TRX-20261207175743-355';

UPDATE transaksi
SET masuk_piutang_baru = 10000,
    nominal_qris = 0,
    metode_bayar = 'PIUTANG',
    catatan = 'Lunas pada 2026-12-08'
WHERE id_trx = 'TRX-20261207181445-637';

UPDATE transaksi
SET masuk_piutang_baru = 25000,
    nominal_qris = 0,
    metode_bayar = 'PIUTANG',
    catatan = 'Lunas pada 2026-12-08'
WHERE id_trx = 'TRX-20261207175610-798';

-- 2. Catat pelunasan QRIS mereka pada nota tanggal bayar asli (2026-12-08)
UPDATE transaksi
SET bayar_piutang_lama = 33000,
    total_tagihan = 60000,
    nominal_qris = 60000
WHERE id_trx = 'TRX-20261208171118-578';

UPDATE transaksi
SET bayar_piutang_lama = 25000,
    total_tagihan = 60000,
    nominal_qris = 60000
WHERE id_trx = 'TRX-20261208165826-282';
