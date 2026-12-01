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
