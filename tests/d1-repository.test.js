/**
 * Pengujian Integrasi Penuh Repositori SQL Cloudflare D1 / SQLite (`tests/d1-repository.test.js`)
 * Menguji seluruh fitur jangka panjang langsung pada database SQLite dengan data asli November-Desember.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { initDatabase } = require('../scripts/local-server');

test('SQL D1 Repository: proteksi stok kosong, stok masuk pagi, checkout, dan Batal (Void) Nota', async () => {
  const repo = initDatabase(':memory:');
  const awal = await repo.ambilDataAwal();

  assert.equal(awal.produk.length, 128); // 122 menu jual + 6 bahan operasional
  assert.equal(awal.pelanggan.length, 107);
  assert.equal(awal.piutangAktif.length, 29);

  // 1. Coba jual Aneka Snack Pasar (SNK-001) saat stok pagi masih 0 -> harus ditolak proteksi stok kosong
  await assert.rejects(
    () => repo.simpanTransaksi({
      tanggal: '2026-12-01',
      namaPelanggan: 'MBA DESTI',
      items: [{ kode: 'SNK-001', qty: 3 }],
      metodeBayar: 'QRIS'
    }),
    /Stok "ANEKA SNACK PASAR" di sistem sisa 0 pcs/
  );

  // 2. Input stok datang pagi dari vendor Syifa: 20 pcs Aneka Snack & 5 porsi Nasi Kuning
  await repo.simpanMutasiStok({
    tanggal: '2026-12-01',
    jenisMutasi: 'STOK_MASUK',
    items: [
      { kode: 'SNK-001', qty: 20 },
      { kode: 'LNC-002', qty: 5 }
    ]
  });

  // 3. Mba Desti beli 3 pcs Aneka Snack (paket Rp10.000) secara PIUTANG
  const trx = await repo.simpanTransaksi({
    tanggal: '2026-12-01',
    namaPelanggan: 'MBA DESTI',
    items: [{ kode: 'SNK-001', qty: 3 }],
    metodeBayar: 'PIUTANG'
  });
  assert.equal(trx.hasil.totalBelanja, 10000);
  assert.equal(trx.hasil.masukPiutangBaru, 10000);

  let cek = await repo.ambilDataAwal();
  assert.equal(cek.produk.find(p => p.Kode === 'SNK-001').Stok_Saat_Ini, 17);
  assert.equal(cek.pelanggan.find(c => c.Nama === 'MBA DESTI').Total_Piutang_Aktif, 10000);

  // 4. Batalkan (Void) nota salah input -> stok balik ke 20 dan piutang Mba Desti kembali 0!
  await repo.batalkanTransaksi(trx.idTrx, 'Salah pilih pembeli');
  cek = await repo.ambilDataAwal();
  assert.equal(cek.produk.find(p => p.Kode === 'SNK-001').Stok_Saat_Ini, 20);
  assert.equal(cek.pelanggan.find(c => c.Nama === 'MBA DESTI').Total_Piutang_Aktif, 0);
});

test('SQL D1 Repository: Tutup Kasir Sore & Cut-Off Akhir Bulan (Sisa Akhir Bulan = Awal Bulan Baru)', async () => {
  const repo = initDatabase(':memory:');

  // Pagi masuk 10 Donat (HARIAN), laku 7 -> sisa 3 di sore hari
  await repo.simpanMutasiStok({
    tanggal: '2026-12-02',
    jenisMutasi: 'STOK_MASUK',
    items: [{ kode: 'SNK-002', qty: 10 }]
  });
  await repo.simpanTransaksi({
    tanggal: '2026-12-02',
    namaPelanggan: 'PAK AS',
    items: [
      { kode: 'SNK-002', qty: 7 },  // Donat Harian
      { kode: 'JJN-002', qty: 4 }   // Momogi Panjang (Stok awal Des = 29 -> sisa 25)
    ],
    metodeBayar: 'QRIS'
  });

  // Catat 1 Momogi Panjang rusak/exp
  await repo.simpanMutasiStok({
    tanggal: '2026-12-15',
    jenisMutasi: 'EXP_RUSAK_HILANG',
    items: [{ kode: 'JJN-002', qty: 1 }] // Momogi Panjang sisa 24
  });

  // Sore hari klik Tutup Kasir Sore -> sisa 3 Donat Harian otomatis jadi Barang Tidak Laku & reset ke 0, Momogi tetap 24!
  const tutupSore = await repo.tutupKasirSore('2026-12-02');
  assert.equal(tutupSore.jumlahDireset, 1);

  let data = await repo.ambilDataAwal();
  assert.equal(data.produk.find(p => p.Kode === 'SNK-002').Stok_Saat_Ini, 0);
  assert.equal(data.produk.find(p => p.Kode === 'JJN-002').Stok_Saat_Ini, 24);

  // Akhir Desember: jalankan Cut-Off Buku Bulanan 2026-12 -> 2027-01
  const cutOff = await repo.tutupBukuBulanan('2026-12', '2027-01');
  assert.equal(cutOff.ok, true);
  assert.ok(cutOff.totalNilaiCarryOver > 0);

  // Pastikan di bulan baru 2027-01, Stok_Awal_Bulan Momogi Panjang resmi terkunci = 24!
  data = await repo.ambilDataAwal();
  const momogiJan = data.produk.find(p => p.Kode === 'JJN-002');
  assert.equal(momogiJan.Periode_Aktif, '2027-01');
  assert.equal(momogiJan.Stok_Awal_Bulan, 24);
  assert.equal(momogiJan.Stok_Saat_Ini, 24);

  // Pastikan arsip Kartu Stok Desember 2026 tetap tersimpan rapi (Awal 29, Terjual 4, Rusak 1, Akhir 24)
  const arsipDes = await repo.ambilKartuStokBulanan('2026-12');
  assert.equal(arsipDes.sumber, 'SNAPSHOT_ARSIP');
  const barisMomogi = arsipDes.items.find(i => i.kode === 'JJN-002');
  assert.equal(barisMomogi.stokAwalBulan, 29);
  assert.equal(barisMomogi.qtyTerjual, 4);
  assert.equal(barisMomogi.qtyRusakTdkLaku, 1);
  assert.equal(barisMomogi.stokAkhir, 24);
  assert.equal(barisMomogi.stokAwalBulanBaru, 24);
});

test('SQL D1 Repository: Uang Muka (UM) Mingguan vs Belanja Stok + Bahan Operasional & Matriks QRIS', async () => {
  const repo = initDatabase(':memory:');

  // Ajukan UM Tahap 1 sebesar Rp 500.000 untuk 1-7 Desember
  await repo.simpanUangMuka({
    judulUm: 'UM Minggu 1 Desember',
    tglMulai: '2026-12-01',
    tglSelesai: '2026-12-07',
    nominalUm: 500000
  });

  // Belanja Gas Elpiji 1 tabung (Rp 250.000) + Restock 100 pcs Aneka Snack (@Rp 3.000 = Rp 300.000) -> Total Belanja Rp 550.000
  await repo.simpanMutasiStok({
    tanggal: '2026-12-03',
    jenisMutasi: 'STOK_MASUK',
    items: [
      { kode: 'OPR-001', qty: 1 },
      { kode: 'SNK-001', qty: 100 }
    ]
  });

  const daftarUm = await repo.ambilDaftarUangMuka();
  assert.equal(daftarUm.length, 1);
  // STOK_MASUK kasir tidak boleh ikut masuk ke rincian / realisasi LPJ Uang Muka
  assert.equal(daftarUm[0].realisasiBelanja, 0);
  assert.equal(daftarUm[0].jumlahItemBelanja, 0);
  assert.equal(daftarUm[0].selisihUm, 500000);
  assert.equal(daftarUm[0].statusSelisih, 'PENGEMBALIAN_UM');

  // Transaksi QRIS oleh 2 orang di tanggal berbeda untuk uji Matriks QRIS & Rekonsiliasi 0 Selisih
  await repo.simpanTransaksi({
    tanggal: '2026-12-03',
    namaPelanggan: 'MBA RATIH',
    items: [{ kode: 'SNK-001', qty: 3 }], // Rp 10.000
    metodeBayar: 'QRIS'
  });
  await repo.simpanTransaksi({
    tanggal: '2026-12-04',
    namaPelanggan: 'MBA RATIH',
    items: [{ kode: 'SNK-001', qty: 6 }], // Rp 20.000
    metodeBayar: 'QRIS'
  });

  const rekap = await repo.ambilLaporanRekap('2026-12-01', '2026-12-07');
  assert.equal(rekap.ringkasan.totalPenjualan, 30000);
  assert.equal(rekap.ringkasan.totalQRIS, 30000);
  assert.equal(rekap.ringkasan.selisihRekonsiliasi, 0);
  assert.deepEqual(rekap.qrisMatrix.tanggalKolom, ['2026-12-03', '2026-12-04']);
  assert.equal(rekap.qrisMatrix.barisPelanggan[0].nama, 'MBA RATIH');
  assert.equal(rekap.qrisMatrix.barisPelanggan[0].total, 30000);
});

test('SQL D1 Repository: Tambah Menu Baru, Cegah Duplikat, Edit Harga Paket, dan Nonaktifkan Menu', async () => {
  const repo = initDatabase(':memory:');

  // 1. Tambah menu baru Es Kopi Susu Gula Aren (stok awal 15, tercatat belanja hari ini)
  const baru = await repo.simpanProdukBaruAtauEdit({
    namaProduk: 'Es Kopi Susu Gula Aren',
    kategori: 'Reguler - Lunch',
    vendor: 'DAPUR',
    hargaBeli: 8000,
    hargaJual: 12000,
    isiPaket: 2,
    hargaPaket: 22000,
    stokAwal: 15,
    catatBelanjaHariIni: true
  });
  assert.equal(baru.ok, true);
  assert.match(baru.kode, /^LNC-\d+/);

  // 2. Cegah input menu duplikat dengan nama & vendor yang sama persis
  await assert.rejects(
    () => repo.simpanProdukBaruAtauEdit({
      namaProduk: 'es kopi susu gula aren',
      kategori: 'Reguler - Lunch',
      vendor: 'dapur',
      hargaBeli: 8000,
      hargaJual: 12000
    }),
    /sudah terdaftar/
  );

  // 3. Edit harga jual & stok menu
  await repo.simpanProdukBaruAtauEdit({
    kode: baru.kode,
    namaProduk: 'Es Kopi Susu Gula Aren',
    kategori: 'Reguler - Lunch',
    vendor: 'DAPUR',
    hargaBeli: 8000,
    hargaJual: 13000,
    isiPaket: 2,
    hargaPaket: 24000,
    stokAwal: 20
  });

  let cek = await repo.ambilDataAwal();
  const item = cek.produk.find(p => p.Kode === baru.kode);
  assert.equal(item.Harga_Jual, 13000);
  assert.equal(item.Stok_Saat_Ini, 20);

  // 4. Nonaktifkan / hapus menu dari daftar kasir
  await repo.hapusProduk({ kode: baru.kode });
  cek = await repo.ambilDataAwal();
  assert.equal(cek.produk.find(p => p.Kode === baru.kode), undefined);

  // 5. Jika ditambahkan ulang nanti, otomatis aktif kembali dengan kode yang sama
  const aktifLagi = await repo.simpanProdukBaruAtauEdit({
    namaProduk: 'Es Kopi Susu Gula Aren',
    kategori: 'Reguler - Lunch',
    vendor: 'DAPUR',
    hargaBeli: 8500,
    hargaJual: 13000,
    stokAwal: 10
  });
  assert.equal(aktifLagi.kode, baru.kode);
});

test('SQL D1 Repository: Hapus menu yang sudah pernah terjual tidak mengubah laporan omzet, margin, riwayat pelanggan, & kartu stok, dan bisa dipulihkan', async () => {
  const repo = initDatabase(':memory:');

  // 1. Tambah menu baru ES MATCHA LATTE (HB 8.000, HJ 15.000, stok awal 10)
  const baru = await repo.simpanProdukBaruAtauEdit({
    namaProduk: 'ES MATCHA LATTE',
    kategori: 'Reguler - Lunch',
    vendor: 'DAPUR',
    hargaBeli: 8000,
    hargaJual: 15000,
    stokAwal: 10
  });

  // 2. Jual 3 pcs ke MBA DESTI pada 2026-12-07 via QRIS (Total Rp 45.000, HPP Rp 24.000, Margin Rp 21.000)
  await repo.simpanTransaksi({
    tanggal: '2026-12-07',
    namaPelanggan: 'MBA DESTI',
    items: [{ kode: baru.kode, qty: 3 }],
    metodeBayar: 'QRIS'
  });

  // 3. Ambil snapshot laporan, riwayat pelanggan, dan kartu stok SEBELUM menu dihapus
  const rekapSebelum = await repo.ambilLaporanRekap('2026-12-01', '2026-12-31');
  const pelSebelum = await repo.ambilRiwayatPelanggan('MBA DESTI');
  const kartuSebelum = await repo.ambilKartuStokBulanan('2026-12');

  // 4. Hapus (arsipkan) menu yang sudah pernah terjual tersebut
  const hps = await repo.hapusProduk({ kode: baru.kode });
  assert.equal(hps.ok, true);

  const dataSetelahHapus = await repo.ambilDataAwal();
  assert.equal(dataSetelahHapus.produk.find(p => p.Kode === baru.kode), undefined);
  assert.ok(dataSetelahHapus.produkNonaktif.find(p => p.Kode === baru.kode));

  // 5. Pastikan laporan omzet, HPP, margin, perItem, riwayat pelanggan, & kartu stok tetap utuh
  const rekapSesudah = await repo.ambilLaporanRekap('2026-12-01', '2026-12-31');
  assert.equal(rekapSesudah.ringkasan.totalPenjualan, rekapSebelum.ringkasan.totalPenjualan);
  assert.equal(rekapSesudah.ringkasan.totalHPP, rekapSebelum.ringkasan.totalHPP);
  assert.equal(rekapSesudah.ringkasan.totalMarginKotor, rekapSebelum.ringkasan.totalMarginKotor);
  const itemRekap = rekapSesudah.perItem.find(i => i.namaProduk === 'ES MATCHA LATTE');
  assert.ok(itemRekap);
  assert.equal(itemRekap.qtyTerjual, 3);
  assert.equal(itemRekap.totalOmzet, 45000);

  const pelSesudah = await repo.ambilRiwayatPelanggan('MBA DESTI');
  assert.equal(pelSesudah.totalBelanja, pelSebelum.totalBelanja);
  assert.equal(pelSesudah.jumlahTransaksi, pelSebelum.jumlahTransaksi);

  const kartuSesudah = await repo.ambilKartuStokBulanan('2026-12');
  const barisKartu = kartuSesudah.items.find(i => i.kode === baru.kode);
  assert.ok(barisKartu);
  assert.equal(barisKartu.qtyTerjual, 3);
  assert.equal(barisKartu.aktif, false);
  assert.equal(kartuSesudah.sumber, kartuSebelum.sumber);

  // 6. Pulihkan kembali menu dari arsip
  const pulih = await repo.aktifkanProduk({ kode: baru.kode });
  assert.equal(pulih.ok, true);
  const dataSetelahPulih = await repo.ambilDataAwal();
  assert.ok(dataSetelahPulih.produk.find(p => p.Kode === baru.kode));
  assert.equal(dataSetelahPulih.produkNonaktif.find(p => p.Kode === baru.kode), undefined);
});

test('SQL D1 Repository: Lihat transaksi tanggal sebelumnya & Revisi nota (ubah item, tanggal, pembeli, metode bayar) menjaga stok, piutang, dan laporan tetap akurat', async () => {
  const repo = initDatabase(':memory:');

  // 1. Masuk 20 Aneka Snack (SNK-001) dan jual 3 pcs secara PIUTANG ke MBA DESTI pada 2026-12-06
  await repo.simpanMutasiStok({
    tanggal: '2026-12-06',
    jenisMutasi: 'STOK_MASUK',
    items: [{ kode: 'SNK-001', qty: 20 }]
  });
  const trxAwal = await repo.simpanTransaksi({
    tanggal: '2026-12-06',
    namaPelanggan: 'MBA DESTI',
    items: [{ kode: 'SNK-001', qty: 3 }], // Rp 10.000
    metodeBayar: 'PIUTANG',
    catatan: 'Titipan kemarin'
  });

  // 2. Pastikan bisa dilihat melalui ambilTransaksiPerTanggal & ambilDetailTransaksi
  const listTgl6 = await repo.ambilTransaksiPerTanggal('2026-12-06');
  assert.equal(listTgl6.transaksi.length, 1);
  assert.equal(listTgl6.transaksi[0].ID_Trx, trxAwal.idTrx);
  assert.equal(listTgl6.transaksi[0].Bisa_Revisi, true);
  assert.equal(listTgl6.ringkasan.totalBelanja, 10000);
  assert.equal(listTgl6.ringkasan.totalPiutangBaru, 10000);

  const detailAwal = await repo.ambilDetailTransaksi(trxAwal.idTrx);
  assert.equal(detailAwal.items.length, 1);
  assert.equal(detailAwal.items[0].kode, 'SNK-001');
  assert.equal(detailAwal.items[0].qty, 3);
  assert.equal(detailAwal.items[0].pakaiHargaManual, false);

  // 3. Revisi nota: ubah qty SNK-001 jadi 6 (Rp 20.000), tambah 2 JJN-002 (Rp 4.000) -> Total Rp 24.000,
  //    pindah nama ke PAK AS, pindah metode ke QRIS, & pindah tanggal ke 2026-12-05
  const rev = await repo.revisiTransaksi({
    idTrx: trxAwal.idTrx,
    tanggal: '2026-12-05',
    namaPelanggan: 'PAK AS',
    items: [
      { kode: 'SNK-001', qty: 6 },
      { kode: 'JJN-002', qty: 2 }
    ],
    metodeBayar: 'QRIS',
    catatan: 'Direvisi jadi order Pak As'
  });
  assert.equal(rev.ok, true);
  assert.equal(rev.hasil.totalBelanja, 24000);
  assert.equal(rev.hasil.nominalQRIS, 24000);

  // 4. Verifikasi stok (SNK-001: 20 - 6 = 14; JJN-002: 29 - 2 = 27) & piutang MBA DESTI kembali 0
  const awal = await repo.ambilDataAwal();
  assert.equal(awal.produk.find(p => p.Kode === 'SNK-001').Stok_Saat_Ini, 14);
  assert.equal(awal.produk.find(p => p.Kode === 'JJN-002').Stok_Saat_Ini, 27);
  assert.equal(awal.pelanggan.find(c => c.Nama === 'MBA DESTI').Total_Piutang_Aktif, 0);
  assert.equal(awal.pelanggan.find(c => c.Nama === 'PAK AS').Total_Piutang_Aktif, 0);

  // 5. Verifikasi tampilan riwayat tanggal lama vs tanggal baru & rekap laporan 0 selisih
  const listTgl6Sesudah = await repo.ambilTransaksiPerTanggal('2026-12-06');
  assert.equal(listTgl6Sesudah.transaksi.length, 0);
  const listTgl5 = await repo.ambilTransaksiPerTanggal('2026-12-05');
  assert.equal(listTgl5.transaksi.length, 1);
  assert.equal(listTgl5.transaksi[0].Total_Belanja, 24000);
  assert.equal(listTgl5.transaksi[0].Nominal_QRIS, 24000);

  const rekap = await repo.ambilLaporanRekap('2026-12-01', '2026-12-07');
  assert.equal(rekap.ringkasan.totalPenjualan, 24000);
  assert.equal(rekap.ringkasan.totalQRIS, 24000);
  assert.equal(rekap.ringkasan.selisihRekonsiliasi, 0);

  // 6. Pastikan nota piutang yang sudah dicicil/lunas menolak revisi otomatis
  const trxHutang = await repo.simpanTransaksi({
    tanggal: '2026-12-06',
    namaPelanggan: 'MBA DESTI',
    items: [{ kode: 'SNK-001', qty: 3 }],
    metodeBayar: 'PIUTANG'
  });
  await repo.lunasiPiutang({
    tanggal: '2026-12-07',
    namaPelanggan: 'MBA DESTI',
    nominalBayar: 10000,
    metode: 'QRIS'
  });
  await assert.rejects(
    () => repo.revisiTransaksi({
      idTrx: trxHutang.idTrx,
      tanggal: '2026-12-06',
      namaPelanggan: 'MBA DESTI',
      items: [{ kode: 'SNK-001', qty: 3 }],
      metodeBayar: 'QRIS'
    }),
    /sudah pernah dicicil\/dilunasi/
  );
});

test('SQL D1 Repository: Auto-reset ganti hari mengosongkan menu harian/konsinyasi/meeting tanpa menyentuh Jajanan, Es Krim & Bahan Operasional', async () => {
  const repo = initDatabase(':memory:');
  await repo.ambilDataAwal(); // Inisialisasi tanggal hari ini

  // Tambah menu harian hari ini (stok 8)
  const ayam = await repo.simpanProdukBaruAtauEdit({
    namaProduk: 'AYAM BAKAR MADU',
    kategori: 'Reguler - Lunch',
    vendor: 'SYIFA',
    hargaBeli: 15000,
    hargaJual: 19000,
    stokAwal: 8,
    catatBelanjaHariIni: true
  });

  // Simulasikan pergantian hari keesokan harinya
  const hasilReset = await repo.pastikanResetHarianOtomatis('2099-01-01');
  assert.equal(hasilReset.reset, true);

  const besok = await repo.ambilDataAwal();
  // Semua menu HARIAN / KONSINYASI otomatis kosong dari daftar aktif
  const harianAktif = besok.produk.filter(p => ['HARIAN', 'KONSINYASI'].includes(p.Tipe_Stok));
  assert.equal(harianAktif.length, 0);
  assert.equal(besok.produk.find(p => p.Kode === ayam.kode), undefined);

  // Menu PESANAN (Meeting / Order Box) TETAP AKTIF & bisa langsung dijual walau stok 0!
  const pesananAktif = besok.produk.filter(p => p.Tipe_Stok === 'PESANAN');
  assert.ok(pesananAktif.length > 0);
  const trxOrder = await repo.simpanTransaksi({
    tanggal: '2099-01-01',
    namaPelanggan: 'OWL',
    items: [{ kode: pesananAktif[0].Kode, qty: 10 }],
    metodeBayar: 'PIUTANG'
  });
  assert.equal(trxOrder.ok, true);
  assert.equal(trxOrder.hasil.totalBelanja, pesananAktif[0].Harga_Jual * 10);

  // Barang non-harian (Jajanan, Es Krim, Bahan Operasional) TETAP UTUH!
  const momogi = besok.produk.find(p => p.Kode === 'JJN-002');
  assert.ok(momogi);
  assert.equal(momogi.Stok_Saat_Ini, 29);
  assert.ok(besok.produk.some(p => p.Kategori === 'Persediaan - Ice Cream'));
  assert.ok(besok.produk.some(p => p.Tipe_Stok === 'OPERASIONAL'));

  // Besok Sifa bisa langsung input ulang menu dengan nama sama & stok baru tercatat normal
  const ayamBesok = await repo.simpanProdukBaruAtauEdit({
    namaProduk: 'AYAM BAKAR MADU',
    kategori: 'Reguler - Lunch',
    vendor: 'SYIFA',
    hargaBeli: 15000,
    hargaJual: 19000,
    stokAwal: 12,
    catatBelanjaHariIni: true
  });
  assert.equal(ayamBesok.kode, ayam.kode);
  const cekBesok = await repo.ambilDataAwal();
  assert.equal(cekBesok.produk.find(p => p.Kode === ayam.kode).Stok_Saat_Ini, 12);
});

test('SQL D1 Repository: Bayar hutang pakai QRIS di hari kemudian tercatat di QRIS tanggal bayar (sesuai BRI Merchant) & histori hari lama tetap utuh', async () => {
  const repo = initDatabase(':memory:');

  await repo.simpanMutasiStok({
    tanggal: '2026-12-03',
    jenisMutasi: 'STOK_MASUK',
    items: [{ kode: 'SNK-001', qty: 10 }]
  });

  // 1. Tgl 3 Des: MBA DESTI beli 6 Aneka Snack (Rp 20.000) secara PIUTANG
  await repo.simpanTransaksi({
    tanggal: '2026-12-03',
    namaPelanggan: 'MBA DESTI',
    items: [{ kode: 'SNK-001', qty: 6 }],
    metodeBayar: 'PIUTANG'
  });

  // 2. Tgl 5 Des (2 hari kemudian): MBA DESTI cicil bayar Rp 10.000 via QRIS
  await repo.lunasiPiutang({
    tanggal: '2026-12-05',
    namaPelanggan: 'MBA DESTI',
    nominalBayar: 10000,
    metode: 'QRIS'
  });

  // Pastikan tgl 5 Des tercatat pemasukan QRIS Rp 10.000 sesuai tanggal transfer BRI Merchant
  const tgl5 = await repo.ambilTransaksiPerTanggal('2026-12-05');
  assert.equal(tgl5.ringkasan.totalQRIS, 10000);
  assert.equal(tgl5.transaksi.length, 1);
  assert.equal(tgl5.transaksi[0].Bayar_Piutang_Lama, 10000);

  // Pastikan histori tgl 3 Des TIDAK berubah mundur
  let tgl3 = await repo.ambilTransaksiPerTanggal('2026-12-03');
  assert.equal(tgl3.ringkasan.totalPiutangBaru, 20000);
  assert.equal(tgl3.ringkasan.totalQRIS, 0);

  // 3. Tgl 6 Des: MBA DESTI lunasi sisa Rp 10.000 via QRIS
  await repo.lunasiPiutang({
    tanggal: '2026-12-06',
    namaPelanggan: 'MBA DESTI',
    nominalBayar: 10000,
    metode: 'QRIS'
  });

  const tgl6 = await repo.ambilTransaksiPerTanggal('2026-12-06');
  assert.equal(tgl6.ringkasan.totalQRIS, 10000);
  assert.equal(tgl6.transaksi[0].Bayar_Piutang_Lama, 10000);

  // Histori tgl 3 Des tetap utuh, dan piutang MBA DESTI sudah lunas
  tgl3 = await repo.ambilTransaksiPerTanggal('2026-12-03');
  assert.equal(tgl3.ringkasan.totalPiutangBaru, 20000);
  assert.equal(tgl3.ringkasan.totalQRIS, 0);
  const awal = await repo.ambilDataAwal();
  assert.equal(awal.piutangAktif.filter(p => p.Nama_Pelanggan === 'MBA DESTI').length, 0);

  // Rekap keseluruhan tetap 0 selisih
  const rekap = await repo.ambilLaporanRekap('2026-12-01', '2026-12-07');
  assert.equal(rekap.ringkasan.totalPenjualan, 20000);
  assert.equal(rekap.ringkasan.totalQRIS, 20000);
  assert.equal(rekap.ringkasan.totalPiutangBaru, 20000);
  assert.equal(rekap.ringkasan.selisihRekonsiliasi, 0);
});

test('SQL D1 Repository: Live Presence & Activity Log mencatat pengguna online, posisi kursor, aktivitas, & keluar sesi', async () => {
  const repo = initDatabase(':memory:');

  await repo.heartbeatPresence({
    sessionId: 'SES-SIFA-1',
    username: 'sifa',
    displayName: 'Sifa (Pengelola)',
    role: 'PENGELOLA',
    halaman: 'Kasir',
    aktivitas: 'Menyiapkan nota MBA DESTI · 2 item',
    cursorX: 42.5,
    cursorY: 61.2
  });
  await repo.catatAktivitas({
    username: 'sifa',
    displayName: 'Sifa (Pengelola)',
    role: 'PENGELOLA',
    aksi: 'simpanTransaksi',
    ringkasan: 'Simpan nota MBA DESTI (QRIS)'
  });

  const adminView = await repo.heartbeatPresence({
    sessionId: 'SES-ADMIN-1',
    username: 'admin',
    displayName: 'Admin',
    role: 'ADMIN',
    halaman: 'Kasir',
    aktivitas: 'Standby di layar Kasir',
    cursorX: 10,
    cursorY: 20
  });

  assert.equal(adminView.onlineUsers.length, 2);
  const sifaOnline = adminView.onlineUsers.find(u => u.username === 'sifa');
  assert.ok(sifaOnline);
  assert.equal(sifaOnline.aktivitas, 'Menyiapkan nota MBA DESTI · 2 item');
  assert.equal(sifaOnline.cursorX, 42.5);
  assert.equal(adminView.recentLogs.length, 1);
  assert.equal(adminView.recentLogs[0].ringkasan, 'Simpan nota MBA DESTI (QRIS)');

  // Mode cursorOnly super cepat: update koordinat tanpa query log
  const fastPing = await repo.heartbeatPresence({
    sessionId: 'SES-SIFA-1',
    username: 'sifa',
    displayName: 'Sifa (Pengelola)',
    role: 'PENGELOLA',
    halaman: 'Kasir',
    aktivitas: 'Menyiapkan nota MBA DESTI · 2 item',
    cursorX: 55.2,
    cursorY: 70.8,
    cursorOnly: true
  });
  assert.equal(fastPing.cursorOnly, true);
  assert.equal(fastPing.onlineUsers.find(u => u.username === 'sifa').cursorX, 55.2);

  // Riwayat Penggunaan Fitur lengkap & filter per pengguna
  const riwayatSifa = await repo.ambilRiwayatAktivitas({ username: 'sifa', limit: 50 });
  assert.equal(riwayatSifa.logs.length, 1);
  assert.equal(riwayatSifa.logs[0].aksi, 'simpanTransaksi');
  assert.equal(riwayatSifa.users.length, 1);

  // Sifa keluar -> otomatis hilang dari daftar online
  await repo.keluarPresence('SES-SIFA-1');
  const afterLeave = await repo.heartbeatPresence({
    sessionId: 'SES-ADMIN-1',
    username: 'admin',
    displayName: 'Admin',
    role: 'ADMIN',
    halaman: 'Kasir',
    aktivitas: 'Standby'
  });
  assert.equal(afterLeave.onlineUsers.length, 1);
});

test('SQL D1 Repository: Auto-Combo Indomie + Telor jadi Rp12.000 sambil tetap potong stok keduanya, & Jus stok 0 tetap bisa dijual', async () => {
  const repo = initDatabase(':memory:');
  const awal = await repo.ambilDataAwal();
  const mie = awal.produk.find(p => p.Kode === 'JJN-037'); // INDOMIE GORENG BIASA (8k)
  const telor = awal.produk.find(p => p.Kode === 'JJN-062'); // TELOR NEW (5k)
  const jus = awal.produk.find(p => /^JUS\s/i.test(p.Nama_Produk));
  assert.ok(mie && telor && jus);

  // Pastikan stok Indomie & Telor > 0, dan stok Jus 0
  const stokMieAwal = mie.Stok_Saat_Ini;
  const stokTelorAwal = telor.Stok_Saat_Ini;

  const trxCombo = await repo.simpanTransaksi({
    tanggal: '2026-12-08',
    namaPelanggan: 'MBA DESTI',
    items: [
      { kode: mie.Kode, qty: 1 },
      { kode: telor.Kode, qty: 1 }
    ],
    metodeBayar: 'QRIS'
  });

  // 8.000 + 5.000 - 1.000 (combo) = 12.000!
  assert.equal(trxCombo.hasil.subtotalBelanja, 13000);
  assert.equal(trxCombo.hasil.diskonPotongan, 1000);
  assert.equal(trxCombo.hasil.totalBelanja, 12000);
  assert.equal(trxCombo.hasil.nominalQRIS, 12000);

  // Stok Indomie & Telor keduanya otomatis berkurang 1!
  const sesudah = await repo.ambilDataAwal();
  assert.equal(sesudah.produk.find(p => p.Kode === mie.Kode).Stok_Saat_Ini, stokMieAwal - 1);
  assert.equal(sesudah.produk.find(p => p.Kode === telor.Kode).Stok_Saat_Ini, stokTelorAwal - 1);

  // Jus dengan stok 0 tetap bisa dijual tanpa error!
  const trxJus = await repo.simpanTransaksi({
    tanggal: '2026-12-08',
    namaPelanggan: 'MBA DESTI',
    items: [{ kode: jus.Kode, qty: 1 }],
    metodeBayar: 'QRIS'
  });
  assert.equal(trxJus.ok, true);
  assert.equal(trxJus.hasil.totalBelanja, jus.Harga_Jual);

  // Mie instan lain (misal MIE SEDAPP GORENG BIASA stok 0) + Telor juga otomatis jadi 12k & tidak kena blokir stok 0!
  const mieSedap = awal.produk.find(p => p.Kode === 'JJN-038');
  assert.ok(mieSedap);
  const trxMieSedapCombo = await repo.simpanTransaksi({
    tanggal: '2026-12-08',
    namaPelanggan: 'MBA DESTI',
    items: [
      { kode: mieSedap.Kode, qty: 1 },
      { kode: telor.Kode, qty: 1 }
    ],
    metodeBayar: 'QRIS'
  });
  assert.equal(trxMieSedapCombo.hasil.totalBelanja, 12000);
  assert.equal(trxMieSedapCombo.hasil.diskonPotongan, 1000);
});

test('SQL D1 Repository: Batal nota yang sekalian bayar hutang lama otomatis mengembalikan hutang lama ke BELUM_LUNAS', async () => {
  const repo = initDatabase(':memory:');
  // 1. Tanggal 7 Des: MBA CIA berhutang 24.000
  const trxKemarin = await repo.simpanTransaksi({
    tanggal: '2026-12-07',
    namaPelanggan: 'MBA CIA',
    items: [{ kode: 'JJN-037', qty: 3 }], // 3 x 8.000 = 24.000
    metodeBayar: 'PIUTANG'
  });
  assert.equal(trxKemarin.hasil.masukPiutangBaru, 24000);

  // 2. Tanggal 8 Des: MBA CIA belanja 8.000 + sekalian bayar hutang kemarin 24.000
  const trxHariIni = await repo.simpanTransaksi({
    tanggal: '2026-12-08',
    namaPelanggan: 'MBA CIA',
    items: [{ kode: 'JJN-037', qty: 1 }],
    bayarPiutangLama: 24000,
    metodeBayar: 'QRIS'
  });
  let state = await repo.ambilDataAwal();
  assert.equal(state.piutangAktif.filter(p => p.Nama_Pelanggan === 'MBA CIA').length, 0);

  // 3. Nota tanggal 8 Des dibatalkan -> hutang tanggal 7 Des harus balik BELUM_LUNAS 24.000!
  await repo.batalkanTransaksi(trxHariIni.idTrx, 'Salah input');
  state = await repo.ambilDataAwal();
  const ptgCia = state.piutangAktif.find(p => p.Nama_Pelanggan === 'MBA CIA');
  assert.ok(ptgCia);
  assert.equal(ptgCia.Sisa_Piutang, 24000);

  const rekap7 = await repo.ambilLaporanRekap('2026-12-07', '2026-12-07');
  assert.equal(rekap7.ringkasan.totalQRIS, 0);
  assert.equal(rekap7.ringkasan.totalPiutangBaru, 24000);
  assert.equal(rekap7.ringkasan.selisihRekonsiliasi, 0);
});

test('SQL D1 Repository: Order Meeting Besar mendukung Mode Paket/Pax dan Mode Charge per Kategori dengan 0 selisih', async () => {
  const repo = initDatabase(':memory:');

  // 1. Mode PAKET_PAX: OWL 14 pax × Rp115.000 = Rp1.610.000, modal 3 vendor = Rp1.192.500
  const mtgPaket = await repo.simpanOrderMeetingBesar({
    tanggal: '2026-12-09',
    namaPelanggan: 'OWL',
    kategori: 'Meeting - OWL',
    modeTagihan: 'PAKET_PAX',
    jumlahPax: 14,
    tarifPerPax: 115000,
    catatanEvent: 'Full Board',
    items: [
      { jenis: 'MAKANAN', vendor: 'KALEYO', namaItem: 'NASI BEBEK', qty: 11, totalModal: 594000 },
      { jenis: 'MINUMAN', vendor: 'KOPI TUKU', namaItem: 'KOPI SUSU', qty: 14, totalModal: 388500 },
      { jenis: 'SNACK', vendor: 'BU MEY', namaItem: 'SNACK BOX', qty: 14, totalModal: 210000 }
    ]
  });
  assert.equal(mtgPaket.ok, true);
  assert.equal(mtgPaket.totalTagihan, 1610000);
  assert.equal(mtgPaket.totalModal, 1192500);
  assert.equal(mtgPaket.margin, 417500);

  // 2. Mode CHARGE_KATEGORI: Makanan +15k/item, Minuman +20k/item, Ongkir +0
  const mtgCharge = await repo.simpanOrderMeetingBesar({
    tanggal: '2026-12-09',
    namaPelanggan: 'MEETING TRAINING',
    kategori: 'Meeting - Training',
    modeTagihan: 'CHARGE_KATEGORI',
    jumlahPax: 10,
    items: [
      { jenis: 'MAKANAN', vendor: 'HOKBEN', namaItem: 'PAKET D', qty: 10, totalModal: 500000, chargePerItem: 15000 },
      { jenis: 'MINUMAN', vendor: 'KOPI TUKU', namaItem: 'KST', qty: 10, totalModal: 270000, chargePerItem: 20000 },
      { jenis: 'LAINNYA', vendor: 'ONGKIR', namaItem: 'GOSEND', qty: 1, totalModal: 20000, chargePerItem: 0 }
    ]
  });
  assert.equal(mtgCharge.ok, true);
  assert.equal(mtgCharge.totalModal, 790000);
  assert.equal(mtgCharge.totalTagihan, 1140000); // 790k + 150k + 200k
  assert.equal(mtgCharge.margin, 350000);

  // Pastikan keduanya masuk Piutang Departemen & Rekap Harian 0 selisih
  const rekap = await repo.ambilLaporanRekap('2026-12-09', '2026-12-09');
  assert.equal(rekap.ringkasan.totalPenjualan, 2750000);
  assert.equal(rekap.ringkasan.totalHPP, 1982500);
  assert.equal(rekap.ringkasan.totalMarginKotor, 767500);
  assert.equal(rekap.ringkasan.totalPiutangBaru, 2750000);
  assert.equal(rekap.ringkasan.totalQRIS, 0);
  assert.equal(rekap.ringkasan.selisihRekonsiliasi, 0);

  // Pastikan ambilDaftarMeeting mengembalikan kedua order meeting beserta status piutangnya
  const listMtg = await repo.ambilDaftarMeeting();
  assert.equal(listMtg.daftar.length, 2);
  assert.equal(listMtg.ringkasan.totalTagihan, 2750000);
  assert.equal(listMtg.ringkasan.belumLunas, 2750000);
});

test('SQL D1 Repository: Edit belanja LPJ mengubah total UM & stok masuk kasir tidak ikut terhitung', async () => {
  const repo = initDatabase(':memory:');
  await repo.simpanUangMuka({ judulUm: 'UM Test', tglMulai: '2026-12-14', tglSelesai: '2026-12-18', nominalUm: 1000000 });
  // Stok masuk kasir harian (bukan belanja LPJ) tidak boleh masuk realisasi
  await repo.simpanMutasiStok({ tanggal: '2026-12-15', jenisMutasi: 'STOK_MASUK', items: [{ kode: 'SNK-001', qty: 10 }] });
  const { idLog } = await repo.tambahBelanjaUM({ tanggal: '2026-12-15', namaProduk: 'Tuku', qty: 12, hargaBeli: 26750 });

  let um = (await repo.ambilDaftarUangMuka())[0];
  assert.equal(um.realisasiBelanja, 321000);
  assert.equal(um.jumlahItemBelanja, 1);

  await repo.editBelanjaUM({ idLog, tanggal: '2026-12-16', namaProduk: 'Tuku', qty: 10, hargaBeli: 30000 });
  um = (await repo.ambilDaftarUangMuka())[0];
  assert.equal(um.realisasiBelanja, 300000);
  assert.equal(um.rincianBelanja[0].tanggal, '2026-12-16');
  assert.equal(um.selisihUm, 700000);

  await assert.rejects(() => repo.editBelanjaUM({ idLog, tanggal: '2026-12-16', namaProduk: 'Tuku', qty: 1, hargaBeli: 0 }), /Harga satuan/);
});

test('SQL D1 Repository: Revisi nota ber-diskon membagi diskon ke item (SUM rincian = total belanja, tanpa selisih Rp1.000)', async () => {
  const repo = initDatabase(':memory:');
  await repo.simpanMutasiStok({ tanggal: '2026-12-18', jenisMutasi: 'STOK_MASUK', items: [{ kode: 'SNK-001', qty: 20 }, { kode: 'JJN-002', qty: 20 }] });
  const trx = await repo.simpanTransaksi({ tanggal: '2026-12-18', namaPelanggan: 'MBA TYA', items: [{ kode: 'SNK-001', qty: 3 }], metodeBayar: 'QRIS' });
  const rev = await repo.revisiTransaksi({
    idTrx: trx.idTrx, tanggal: '2026-12-18', namaPelanggan: 'MBA TYA',
    items: [{ kode: 'SNK-001', qty: 6 }, { kode: 'JJN-002', qty: 2 }],
    diskonPotongan: 1000, metodeBayar: 'QRIS'
  });
  const detail = await repo.ambilDetailTransaksi(trx.idTrx);
  const sumDetail = detail.items.reduce((s, i) => s + i.subtotalJual, 0);
  assert.equal(sumDetail, rev.hasil.totalBelanja);
});
