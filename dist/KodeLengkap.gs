// ============================================================================
// MIG CAFE — FILE BACKEND LENGKAP GOOGLE APPS SCRIPT (Code.gs)
// Cara pasang: Buka Google Sheet -> Extensions -> Apps Script -> Tempel di Code.gs
// ============================================================================

/**
 * Backend Google Apps Script - Sistem Kasir, Stok & Rekap MIG Cafe
 * Terhubung langsung ke Google Spreadsheet MIG Cafe.
 */

const CONFIG = {
  // Otomatis terhubung ke Google Sheet MIG Cafe yang sudah disiapkan
  SPREADSHEET_ID: '1ZIXSu0GxVr5h4n0Ls75ms8IcJetUB_FVovnPINEKZTQ',
  // PIN akses kasir & pengelola (bisa diganti kapan saja)
  PIN_AKSES: '1234',
  ZONA_WAKTU: 'Asia/Jakarta'
};

/**
 * Menampilkan halaman utama Web App saat link dibuka di browser HP/Laptop.
 */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('MIG Cafe — Kasir, Stok & Rekap')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

/**
 * Membuka objek Spreadsheet aktif atau berdasarkan SPREADSHEET_ID.
 */
function bukaSpreadsheet_() {
  try {
    if (CONFIG.SPREADSHEET_ID) {
      return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    }
  } catch (err) {
    // Fallback ke active spreadsheet bila script dipasang langsung di dalam file Sheet
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

/**
 * Memastikan PIN valid sebelum menjalankan operasi baca/tulis.
 */
function cekPin_(pin) {
  if (String(pin || '').trim() !== CONFIG.PIN_AKSES) {
    throw new Error('PIN akses salah. Silakan masukkan PIN pengelola cafe yang benar.');
  }
}

/**
 * Format tanggal & waktu lokal WIB (Asia/Jakarta).
 */
function waktuSekarang_() {
  const now = new Date();
  return {
    tanggal: Utilities.formatDate(now, CONFIG.ZONA_WAKTU, 'yyyy-MM-dd'),
    waktu: Utilities.formatDate(now, CONFIG.ZONA_WAKTU, 'HH:mm:ss'),
    stamp: Utilities.formatDate(now, CONFIG.ZONA_WAKTU, 'yyyyMMdd-HHmmss')
  };
}

/**
 * Membaca seluruh baris dari sebuah tab menjadi array of objects berdasarkan header baris ke-1.
 */
function bacaSheetObjek_(ss, namaSheet) {
  const sheet = ss.getSheetByName(namaSheet);
  if (!sheet) return { sheet: null, headers: [], rows: [] };
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return { sheet, headers: [], rows: [] };

  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(h => String(h).trim());
  const rows = [];

  for (let i = 1; i < values.length; i++) {
    const raw = values[i];
    if (raw.every(v => v === '' || v === null)) continue;
    const obj = { _rowIndex: i + 1 };
    headers.forEach((h, idx) => {
      let val = raw[idx];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, CONFIG.ZONA_WAKTU, 'yyyy-MM-dd');
      }
      obj[h] = val;
    });
    rows.push(obj);
  }
  return { sheet, headers, rows };
}

/**
 * Verifikasi login PIN dari layar depan Web App.
 */
function verifikasiPin(pin) {
  cekPin_(pin);
  return { ok: true };
}

/**
 * Mengambil seluruh data awal yang dibutuhkan Kasir, Stok, dan Piutang dalam 1x panggil cepat.
 */
function ambilDataAwal(pin) {
  cekPin_(pin);
  const ss = bukaSpreadsheet_();
  const { tanggal } = waktuSekarang_();

  const produkData = bacaSheetObjek_(ss, 'Master_Produk').rows.filter(p => String(p.Aktif || 'YA').toUpperCase() !== 'TIDAK');
  const pelangganData = bacaSheetObjek_(ss, 'Master_Pelanggan').rows;
  const piutangData = bacaSheetObjek_(ss, 'Daftar_Piutang').rows.filter(p => String(p.Status) !== 'LUNAS' && Number(p.Sisa_Piutang) > 0);
  const semuaTrx = bacaSheetObjek_(ss, 'Transaksi').rows;
  const trxHariIni = semuaTrx.filter(t => String(t.Tanggal).slice(0, 10) === tanggal).reverse();

  return {
    tanggalHariIni: tanggal,
    spreadsheetUrl: ss.getUrl(),
    produk: produkData,
    pelanggan: pelangganData,
    piutangAktif: piutangData,
    transaksiHariIni: trxHariIni
  };
}

/**
 * Menyimpan transaksi kasir baru secara atomik (pakai LockService agar aman diakses bersamaan dari HP & Laptop).
 * Sekaligus memotong stok produk, mencatat detail item, memperbarui saldo deposit/piutang pelanggan,
 * dan melunasi piutang lama jika digabung dalam satu pembayaran.
 */
function simpanTransaksi(pin, payload) {
  cekPin_(pin);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = bukaSpreadsheet_();
    const { tanggal, waktu, stamp } = waktuSekarang_();
    const tglTransaksi = payload.tanggal || tanggal;

    const dbProduk = bacaSheetObjek_(ss, 'Master_Produk');
    const dbPelanggan = bacaSheetObjek_(ss, 'Master_Pelanggan');
    const dbPiutang = bacaSheetObjek_(ss, 'Daftar_Piutang');
    const sheetTrx = ss.getSheetByName('Transaksi');
    const sheetDetail = ss.getSheetByName('Detail_Transaksi');

    const namaPelanggan = String(payload.namaPelanggan || 'UMUM / TUNAI').trim().toUpperCase();
    let pelanggan = dbPelanggan.rows.find(c => String(c.Nama).trim().toUpperCase() === namaPelanggan);

    // Jika nama pelanggan belum terdaftar, otomatis tambahkan ke Master_Pelanggan
    if (!pelanggan) {
      const idBaru = `CUST-${String(dbPelanggan.rows.length + 1).padStart(3, '0')}`;
      const tipeBaru = (namaPelanggan.includes('MEETING') || namaPelanggan.includes('OWL')) ? 'Departemen' : 'Karyawan';
      dbPelanggan.sheet.appendRow([idBaru, namaPelanggan, tipeBaru, 0, 0, 'Ditambahkan otomatis dari kasir']);
      pelanggan = {
        _rowIndex: dbPelanggan.sheet.getLastRow(),
        ID_Pelanggan: idBaru,
        Nama: namaPelanggan,
        Tipe: tipeBaru,
        Saldo_Deposit: 0,
        Total_Piutang_Aktif: 0
      };
    }

    // Pasangkan kode produk dari keranjang dengan data Master_Produk terbaru
    const produkMap = {};
    dbProduk.rows.forEach(p => { produkMap[String(p.Kode)] = p; });

    const itemsLengkap = (payload.items || []).map(it => {
      const prod = produkMap[String(it.kode)];
      if (!prod) throw new Error(`Produk dengan kode ${it.kode} tidak ditemukan.`);
      return {
        produk: prod,
        qty: Number(it.qty) || 0,
        hargaManual: it.hargaManual,
        catatan: it.catatan || ''
      };
    });

    const hasil = hitungPembayaranTransaksi({
      items: itemsLengkap,
      diskonPotongan: payload.diskonPotongan || 0,
      bayarPiutangLama: payload.bayarPiutangLama || 0,
      metodeBayar: payload.metodeBayar || 'QRIS',
      nominalQRIS: payload.nominalQRIS,
      nominalTunai: payload.nominalTunai,
      pakaiDeposit: payload.pakaiDeposit,
      saldoDepositTersedia: Number(pelanggan.Saldo_Deposit) || 0,
      simpanKembalianKeDeposit: Boolean(payload.simpanKembalianKeDeposit)
    });

    const idTrx = `TRX-${stamp}-${Math.floor(100 + Math.random() * 900)}`;

    // 1. Potong stok di Master_Produk
    for (const d of hasil.detailItems) {
      const prod = produkMap[d.kodeProduk];
      if (prod && prod._rowIndex) {
        const stokSekarang = Math.round(Number(prod.Stok_Saat_Ini) || 0);
        const stokSisa = Math.max(0, stokSekarang - d.qty);
        dbProduk.sheet.getRange(prod._rowIndex, 10).setValue(stokSisa);
      }
    }

    // 2. Simpan baris ke Transaksi
    sheetTrx.appendRow([
      idTrx,
      tglTransaksi,
      waktu,
      namaPelanggan,
      pelanggan.Tipe || 'Karyawan',
      hasil.rincianRingkas,
      hasil.subtotalBelanja,
      hasil.diskonPotongan,
      hasil.totalBelanja,
      hasil.bayarPiutangLama,
      hasil.totalTagihan,
      hasil.metodeBayar,
      hasil.nominalQRIS,
      hasil.nominalTunai,
      hasil.pakaiDeposit,
      hasil.masukPiutangBaru,
      hasil.kelebihanKeDeposit,
      hasil.totalHPP,
      hasil.margin,
      payload.catatan || ''
    ]);

    // 3. Simpan baris-baris ke Detail_Transaksi
    if (hasil.detailItems.length > 0) {
      const detailRows = hasil.detailItems.map(d => [
        idTrx,
        tglTransaksi,
        namaPelanggan,
        d.kodeProduk,
        d.namaProduk,
        d.kategori,
        d.vendor,
        d.qty,
        d.hargaBeliSatuan,
        d.subtotalHPP,
        d.hargaJualEfektif,
        d.subtotalJual,
        d.catatanItem
      ]);
      sheetDetail.getRange(sheetDetail.getLastRow() + 1, 1, detailRows.length, detailRows[0].length).setValues(detailRows);
    }

    // 4. Jika sekalian bayar piutang lama, alokasikan ke Daftar_Piutang
    let aktualPelunasanLama = 0;
    if (hasil.bayarPiutangLama > 0) {
      const alokasi = alokasiPelunasanPiutang(
        dbPiutang.rows,
        namaPelanggan,
        hasil.bayarPiutangLama,
        tglTransaksi,
        hasil.metodeBayar
      );
      aktualPelunasanLama = alokasi.totalTerbayar;
      for (const pUpd of alokasi.piutangDiupdate) {
        dbPiutang.sheet.getRange(pUpd._rowIndex, 8, 1, 5).setValues([[
          pUpd.Nominal_Terbayar,
          pUpd.Sisa_Piutang,
          pUpd.Status,
          pUpd.Tgl_Lunas,
          pUpd.Metode_Pelunasan
        ]]);
      }
    }

    // 5. Jika ada piutang baru, tambahkan ke Daftar_Piutang
    if (hasil.masukPiutangBaru > 0) {
      const idPtg = `PTG-${stamp}-${Math.floor(10 + Math.random() * 89)}`;
      dbPiutang.sheet.appendRow([
        idPtg,
        tglTransaksi,
        idTrx,
        namaPelanggan,
        pelanggan.Tipe || 'Karyawan',
        hasil.rincianRingkas,
        hasil.masukPiutangBaru,
        0,
        hasil.masukPiutangBaru,
        'BELUM_LUNAS',
        '',
        '',
        payload.catatan || ''
      ]);
    }

    // 6. Perbarui Saldo_Deposit & Total_Piutang_Aktif di Master_Pelanggan
    const depositBaru = Math.max(0, (Number(pelanggan.Saldo_Deposit) || 0) - hasil.pakaiDeposit + hasil.kelebihanKeDeposit);
    const piutangAktifBaru = Math.max(0, (Number(pelanggan.Total_Piutang_Aktif) || 0) - aktualPelunasanLama + hasil.masukPiutangBaru);
    dbPelanggan.sheet.getRange(pelanggan._rowIndex, 4, 1, 2).setValues([[depositBaru, piutangAktifBaru]]);

    return {
      ok: true,
      idTrx,
      hasil,
      pesan: `Transaksi ${idTrx} (${namaPelanggan}) berhasil disimpan!`
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Melunasi piutang pelanggan langsung dari menu Piutang (bisa lunas penuh maupun cicil sebagian).
 * Otomatis mencatat arus uang masuk di tab Transaksi agar rekap QRIS harian tetap klop 100%.
 */
function lunasiPiutang(pin, payload) {
  cekPin_(pin);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = bukaSpreadsheet_();
    const { tanggal, waktu, stamp } = waktuSekarang_();
    const tglLunas = payload.tanggal || tanggal;
    const namaPelanggan = String(payload.namaPelanggan || '').trim().toUpperCase();
    const nominalBayar = Math.round(Number(payload.nominalBayar) || 0);
    const metode = String(payload.metode || 'QRIS').toUpperCase();

    if (!namaPelanggan || nominalBayar <= 0) {
      throw new Error('Nama pelanggan dan nominal pelunasan wajib diisi.');
    }

    const dbPiutang = bacaSheetObjek_(ss, 'Daftar_Piutang');
    const dbPelanggan = bacaSheetObjek_(ss, 'Master_Pelanggan');
    const sheetTrx = ss.getSheetByName('Transaksi');

    const alokasi = alokasiPelunasanPiutang(
      dbPiutang.rows,
      namaPelanggan,
      nominalBayar,
      tglLunas,
      metode,
      payload.idPiutang || ''
    );

    if (alokasi.totalTerbayar <= 0) {
      throw new Error('Tidak ditemukan piutang aktif untuk pelanggan tersebut.');
    }

    for (const pUpd of alokasi.piutangDiupdate) {
      dbPiutang.sheet.getRange(pUpd._rowIndex, 8, 1, 5).setValues([[
        pUpd.Nominal_Terbayar,
        pUpd.Sisa_Piutang,
        pUpd.Status,
        pUpd.Tgl_Lunas,
        pUpd.Metode_Pelunasan
      ]]);
    }

    // Catat juga di Transaksi sebagai pelunasan piutang (Total_Belanja = 0) agar kas/QRIS masuk terekam rapi
    const idTrx = `PAY-${stamp}`;
    const lebihKeDeposit = alokasi.sisaLebihBayar;
    const pelanggan = dbPelanggan.rows.find(c => String(c.Nama).trim().toUpperCase() === namaPelanggan);

    sheetTrx.appendRow([
      idTrx,
      tglLunas,
      waktu,
      namaPelanggan,
      pelanggan ? pelanggan.Tipe : 'Karyawan',
      `PELUNASAN PIUTANG (${alokasi.piutangDiupdate.length} nota)`,
      0,
      0,
      0,
      alokasi.totalTerbayar,
      alokasi.totalTerbayar,
      metode,
      metode === 'QRIS' ? nominalBayar : 0,
      metode === 'TUNAI' ? nominalBayar : 0,
      metode === 'DEPOSIT' ? alokasi.totalTerbayar : 0,
      0,
      lebihKeDeposit,
      0,
      0,
      payload.keterangan || 'Pelunasan via menu Piutang'
    ]);

    if (pelanggan) {
      const depLama = Number(pelanggan.Saldo_Deposit) || 0;
      const ptgLama = Number(pelanggan.Total_Piutang_Aktif) || 0;
      const depBaru = Math.max(0, depLama - (metode === 'DEPOSIT' ? alokasi.totalTerbayar : 0) + lebihKeDeposit);
      const ptgBaru = Math.max(0, ptgLama - alokasi.totalTerbayar);
      dbPelanggan.sheet.getRange(pelanggan._rowIndex, 4, 1, 2).setValues([[depBaru, ptgBaru]]);
    }

    return {
      ok: true,
      totalTerbayar: alokasi.totalTerbayar,
      sisaLebihBayar: lebihKeDeposit,
      pesan: `Pelunasan Rp${alokasi.totalTerbayar.toLocaleString('id-ID')} untuk ${namaPelanggan} berhasil dicatat!`
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menyimpan stok masuk pagi hari (vendor Syifa, konsinyasi, restock jajanan/es krim)
 * atau pencatatan barang tidak laku sore hari secara batch (banyak produk sekaligus).
 */
function simpanMutasiStok(pin, payload) {
  cekPin_(pin);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = bukaSpreadsheet_();
    const { tanggal, waktu, stamp } = waktuSekarang_();
    const tgl = payload.tanggal || tanggal;
    const jenisMutasi = String(payload.jenisMutasi || 'STOK_MASUK').toUpperCase();
    const daftarInput = Array.isArray(payload.items) ? payload.items : [];

    if (daftarInput.length === 0) {
      throw new Error('Pilih minimal 1 barang untuk diupdate stoknya.');
    }

    const dbProduk = bacaSheetObjek_(ss, 'Master_Produk');
    const sheetLog = ss.getSheetByName('Stok_Masuk_Harian');
    const produkMap = {};
    dbProduk.rows.forEach(p => { produkMap[String(p.Kode)] = p; });

    const logRows = [];
    let counter = 1;

    for (const item of daftarInput) {
      const prod = produkMap[String(item.kode)];
      if (!prod) continue;
      const hasil = prosesMutasiStok(prod, jenisMutasi, item.qty, item.hargaBeliBaru);

      // Update Stok_Saat_Ini dan Harga_Beli (bila berubah) di Master_Produk
      dbProduk.sheet.getRange(prod._rowIndex, 6).setValue(hasil.hargaBeliDipakai);
      dbProduk.sheet.getRange(prod._rowIndex, 10).setValue(hasil.stokBaru);

      logRows.push([
        `STK-${stamp}-${counter++}`,
        tgl,
        waktu,
        jenisMutasi,
        prod.Kode,
        prod.Nama_Produk,
        prod.Kategori,
        prod.Vendor || '-',
        hasil.selisihQty,
        hasil.hargaBeliDipakai,
        hasil.totalHPP,
        item.keterangan || payload.keterangan || ''
      ]);
    }

    if (logRows.length > 0) {
      sheetLog.getRange(sheetLog.getLastRow() + 1, 1, logRows.length, logRows[0].length).setValues(logRows);
    }

    return {
      ok: true,
      jumlahItem: logRows.length,
      pesan: `${logRows.length} produk berhasil diperbarui (${jenisMutasi}).`
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menambah menu baru (misal menu makan siang baru dari vendor) atau mengubah harga/paket produk.
 */
function simpanProdukBaruAtauEdit(pin, data) {
  cekPin_(pin);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const ss = bukaSpreadsheet_();
    const dbProduk = bacaSheetObjek_(ss, 'Master_Produk');
    const namaClean = String(data.namaProduk || '').trim().toUpperCase();
    if (!namaClean) throw new Error('Nama produk wajib diisi.');

    const kategori = String(data.kategori || 'Reguler - Lunch');
    const tipeStok = String(data.tipeStok || 'HARIAN').toUpperCase();
    const vendor = String(data.vendor || 'SYIFA').trim().toUpperCase();
    const hb = Math.max(0, Math.round(Number(data.hargaBeli) || 0));
    const hj = Math.max(0, Math.round(Number(data.hargaJual) || 0));
    const isiPaket = data.isiPaket ? Math.floor(Number(data.isiPaket)) : '';
    const hargaPaket = data.hargaPaket ? Math.round(Number(data.hargaPaket)) : '';
    const stokAwal = Math.max(0, Math.round(Number(data.stokAwal) || 0));

    const existing = data.kode ? dbProduk.rows.find(p => String(p.Kode) === String(data.kode)) : null;
    if (existing) {
      dbProduk.sheet.getRange(existing._rowIndex, 2, 1, 10).setValues([[
        kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stokAwal, 'YA'
      ]]);
      return { ok: true, kode: existing.Kode, pesan: `Produk ${namaClean} berhasil diperbarui.` };
    } else {
      const prefix = kategori.includes('Snack') ? 'SNK'
        : kategori.includes('Lunch') ? 'LNC'
        : kategori.includes('Ice') ? 'ICE'
        : kategori.includes('Meeting') ? 'MTG'
        : kategori.includes('Konsinyasi') ? 'KNS' : 'JJN';
      const kodeBaru = `${prefix}-${String(dbProduk.rows.length + 1).padStart(3, '0')}`;
      dbProduk.sheet.appendRow([
        kodeBaru, kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stokAwal, 'YA'
      ]);
      return { ok: true, kode: kodeBaru, pesan: `Menu baru ${namaClean} (${kodeBaru}) berhasil ditambahkan!` };
    }
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengambil laporan rekap lengkap berdasarkan rentang tanggal (harian, mingguan, atau bulanan).
 */
function ambilLaporanRekap(pin, tanggalMulai, tanggalSelesai) {
  cekPin_(pin);
  const ss = bukaSpreadsheet_();
  const transaksiList = bacaSheetObjek_(ss, 'Transaksi').rows;
  const detailList = bacaSheetObjek_(ss, 'Detail_Transaksi').rows;
  const stokLogList = bacaSheetObjek_(ss, 'Stok_Masuk_Harian').rows;
  const piutangList = bacaSheetObjek_(ss, 'Daftar_Piutang').rows;

  const rekap = buatRekapLaporan({
    transaksiList,
    detailList,
    stokLogList,
    piutangList,
    tanggalMulai,
    tanggalSelesai
  });

  // Sertakan daftar transaksi pada periode tersebut untuk tabel riwayat & export CSV/Excel
  const riwayatTransaksi = transaksiList
    .filter(t => {
      const s = String(t.Tanggal || '').slice(0, 10);
      if (tanggalMulai && s < tanggalMulai) return false;
      if (tanggalSelesai && s > tanggalSelesai) return false;
      return true;
    })
    .reverse();

  return {
    ...rekap,
    riwayatTransaksi
  };
}


// ==================== MODUL LOGIKA BISNIS INTI ====================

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
function hitungSubtotalItem(produk, qty, hargaManual) {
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

  if (hargaManual !== undefined && hargaManual !== null && hargaManual !== '') {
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
    const hitungan = hitungSubtotalItem(item.produk, item.qty, item.hargaManual);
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

  const diskonPotongan = Math.min(subtotalBelanja, Math.max(0, Math.round(Number(params.diskonPotongan) || 0)));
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
