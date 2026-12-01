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
  assert.equal(daftarUm[0].realisasiBelanja, 550000);
  assert.equal(daftarUm[0].selisihUm, -50000); // Kekurangan UM Rp 50.000 (Reimburse)
  assert.equal(daftarUm[0].statusSelisih, 'KEKURANGAN_UM');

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
