/**
 * Unit Test Lengkap Logika Bisnis MIG Cafe (`tests/logic.test.js`)
 * Menguji kasus nyata dari file Excel bulan November agar tidak ada lagi selisih hitung.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  hitungSubtotalItem,
  hitungPembayaranTransaksi,
  alokasiPelunasanPiutang,
  prosesMutasiStok,
  buatRekapLaporan
} = require('../src/core/logic');

test('hitungSubtotalItem: harga paket 3 pcs Rp10.000 otomatis bulat tanpa angka desimal', () => {
  const snackSyifa = {
    Kode: 'SNK-001',
    Nama_Produk: 'ANEKA SNACK PASAR',
    Harga_Beli: 3000,
    Harga_Jual: 3500,
    Isi_Paket: 3,
    Harga_Paket: 10000
  };

  // Beli 1 pcs -> Rp3.500
  const beli1 = hitungSubtotalItem(snackSyifa, 1);
  assert.equal(beli1.subtotalJual, 3500);
  assert.equal(beli1.subtotalHPP, 3000);
  assert.equal(beli1.pakaiPaket, false);

  // Beli 3 pcs -> tepat Rp10.000 (bukan 9.999,99)
  const beli3 = hitungSubtotalItem(snackSyifa, 3);
  assert.equal(beli3.subtotalJual, 10000);
  assert.equal(beli3.subtotalHPP, 9000);
  assert.equal(beli3.marginItem, 1000);
  assert.equal(beli3.pakaiPaket, true);

  // Beli 4 pcs -> 1 paket (10.000) + 1 satuan (3.500) = Rp13.500
  const beli4 = hitungSubtotalItem(snackSyifa, 4);
  assert.equal(beli4.subtotalJual, 13500);
  assert.equal(beli4.subtotalHPP, 12000);

  // Harga manual diskon SALE sore Rp2.500
  const beliSale = hitungSubtotalItem(snackSyifa, 2, 2500);
  assert.equal(beliSale.subtotalJual, 5000);
  assert.equal(beliSale.marginItem, -1000);
});

test('hitungPembayaranTransaksi: kasus nyata Mba Klara (belanja hari ini + bayar piutang kemarin dalam 1x QRIS)', () => {
  const ayam = { Kode: 'LNC-005', Nama_Produk: 'AYAM GORENG', Kategori: 'Reguler - Lunch', Vendor: 'SYIFA', Harga_Beli: 20000, Harga_Jual: 21000 };
  const mie = { Kode: 'JJN-035', Nama_Produk: 'MIE NYEMEK TELOR', Kategori: 'Persediaan - Jajanan', Vendor: 'MAKANAN', Harga_Beli: 5000, Harga_Jual: 16000 };
  const donat = { Kode: 'SNK-002', Nama_Produk: 'DONAT', Kategori: 'Reguler - Snack', Vendor: 'SYIFA', Harga_Beli: 3500, Harga_Jual: 4000 };

  // Belanja: 2x21.000 (42.000) + 16.000 + 4.000 = Rp62.000 + Bayar Piutang Lama Rp18.000 = Transfer QRIS Rp80.000
  const hasil = hitungPembayaranTransaksi({
    items: [
      { produk: ayam, qty: 2 },
      { produk: mie, qty: 1 },
      { produk: donat, qty: 1 }
    ],
    bayarPiutangLama: 18000,
    metodeBayar: 'QRIS',
    nominalQRIS: 80000
  });

  assert.equal(hasil.totalBelanja, 62000);
  assert.equal(hasil.bayarPiutangLama, 18000);
  assert.equal(hasil.totalTagihan, 80000);
  assert.equal(hasil.nominalQRIS, 80000);
  assert.equal(hasil.masukPiutangBaru, 0);
  assert.equal(hasil.kelebihanKeDeposit, 0);
  assert.equal(hasil.selisih, 0);
});

test('hitungPembayaranTransaksi: kasus nyata Mba Intan (kelebihan transfer QRIS otomatis jadi Saldo Deposit)', () => {
  const nasiAyam = { Kode: 'LNC-004', Nama_Produk: 'AYAM TERIYAKI', Kategori: 'Reguler - Lunch', Vendor: 'SYIFA', Harga_Beli: 17000, Harga_Jual: 19000 };

  const hasil = hitungPembayaranTransaksi({
    items: [{ produk: nasiAyam, qty: 1 }],
    metodeBayar: 'QRIS',
    nominalQRIS: 123000
  });

  assert.equal(hasil.totalBelanja, 19000);
  assert.equal(hasil.kelebihanKeDeposit, 104000);
  assert.equal(hasil.selisih, 0);
});

test('alokasiPelunasanPiutang: melunasi nota piutang terlama lebih dulu (FIFO) & cicilan sebagian', () => {
  const daftar = [
    { ID_Piutang: 'PTG-2', Tgl_Beli: '2026-11-26', Nama_Pelanggan: 'MBA SUCI', Nominal_Piutang: 26000, Nominal_Terbayar: 0, Sisa_Piutang: 26000, Status: 'BELUM_LUNAS' },
    { ID_Piutang: 'PTG-1', Tgl_Beli: '2026-11-24', Nama_Pelanggan: 'MBA SUCI', Nominal_Piutang: 33000, Nominal_Terbayar: 0, Sisa_Piutang: 33000, Status: 'BELUM_LUNAS' }
  ];

  // Mba Suci bayar Rp40.000 -> PTG-1 (33.000) LUNAS penuh, PTG-2 terpotong 7.000 sisa 19.000
  const alok = alokasiPelunasanPiutang(daftar, 'MBA SUCI', 40000, '2026-12-01', 'QRIS');
  assert.equal(alok.totalTerbayar, 40000);
  assert.equal(alok.sisaLebihBayar, 0);
  assert.equal(alok.piutangDiupdate.length, 2);
  assert.equal(alok.piutangDiupdate[0].ID_Piutang, 'PTG-1');
  assert.equal(alok.piutangDiupdate[0].Status, 'LUNAS');
  assert.equal(alok.piutangDiupdate[1].ID_Piutang, 'PTG-2');
  assert.equal(alok.piutangDiupdate[1].Sisa_Piutang, 19000);
  assert.equal(alok.piutangDiupdate[1].Status, 'BELUM_LUNAS');
});

test('prosesMutasiStok & buatRekapLaporan: stok masuk, barang tidak laku, dan rekonsiliasi 0 selisih', () => {
  const donat = { Kode: 'SNK-002', Nama_Produk: 'DONAT', Harga_Beli: 3500, Stok_Saat_Ini: 0 };
  const pagi = prosesMutasiStok(donat, 'STOK_MASUK', 10);
  assert.equal(pagi.stokBaru, 10);
  assert.equal(pagi.totalHPP, 35000);

  const sore = prosesMutasiStok({ ...donat, Stok_Saat_Ini: 2 }, 'BARANG_TIDAK_LAKU', 2);
  assert.equal(sore.stokBaru, 0);
  assert.equal(sore.selisihQty, -2);

  // Simulasi rekap harian dengan campuran QRIS, Piutang Departemen OWL, Bayar Piutang Lama, dan Lebih TF Deposit
  const rekap = buatRekapLaporan({
    transaksiList: [
      {
        Tanggal: '2026-12-01', Nama_Pelanggan: 'OWL', Total_Belanja: 325000, Bayar_Piutang_Lama: 0,
        Nominal_QRIS: 0, Nominal_Tunai: 0, Pakai_Deposit: 0, Masuk_Piutang_Baru: 325000, Kelebihan_Ke_Deposit: 0,
        Total_HPP: 250000, Margin: 75000
      },
      {
        Tanggal: '2026-12-01', Nama_Pelanggan: 'MBA KLARA', Total_Belanja: 62000, Bayar_Piutang_Lama: 18000,
        Nominal_QRIS: 80000, Nominal_Tunai: 0, Pakai_Deposit: 0, Masuk_Piutang_Baru: 0, Kelebihan_Ke_Deposit: 0,
        Total_HPP: 48500, Margin: 13500
      },
      {
        Tanggal: '2026-12-01', Nama_Pelanggan: 'MBA INTAN', Total_Belanja: 19000, Bayar_Piutang_Lama: 0,
        Nominal_QRIS: 50000, Nominal_Tunai: 0, Pakai_Deposit: 0, Masuk_Piutang_Baru: 0, Kelebihan_Ke_Deposit: 31000,
        Total_HPP: 17000, Margin: 2000
      }
    ],
    detailList: [
      { Tanggal: '2026-12-01', Kategori: 'Meeting - OWL', Vendor: 'VENDOR MEETING', Qty: 5, Subtotal_Jual: 325000, Subtotal_HPP: 250000 },
      { Tanggal: '2026-12-01', Kategori: 'Reguler - Lunch', Vendor: 'SYIFA', Qty: 4, Subtotal_Jual: 81000, Subtotal_HPP: 65500 }
    ],
    stokLogList: [
      { Tanggal: '2026-12-01', Jenis_Mutasi: 'BARANG_TIDAK_LAKU', Vendor: 'SYIFA', Qty: -2 }
    ],
    piutangList: [
      { Status: 'BELUM_LUNAS', Sisa_Piutang: 325000 }
    ],
    tanggalMulai: '2026-12-01',
    tanggalSelesai: '2026-12-01'
  });

  assert.equal(rekap.ringkasan.totalPenjualan, 406000);
  assert.equal(rekap.ringkasan.totalQRIS, 130000);
  assert.equal(rekap.ringkasan.totalPiutangBaru, 325000);
  assert.equal(rekap.ringkasan.selisihRekonsiliasi, 0);
});

test('integrasi handlers & data awal MIG Cafe: memuat 122 produk, 107 pelanggan, dan checkout end-to-end', () => {
  const { handlers } = require('../scripts/preview-server');
  const awal = handlers.ambilDataAwal('1234');

  assert.equal(awal.produk.length, 122);
  assert.equal(awal.pelanggan.length, 107);
  assert.equal(awal.piutangAktif.length, 29);

  // Coba simpan transaksi baru: Mba Desti beli 3 pcs Aneka Snack (paket Rp10.000) + 1 Momogi Panjang (Rp2.000)
  const simpan = handlers.simpanTransaksi('1234', {
    tanggal: '2026-12-01',
    namaPelanggan: 'MBA DESTI',
    items: [
      { kode: 'SNK-001', qty: 3 },
      { kode: 'JJN-002', qty: 1 }
    ],
    metodeBayar: 'QRIS'
  });

  assert.equal(simpan.ok, true);
  assert.equal(simpan.hasil.totalBelanja, 12000);
  assert.equal(simpan.hasil.nominalQRIS, 12000);
  assert.equal(simpan.hasil.selisih, 0);
});

