/**
 * Modul Logika Bisnis Inti - Sistem Kasir, Stok & Rekap MIG Cafe
 * Dirancang universal agar berjalan identik di Google Apps Script maupun Node.js (Unit Test & Preview Lokal).
 */

/**
 * Menghitung subtotal jual, HPP, dan margin untuk 1 baris item keranjang.
 * Mendukung aturan harga paket (contoh: 3 pcs = Rp10.000 tanpa angka desimal keriting).
 *
 * @param {Object} produk - Objek produk dari Master_Produk
 * @param {number} qty - Jumlah barang yang dibeli
 * @param {number|null} [hargaManual=null] - Harga satuan manual (misal harga Sale sore)
 * @returns {Object} Rincian kalkulasi baris item
 */
function hitungSubtotalItem(produk, qty, hargaManual, subtotalManual) {
  const jumlah = Math.max(0, Math.floor(Number(qty) || 0));
  if (jumlah === 0) {
    return {
      qty: 0,
      hargaBeliSatuan: 0,
      subtotalHPP: 0,
      hargaJualEfektif: 0,
      subtotalJual: 0,
      marginItem: 0,
      pakaiPaket: false,
      keteranganPaket: ''
    };
  }

  const hargaBeli = Math.round(Number(produk.Harga_Beli ?? produk.hargaBeli ?? 0));
  const hargaJualNormal = Math.round(Number(produk.Harga_Jual ?? produk.hargaJual ?? 0));
  const isiPaket = Math.floor(Number(produk.Isi_Paket ?? produk.isiPaket ?? 0));
  const hargaPaket = Math.round(Number(produk.Harga_Paket ?? produk.hargaPaket ?? 0));

  let subtotalJual = 0;
  let pakaiPaket = false;
  let keteranganPaket = '';

  if (subtotalManual !== undefined && subtotalManual !== null && subtotalManual !== '') {
    // Jika kasir/revisi mengisi total subtotal bulat secara langsung (misal 13 pcs = Rp20.000 persis)
    subtotalJual = Math.max(0, Math.round(Number(subtotalManual)));
    keteranganPaket = `Total khusus Rp${subtotalJual.toLocaleString('id-ID')}`;
  } else if (hargaManual !== undefined && hargaManual !== null && hargaManual !== '') {
    // Jika kasir mengisi harga manual (contoh: diskon SALE sore Rp2.500)
    const manual = Math.max(0, Math.round(Number(hargaManual)));
    subtotalJual = jumlah * manual;
    keteranganPaket = manual !== hargaJualNormal ? `Harga khusus Rp${manual.toLocaleString('id-ID')}` : '';
  } else if (isiPaket > 1 && hargaPaket > 0 && jumlah >= isiPaket) {
    // Hitung kombinasi paket + sisa satuan (contoh: beli 4 snack -> 1 paket Rp10.000 + 1 satuan Rp3.500 = Rp13.500)
    const jmlPaket = Math.floor(jumlah / isiPaket);
    const sisaSatuan = jumlah % isiPaket;
    subtotalJual = (jmlPaket * hargaPaket) + (sisaSatuan * hargaJualNormal);
    pakaiPaket = true;
    keteranganPaket = sisaSatuan > 0
      ? `${jmlPaket} pkt (${isiPaket} pcs) + ${sisaSatuan} pcs`
      : `${jmlPaket} pkt @Rp${hargaPaket.toLocaleString('id-ID')}`;
  } else {
    subtotalJual = jumlah * hargaJualNormal;
  }

  const subtotalHPP = jumlah * hargaBeli;
  const hargaJualEfektif = Math.round(subtotalJual / jumlah);

  return {
    qty: jumlah,
    hargaBeliSatuan: hargaBeli,
    subtotalHPP,
    hargaJualEfektif,
    subtotalJual,
    marginItem: subtotalJual - subtotalHPP,
    pakaiPaket,
    keteranganPaket
  };
}

/**
 * Menghitung pembayaran transaksi kasir dan memastikan persamaan akuntansi seimbang (Selisih = 0).
 * Mendukung:
 * - Pembayaran QRIS murni, Tunai, Piutang/Kasbon, atau potong Saldo Deposit
 * - Bayar belanja hari ini SEKALIGUS melunasi piutang kemarin dalam 1x transfer QRIS
 * - Kelebihan transfer otomatis masuk ke Saldo Deposit pelanggan
 *
 * @param {Object} params - Parameter checkout transaksi
 * @returns {Object} Hasil kalkulasi lengkap dan validasi rekonsiliasi
 */
/**
 * Menghitung potongan otomatis Paket Combo semua Mie (Rp8.000) + Telor (Rp5.000) = Rp12.000 (hemat Rp1.000/pasang).
 * Berlaku untuk Indomie Goreng, Indomie Kuah Soto/Ayam Bawang, Mie Sedaap Goreng/Kari Ayam, dll (harga 8k).
 * Stok masing-masing item tetap berkurang akurat karena item tetap tercatat terpisah di nota.
 */
function hitungDiskonComboIndomieTelor(detailItems) {
  let qtyMie = 0;
  let qtyTelor = 0;
  for (const d of (detailItems || [])) {
    const nama = String(d.namaProduk || '').toUpperCase();
    const qty = Math.max(0, Number(d.qty) || 0);
    const hj = Math.round(Number(d.hargaJualEfektif) || 0);
    const isMie8k = (nama.includes('INDOMIE') || nama.includes('MIE'))
      && !nama.includes('BUMBU')
      && !nama.includes('JUMBO')
      && hj === 8000;
    if (isMie8k) {
      qtyMie += qty;
    } else if ((nama.includes('TELOR') || nama.includes('TELUR')) && hj === 5000) {
      qtyTelor += qty;
    }
  }
  const pasang = Math.min(qtyMie, qtyTelor);
  return { pasang, diskonCombo: pasang * 1000 };
}

function hitungPembayaranTransaksi(params) {
  const items = Array.isArray(params.items) ? params.items : [];
  if (items.length === 0 && !(Number(params.bayarPiutangLama) > 0)) {
    throw new Error('Keranjang belanja kosong dan tidak ada pembayaran piutang.');
  }

  let subtotalBelanja = 0;
  let totalHPP = 0;
  const detailItems = [];
  const ringkasanTeks = [];

  for (const item of items) {
    if (!item.produk) continue;
    const hitungan = hitungSubtotalItem(item.produk, item.qty, item.hargaManual, item.subtotalManual);
    if (hitungan.qty <= 0) continue;

    const namaProduk = String(item.produk.Nama_Produk || item.produk.namaProduk || 'ITEM');
    subtotalBelanja += hitungan.subtotalJual;
    totalHPP += hitungan.subtotalHPP;

    detailItems.push({
      kodeProduk: String(item.produk.Kode || item.produk.kode || ''),
      namaProduk,
      kategori: String(item.produk.Kategori || item.produk.kategori || 'Persediaan - Jajanan'),
      vendor: String(item.produk.Vendor || item.produk.vendor || '-'),
      qty: hitungan.qty,
      hargaBeliSatuan: hitungan.hargaBeliSatuan,
      subtotalHPP: hitungan.subtotalHPP,
      hargaJualEfektif: hitungan.hargaJualEfektif,
      subtotalJual: hitungan.subtotalJual,
      catatanItem: [hitungan.keteranganPaket, item.catatan || ''].filter(Boolean).join(' | ')
    });

    ringkasanTeks.push(`${namaProduk} (${hitungan.qty})`);
  }

  const combo = hitungDiskonComboIndomieTelor(detailItems);
  const diskonManual = Math.max(0, Math.round(Number(params.diskonPotongan) || 0));
  const diskonPotongan = Math.min(subtotalBelanja, diskonManual + combo.diskonCombo);
  const totalBelanja = subtotalBelanja - diskonPotongan;
  const bayarPiutangLama = Math.max(0, Math.round(Number(params.bayarPiutangLama) || 0));
  const totalTagihan = totalBelanja + bayarPiutangLama;

  const metodeBayar = String(params.metodeBayar || 'QRIS').toUpperCase();
  const saldoDepositTersedia = Math.max(0, Math.round(Number(params.saldoDepositTersedia) || 0));

  let nominalQRIS = 0;
  let nominalTunai = 0;
  let pakaiDeposit = 0;
  let masukPiutangBaru = 0;
  let kelebihanKeDeposit = 0;

  if (metodeBayar === 'QRIS') {
    const inputQRIS = params.nominalQRIS !== undefined && params.nominalQRIS !== '' && params.nominalQRIS !== null
      ? Math.max(0, Math.round(Number(params.nominalQRIS)))
      : totalTagihan;
    nominalQRIS = inputQRIS;
    if (nominalQRIS > totalTagihan) {
      kelebihanKeDeposit = nominalQRIS - totalTagihan;
    } else if (nominalQRIS < totalTagihan) {
      masukPiutangBaru = totalTagihan - nominalQRIS;
    }
  } else if (metodeBayar === 'TUNAI') {
    const inputTunai = params.nominalTunai !== undefined && params.nominalTunai !== '' && params.nominalTunai !== null
      ? Math.max(0, Math.round(Number(params.nominalTunai)))
      : totalTagihan;
    // Untuk tunai, kembalian diberikan tunai kecuali diminta simpan ke deposit
    if (inputTunai > totalTagihan && params.simpanKembalianKeDeposit) {
      nominalTunai = inputTunai;
      kelebihanKeDeposit = inputTunai - totalTagihan;
    } else if (inputTunai >= totalTagihan) {
      nominalTunai = totalTagihan;
    } else {
      nominalTunai = inputTunai;
      masukPiutangBaru = totalTagihan - inputTunai;
    }
  } else if (metodeBayar === 'PIUTANG') {
    if (bayarPiutangLama > 0) {
      throw new Error('Tidak bisa memilih metode Piutang penuh sambil membayar piutang lama.');
    }
    masukPiutangBaru = totalTagihan;
  } else if (metodeBayar === 'DEPOSIT') {
    pakaiDeposit = Math.min(saldoDepositTersedia, totalTagihan);
    if (pakaiDeposit < totalTagihan) {
      // Sisa tagihan otomatis lari ke QRIS jika diisi, atau ke Piutang Baru
      const sisa = totalTagihan - pakaiDeposit;
      const tambahanQRIS = Math.max(0, Math.round(Number(params.nominalQRIS) || 0));
      if (tambahanQRIS >= sisa) {
        nominalQRIS = tambahanQRIS;
        kelebihanKeDeposit = tambahanQRIS - sisa;
      } else {
        nominalQRIS = tambahanQRIS;
        masukPiutangBaru = sisa - tambahanQRIS;
      }
    }
  } else if (metodeBayar === 'CAMPURAN') {
    pakaiDeposit = Math.min(saldoDepositTersedia, Math.max(0, Math.round(Number(params.pakaiDeposit) || 0)));
    nominalQRIS = Math.max(0, Math.round(Number(params.nominalQRIS) || 0));
    nominalTunai = Math.max(0, Math.round(Number(params.nominalTunai) || 0));
    const totalMasuk = pakaiDeposit + nominalQRIS + nominalTunai;
    if (totalMasuk > totalTagihan) {
      kelebihanKeDeposit = totalMasuk - totalTagihan;
    } else if (totalMasuk < totalTagihan) {
      masukPiutangBaru = totalTagihan - totalMasuk;
    }
  } else {
    throw new Error(`Metode pembayaran tidak dikenal: ${metodeBayar}`);
  }

  // Cek keseimbangan akuntansi mutlak:
  // Uang/Piutang Masuk (QRIS + Tunai + Pakai Deposit + Piutang Baru) == Alokasi (Belanja + Bayar Piutang Lama + Kelebihan Deposit)
  const sisiMasuk = nominalQRIS + nominalTunai + pakaiDeposit + masukPiutangBaru;
  const sisiAlokasi = totalBelanja + bayarPiutangLama + kelebihanKeDeposit;
  const selisih = sisiMasuk - sisiAlokasi;

  if (bayarPiutangLama > 0) {
    ringkasanTeks.push(`BAYAR PIUTANG Rp${bayarPiutangLama.toLocaleString('id-ID')}`);
  }

  // Tentukan label metode aktual bila ada kombinasi
  let labelMetode = metodeBayar;
  const komponenAktif = [
    nominalQRIS > 0 ? 'QRIS' : null,
    nominalTunai > 0 ? 'TUNAI' : null,
    pakaiDeposit > 0 ? 'DEPOSIT' : null,
    masukPiutangBaru > 0 ? 'PIUTANG' : null
  ].filter(Boolean);
  if (komponenAktif.length > 1) {
    labelMetode = 'CAMPURAN';
  } else if (komponenAktif.length === 1) {
    labelMetode = komponenAktif[0];
  }

  return {
    rincianRingkas: ringkasanTeks.join(', '),
    subtotalBelanja,
    diskonPotongan,
    totalBelanja,
    bayarPiutangLama,
    totalTagihan,
    metodeBayar: labelMetode,
    nominalQRIS,
    nominalTunai,
    pakaiDeposit,
    masukPiutangBaru,
    kelebihanKeDeposit,
    totalHPP,
    margin: totalBelanja - totalHPP,
    selisih,
    detailItems
  };
}

/**
 * Mengalokasikan pembayaran piutang ke daftar piutang pelanggan secara FIFO (tagihan terlama lunas duluan)
 * atau ke satu ID piutang spesifik.
 *
 * @param {Array<Object>} daftarPiutang - Array record piutang
 * @param {string} namaPelanggan - Nama pelanggan
 * @param {number} nominalBayar - Jumlah uang pelunasan
 * @param {string} tanggalLunas - Tanggal pelunasan (YYYY-MM-DD)
 * @param {string} metode - Metode pelunasan (QRIS / TUNAI / DEPOSIT)
 * @param {string} [targetIdPiutang] - Opsional: ID piutang spesifik yang ingin dilunasi lebih dulu
 * @returns {Object} Hasil alokasi { totalTerbayar, sisaLebihBayar, piutangDiupdate }
 */
function alokasiPelunasanPiutang(daftarPiutang, namaPelanggan, nominalBayar, tanggalLunas, metode, targetIdPiutang) {
  let sisaUang = Math.max(0, Math.round(Number(nominalBayar) || 0));
  const targetNama = String(namaPelanggan || '').trim().toUpperCase();
  const kandidat = daftarPiutang
    .filter(p => String(p.Nama_Pelanggan || '').trim().toUpperCase() === targetNama && String(p.Status || '') !== 'LUNAS' && Number(p.Sisa_Piutang) > 0)
    .sort((a, b) => {
      if (targetIdPiutang) {
        if (a.ID_Piutang === targetIdPiutang) return -1;
        if (b.ID_Piutang === targetIdPiutang) return 1;
      }
      return String(a.Tgl_Beli || '').localeCompare(String(b.Tgl_Beli || ''));
    });

  const piutangDiupdate = [];
  let totalTerbayar = 0;

  for (const item of kandidat) {
    if (sisaUang <= 0) break;
    const sisaTagihan = Math.round(Number(item.Sisa_Piutang) || 0);
    const potong = Math.min(sisaTagihan, sisaUang);
    const terbayarBaru = Math.round(Number(item.Nominal_Terbayar) || 0) + potong;
    const sisaBaru = sisaTagihan - potong;

    piutangDiupdate.push({
      ...item,
      Nominal_Terbayar: terbayarBaru,
      Sisa_Piutang: sisaBaru,
      Status: sisaBaru === 0 ? 'LUNAS' : 'BELUM_LUNAS',
      Tgl_Lunas: sisaBaru === 0 ? tanggalLunas : (item.Tgl_Lunas || ''),
      Metode_Pelunasan: metode || 'QRIS'
    });

    sisaUang -= potong;
    totalTerbayar += potong;
  }

  return {
    totalTerbayar,
    sisaLebihBayar: sisaUang,
    piutangDiupdate
  };
}

/**
 * Menghitung perubahan stok produk untuk menu Stok & Vendor Harian.
 *
 * @param {Object} produk - Data produk saat ini
 * @param {string} jenisMutasi - 'STOK_MASUK' | 'RESTOCK' | 'BARANG_TIDAK_LAKU' | 'KOREKSI'
 * @param {number} qty - Jumlah barang (untuk KOREKSI, qty adalah stok fisik sebenarnya)
 * @param {number|null} [hargaBeliBaru] - Opsional update harga beli satuan
 * @returns {Object} { stokBaru, hargaBeliDipakai, selisihQty, totalHPP }
 */
function prosesMutasiStok(produk, jenisMutasi, qty, hargaBeliBaru) {
  const stokAwal = Math.round(Number(produk.Stok_Saat_Ini ?? produk.stokSaatIni ?? 0));
  const jenis = String(jenisMutasi || 'STOK_MASUK').toUpperCase();
  const angka = Math.round(Number(qty) || 0);
  const hbLama = Math.round(Number(produk.Harga_Beli ?? produk.hargaBeli ?? 0));
  const hbDipakai = (hargaBeliBaru !== undefined && hargaBeliBaru !== null && hargaBeliBaru !== '' && Number(hargaBeliBaru) > 0)
    ? Math.round(Number(hargaBeliBaru))
    : hbLama;

  let stokBaru = stokAwal;
  let selisihQty = 0;

  if (jenis === 'STOK_MASUK' || jenis === 'RESTOCK') {
    if (angka <= 0) throw new Error('Jumlah stok masuk harus lebih dari 0.');
    stokBaru = stokAwal + angka;
    selisihQty = angka;
  } else if (jenis === 'BARANG_TIDAK_LAKU') {
    if (angka <= 0) throw new Error('Jumlah barang tidak laku harus lebih dari 0.');
    const potong = Math.min(stokAwal, angka);
    stokBaru = Math.max(0, stokAwal - potong);
    selisihQty = -potong;
  } else if (jenis === 'KOREKSI') {
    if (angka < 0) throw new Error('Stok fisik koreksi tidak boleh negatif.');
    stokBaru = angka;
    selisihQty = stokBaru - stokAwal;
  } else {
    throw new Error(`Jenis mutasi stok tidak dikenal: ${jenis}`);
  }

  return {
    stokAwal,
    stokBaru,
    hargaBeliDipakai: hbDipakai,
    selisihQty,
    totalHPP: Math.abs(selisihQty) * hbDipakai
  };
}

/**
 * Menyusun laporan rekap penjualan, HPP, margin per kategori, tagihan vendor, dan rekonsiliasi kas.
 * Persis menggantikan rekap manual mingguan & bulanan di Excel MIG Cafe.
 */
function buatRekapLaporan({ transaksiList = [], detailList = [], stokLogList = [], piutangList = [], tanggalMulai = '', tanggalSelesai = '' }) {
  const dalamRentang = (tgl) => {
    const s = String(tgl || '').slice(0, 10);
    if (!s) return false;
    if (tanggalMulai && s < tanggalMulai) return false;
    if (tanggalSelesai && s > tanggalSelesai) return false;
    return true;
  };

  const trxFilter = transaksiList.filter(t => dalamRentang(t.Tanggal));
  const detailFilter = detailList.filter(d => dalamRentang(d.Tanggal));
  const stokFilter = stokLogList.filter(l => dalamRentang(l.Tanggal));

  let totalPenjualan = 0;
  let totalHPP = 0;
  let totalMargin = 0;
  let totalQRIS = 0;
  let totalTunai = 0;
  let totalPakaiDeposit = 0;
  let totalPiutangBaru = 0;
  let totalBayarPiutangLama = 0;
  let totalKelebihanDeposit = 0;

  const rekapHarianMap = {};
  const qrisPerPelangganMap = {};

  for (const t of trxFilter) {
    const jual = Math.round(Number(t.Total_Belanja) || 0);
    const hpp = Math.round(Number(t.Total_HPP) || 0);
    const margin = Math.round(Number(t.Margin) || (jual - hpp));
    const qris = Math.round(Number(t.Nominal_QRIS) || 0);
    const tunai = Math.round(Number(t.Nominal_Tunai) || 0);
    const depPakai = Math.round(Number(t.Pakai_Deposit) || 0);
    const piutangBaru = Math.round(Number(t.Masuk_Piutang_Baru) || 0);
    const bayarLama = Math.round(Number(t.Bayar_Piutang_Lama) || 0);
    const lebihDep = Math.round(Number(t.Kelebihan_Ke_Deposit) || 0);

    totalPenjualan += jual;
    totalHPP += hpp;
    totalMargin += margin;
    totalQRIS += qris;
    totalTunai += tunai;
    totalPakaiDeposit += depPakai;
    totalPiutangBaru += piutangBaru;
    totalBayarPiutangLama += bayarLama;
    totalKelebihanDeposit += lebihDep;

    const tgl = String(t.Tanggal).slice(0, 10);
    if (!rekapHarianMap[tgl]) {
      rekapHarianMap[tgl] = { tanggal: tgl, jumlahTrx: 0, penjualan: 0, hpp: 0, margin: 0, qris: 0, tunai: 0, piutangBaru: 0 };
    }
    rekapHarianMap[tgl].jumlahTrx += 1;
    rekapHarianMap[tgl].penjualan += jual;
    rekapHarianMap[tgl].hpp += hpp;
    rekapHarianMap[tgl].margin += margin;
    rekapHarianMap[tgl].qris += qris;
    rekapHarianMap[tgl].tunai += tunai;
    rekapHarianMap[tgl].piutangBaru += piutangBaru;

    if (qris > 0) {
      const nm = String(t.Nama_Pelanggan || 'UMUM').trim().toUpperCase();
      qrisPerPelangganMap[nm] = (qrisPerPelangganMap[nm] || 0) + qris;
    }
  }

  // Rekap per kategori (mengikuti struktur laporan Excel MIG Cafe)
  const urutanKategori = [
    'Reguler - Snack',
    'Reguler - Lunch',
    'Persediaan - Nasi',
    'Persediaan - Jajanan',
    'Persediaan - Ice Cream',
    'Meeting - Training',
    'Meeting - OWL',
    'Meeting - Lainnya',
    'Konsinyasi'
  ];
  const kategoriMap = {};
  for (const k of urutanKategori) {
    kategoriMap[k] = { kategori: k, qty: 0, penjualan: 0, hpp: 0, margin: 0 };
  }

  const vendorMap = {};
  for (const d of detailFilter) {
    const kat = String(d.Kategori || 'Persediaan - Jajanan');
    if (!kategoriMap[kat]) {
      kategoriMap[kat] = { kategori: kat, qty: 0, penjualan: 0, hpp: 0, margin: 0 };
    }
    const q = Math.round(Number(d.Qty) || 0);
    const j = Math.round(Number(d.Subtotal_Jual) || 0);
    const h = Math.round(Number(d.Subtotal_HPP) || 0);
    kategoriMap[kat].qty += q;
    kategoriMap[kat].penjualan += j;
    kategoriMap[kat].hpp += h;
    kategoriMap[kat].margin += (j - h);

    const vnd = String(d.Vendor || '-').trim().toUpperCase();
    if (vnd && vnd !== '-') {
      if (!vendorMap[vnd]) {
        vendorMap[vnd] = { vendor: vnd, qtyTerjual: 0, qtyTidakLaku: 0, nilaiJual: 0, nilaiHPP: 0 };
      }
      vendorMap[vnd].qtyTerjual += q;
      vendorMap[vnd].nilaiJual += j;
      vendorMap[vnd].nilaiHPP += h;
    }
  }

  for (const l of stokFilter) {
    if (String(l.Jenis_Mutasi).toUpperCase() === 'BARANG_TIDAK_LAKU') {
      const vnd = String(l.Vendor || '-').trim().toUpperCase();
      if (!vendorMap[vnd]) {
        vendorMap[vnd] = { vendor: vnd, qtyTerjual: 0, qtyTidakLaku: 0, nilaiJual: 0, nilaiHPP: 0 };
      }
      vendorMap[vnd].qtyTidakLaku += Math.abs(Math.round(Number(l.Qty) || 0));
    }
  }

  // Rekonsiliasi (Kas/Piutang Masuk dikurangi Pembayaran Piutang Lama & Kelebihan Deposit harus = Total Penjualan)
  const rekonsiliasiPenjualan = (totalQRIS + totalTunai + totalPakaiDeposit + totalPiutangBaru) - totalBayarPiutangLama - totalKelebihanDeposit;
  const selisihRekonsiliasi = rekonsiliasiPenjualan - totalPenjualan;

  const totalPiutangBelumLunas = piutangList
    .filter(p => String(p.Status) !== 'LUNAS')
    .reduce((acc, p) => acc + Math.round(Number(p.Sisa_Piutang) || 0), 0);

  return {
    ringkasan: {
      jumlahTransaksi: trxFilter.length,
      totalPenjualan,
      totalHPP,
      totalMargin,
      persenMargin: totalPenjualan > 0 ? Number(((totalMargin / totalPenjualan) * 100).toFixed(1)) : 0,
      totalQRIS,
      totalTunai,
      totalPakaiDeposit,
      totalPiutangBaru,
      totalBayarPiutangLama,
      totalKelebihanDeposit,
      selisihRekonsiliasi,
      totalPiutangBelumLunas
    },
    perKategori: Object.values(kategoriMap),
    perHari: Object.values(rekapHarianMap).sort((a, b) => a.tanggal.localeCompare(b.tanggal)),
    perVendor: Object.values(vendorMap).sort((a, b) => b.nilaiJual - a.nilaiJual),
    qrisPerPelanggan: Object.entries(qrisPerPelangganMap)
      .map(([nama, total]) => ({ nama, total }))
      .sort((a, b) => b.total - a.total)
  };
}

// Ekspor modul untuk Node.js (Unit Test & Server Lokal), tetap aman bila dijalankan di Google Apps Script
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    hitungSubtotalItem,
    hitungDiskonComboIndomieTelor,
    hitungPembayaranTransaksi,
    alokasiPelunasanPiutang,
    prosesMutasiStok,
    buatRekapLaporan
  };
}
