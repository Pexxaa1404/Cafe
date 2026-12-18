-- Penyesuaian nota MBA TATA tgl 2026-12-08 agar klop 100% dengan mutasi BRI Merchant 12:38:55 (Rp38.500, Ref 001760588958)

INSERT INTO detail_transaksi
  (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
VALUES
  ('TRX-20261208165703-553', '2026-12-08', 'MBA TATA', 'SNK-001', 'ANEKA SNACK', 'Reguler - Snack', 'SYIFA', 3, 2500, 7500, 3333, 10000, 'AKTIF', 'Penyesuaian mutasi BRI 12:38:55 (Rp38.500)');

UPDATE transaksi
SET subtotal_belanja = 39500,
    total_belanja = 38500,
    total_tagihan = 38500,
    nominal_qris = 38500,
    total_hpp = 23685,
    margin = 14815,
    rincian_ringkas = 'BUMBU MIE NYEMEK & NASGOR (1), MIE SEDAP KUAH KARI AYAM (1), TELOR NEW (1), GURIBEE (2), FROSTBITE STIK & JCONE & CUP (1), KERUPUK (1), ANEKA SNACK (3)',
    catatan = 'Disesuaikan ke mutasi BRI Merchant 12:38:55 (Rp38.500)'
WHERE id_trx = 'TRX-20261208165703-553';
