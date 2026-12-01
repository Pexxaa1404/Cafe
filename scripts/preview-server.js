/**
 * Server Simulasi / Preview Lokal (Tanpa Dependensi Eksternal)
 * Menjalankan tampilan persis Web App Google Apps Script (`src/gas/Index.html`)
 * di http://localhost:3000 menggunakan data awal MIG Cafe untuk uji coba cepat di laptop.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const {
  hitungPembayaranTransaksi,
  alokasiPelunasanPiutang,
  prosesMutasiStok,
  buatRekapLaporan
} = require('../src/core/logic');

const PORT = process.env.PORT || 3456;
const PIN_DEFAULT = process.env.MIG_PIN || '1234';
const SPREADSHEET_URL = 'https://docs.google.com/spreadsheets/d/1ZIXSu0GxVr5h4n0Ls75ms8IcJetUB_FVovnPINEKZTQ/edit';

const seedPath = path.resolve(__dirname, '..', 'data', 'initial_seed.json');
const rawBatch = JSON.parse(fs.readFileSync(seedPath, 'utf8'));

function parseTable(rangePrefix) {
  const entry = rawBatch.find(b => b.range.startsWith(rangePrefix));
  if (!entry || !entry.data || entry.data.length < 1) return [];
  const headers = entry.data[0];
  return entry.data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i] !== undefined ? row[i] : ''; });
    return obj;
  });
}

const DB = {
  produk: parseTable('Master_Produk'),
  pelanggan: parseTable('Master_Pelanggan'),
  stokLog: parseTable('Stok_Masuk_Harian'),
  transaksi: parseTable('Transaksi'),
  detail: parseTable('Detail_Transaksi'),
  piutang: parseTable('Daftar_Piutang')
};

function hariIniWIB() {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  return {
    tanggal: now.toISOString().slice(0, 10),
    waktu: now.toISOString().slice(11, 19),
    stamp: now.toISOString().replace(/[-:T]/g, '').slice(0, 14)
  };
}

function cekPin(pin) {
  if (String(pin || '').trim() !== PIN_DEFAULT) {
    throw new Error('PIN akses salah (default preview: 1234).');
  }
}

const handlers = {
  verifikasiPin(pin) {
    cekPin(pin);
    return { ok: true };
  },

  ambilDataAwal(pin) {
    cekPin(pin);
    const { tanggal } = hariIniWIB();
    return {
      tanggalHariIni: tanggal,
      spreadsheetUrl: SPREADSHEET_URL,
      produk: DB.produk.filter(p => String(p.Aktif || 'YA') !== 'TIDAK'),
      pelanggan: DB.pelanggan,
      piutangAktif: DB.piutang.filter(p => p.Status !== 'LUNAS' && Number(p.Sisa_Piutang) > 0),
      transaksiHariIni: DB.transaksi.filter(t => t.Tanggal === tanggal).slice().reverse()
    };
  },

  simpanTransaksi(pin, payload) {
    cekPin(pin);
    const { tanggal, waktu, stamp } = hariIniWIB();
    const tglTrx = payload.tanggal || tanggal;
    const namaPelanggan = String(payload.namaPelanggan || 'UMUM / TUNAI').trim().toUpperCase();

    let pel = DB.pelanggan.find(c => String(c.Nama).toUpperCase() === namaPelanggan);
    if (!pel) {
      pel = {
        ID_Pelanggan: `CUST-${String(DB.pelanggan.length + 1).padStart(3, '0')}`,
        Nama: namaPelanggan,
        Tipe: (namaPelanggan.includes('OWL') || namaPelanggan.includes('MEETING')) ? 'Departemen' : 'Karyawan',
        Saldo_Deposit: 0,
        Total_Piutang_Aktif: 0,
        Catatan: 'Otomatis dari kasir'
      };
      DB.pelanggan.push(pel);
    }

    const itemsLengkap = (payload.items || []).map(it => {
      const prod = DB.produk.find(p => p.Kode === it.kode);
      if (!prod) throw new Error(`Produk ${it.kode} tidak ditemukan.`);
      return { produk: prod, qty: it.qty, hargaManual: it.hargaManual, catatan: it.catatan || '' };
    });

    const hasil = hitungPembayaranTransaksi({
      items: itemsLengkap,
      diskonPotongan: payload.diskonPotongan || 0,
      bayarPiutangLama: payload.bayarPiutangLama || 0,
      metodeBayar: payload.metodeBayar || 'QRIS',
      nominalQRIS: payload.nominalQRIS,
      nominalTunai: payload.nominalTunai,
      pakaiDeposit: payload.pakaiDeposit,
      saldoDepositTersedia: pel.Saldo_Deposit
    });

    const idTrx = `TRX-${stamp}-${Math.floor(100 + Math.random() * 900)}`;

    hasil.detailItems.forEach(d => {
      const prod = DB.produk.find(p => p.Kode === d.kodeProduk);
      if (prod) prod.Stok_Saat_Ini = Math.max(0, Number(prod.Stok_Saat_Ini || 0) - d.qty);
      DB.detail.push({
        ID_Trx: idTrx,
        Tanggal: tglTrx,
        Nama_Pelanggan: namaPelanggan,
        Kode_Produk: d.kodeProduk,
        Nama_Produk: d.namaProduk,
        Kategori: d.kategori,
        Vendor: d.vendor,
        Qty: d.qty,
        Harga_Beli_Satuan: d.hargaBeliSatuan,
        Subtotal_HPP: d.subtotalHPP,
        Harga_Jual_Efektif: d.hargaJualEfektif,
        Subtotal_Jual: d.subtotalJual,
        Catatan_Item: d.catatanItem
      });
    });

    DB.transaksi.push({
      ID_Trx: idTrx,
      Tanggal: tglTrx,
      Waktu: waktu,
      Nama_Pelanggan: namaPelanggan,
      Tipe_Pelanggan: pel.Tipe,
      Rincian_Ringkas: hasil.rincianRingkas,
      Subtotal_Belanja: hasil.subtotalBelanja,
      Diskon_Potongan: hasil.diskonPotongan,
      Total_Belanja: hasil.totalBelanja,
      Bayar_Piutang_Lama: hasil.bayarPiutangLama,
      Total_Tagihan: hasil.totalTagihan,
      Metode_Bayar: hasil.metodeBayar,
      Nominal_QRIS: hasil.nominalQRIS,
      Nominal_Tunai: hasil.nominalTunai,
      Pakai_Deposit: hasil.pakaiDeposit,
      Masuk_Piutang_Baru: hasil.masukPiutangBaru,
      Kelebihan_Ke_Deposit: hasil.kelebihanKeDeposit,
      Total_HPP: hasil.totalHPP,
      Margin: hasil.margin,
      Catatan: payload.catatan || ''
    });

    let lunasLama = 0;
    if (hasil.bayarPiutangLama > 0) {
      const alok = alokasiPelunasanPiutang(DB.piutang, namaPelanggan, hasil.bayarPiutangLama, tglTrx, hasil.metodeBayar);
      lunasLama = alok.totalTerbayar;
      alok.piutangDiupdate.forEach(upd => {
        const idx = DB.piutang.findIndex(p => p.ID_Piutang === upd.ID_Piutang);
        if (idx !== -1) DB.piutang[idx] = upd;
      });
    }

    if (hasil.masukPiutangBaru > 0) {
      DB.piutang.push({
        ID_Piutang: `PTG-${stamp}`,
        Tgl_Beli: tglTrx,
        ID_Trx: idTrx,
        Nama_Pelanggan: namaPelanggan,
        Tipe_Pelanggan: pel.Tipe,
        Rincian: hasil.rincianRingkas,
        Nominal_Piutang: hasil.masukPiutangBaru,
        Nominal_Terbayar: 0,
        Sisa_Piutang: hasil.masukPiutangBaru,
        Status: 'BELUM_LUNAS',
        Tgl_Lunas: '',
        Metode_Pelunasan: '',
        Keterangan: payload.catatan || ''
      });
    }

    pel.Saldo_Deposit = Math.max(0, Number(pel.Saldo_Deposit || 0) - hasil.pakaiDeposit + hasil.kelebihanKeDeposit);
    pel.Total_Piutang_Aktif = Math.max(0, Number(pel.Total_Piutang_Aktif || 0) - lunasLama + hasil.masukPiutangBaru);

    return { ok: true, idTrx, hasil, pesan: `Transaksi ${idTrx} (${namaPelanggan}) berhasil disimpan!` };
  },

  lunasiPiutang(pin, payload) {
    cekPin(pin);
    const { tanggal, waktu, stamp } = hariIniWIB();
    const alok = alokasiPelunasanPiutang(
      DB.piutang,
      payload.namaPelanggan,
      payload.nominalBayar,
      tanggal,
      payload.metode,
      payload.idPiutang
    );
    if (alok.totalTerbayar <= 0) throw new Error('Piutang aktif tidak ditemukan.');

    alok.piutangDiupdate.forEach(upd => {
      const idx = DB.piutang.findIndex(p => p.ID_Piutang === upd.ID_Piutang);
      if (idx !== -1) DB.piutang[idx] = upd;
    });

    const metode = String(payload.metode || 'QRIS').toUpperCase();
    const nom = Math.round(Number(payload.nominalBayar) || 0);
    DB.transaksi.push({
      ID_Trx: `PAY-${stamp}`,
      Tanggal: tanggal,
      Waktu: waktu,
      Nama_Pelanggan: payload.namaPelanggan,
      Tipe_Pelanggan: 'Karyawan',
      Rincian_Ringkas: `PELUNASAN PIUTANG (${alok.piutangDiupdate.length} nota)`,
      Subtotal_Belanja: 0,
      Diskon_Potongan: 0,
      Total_Belanja: 0,
      Bayar_Piutang_Lama: alok.totalTerbayar,
      Total_Tagihan: alok.totalTerbayar,
      Metode_Bayar: metode,
      Nominal_QRIS: metode === 'QRIS' ? nom : 0,
      Nominal_Tunai: metode === 'TUNAI' ? nom : 0,
      Pakai_Deposit: metode === 'DEPOSIT' ? alok.totalTerbayar : 0,
      Masuk_Piutang_Baru: 0,
      Kelebihan_Ke_Deposit: alok.sisaLebihBayar,
      Total_HPP: 0,
      Margin: 0,
      Catatan: payload.keterangan || ''
    });

    const pel = DB.pelanggan.find(c => String(c.Nama).toUpperCase() === String(payload.namaPelanggan).toUpperCase());
    if (pel) {
      pel.Saldo_Deposit = Math.max(0, Number(pel.Saldo_Deposit || 0) - (metode === 'DEPOSIT' ? alok.totalTerbayar : 0) + alok.sisaLebihBayar);
      pel.Total_Piutang_Aktif = Math.max(0, Number(pel.Total_Piutang_Aktif || 0) - alok.totalTerbayar);
    }
    return { ok: true, pesan: `Pelunasan Rp${alok.totalTerbayar.toLocaleString('id-ID')} berhasil!` };
  },

  simpanMutasiStok(pin, payload) {
    cekPin(pin);
    const { tanggal, waktu, stamp } = hariIniWIB();
    let count = 0;
    (payload.items || []).forEach(it => {
      const prod = DB.produk.find(p => p.Kode === it.kode);
      if (!prod) return;
      const res = prosesMutasiStok(prod, payload.jenisMutasi, it.qty, it.hargaBeliBaru);
      prod.Harga_Beli = res.hargaBeliDipakai;
      prod.Stok_Saat_Ini = res.stokBaru;
      DB.stokLog.push({
        ID_Log: `STK-${stamp}-${++count}`,
        Tanggal: payload.tanggal || tanggal,
        Waktu: waktu,
        Jenis_Mutasi: payload.jenisMutasi,
        Kode_Produk: prod.Kode,
        Nama_Produk: prod.Nama_Produk,
        Kategori: prod.Kategori,
        Vendor: prod.Vendor,
        Qty: res.selisihQty,
        Harga_Beli_Satuan: res.hargaBeliDipakai,
        Total_HPP: res.totalHPP,
        Keterangan: ''
      });
    });
    return { ok: true, pesan: `${count} produk berhasil diperbarui (${payload.jenisMutasi}).` };
  },

  simpanProdukBaruAtauEdit(pin, data) {
    cekPin(pin);
    const nama = String(data.namaProduk || '').trim().toUpperCase();
    if (!nama) throw new Error('Nama produk wajib diisi.');
    const existing = data.kode ? DB.produk.find(p => p.Kode === data.kode) : null;
    if (existing) {
      Object.assign(existing, {
        Nama_Produk: nama,
        Kategori: data.kategori,
        Tipe_Stok: data.tipeStok,
        Vendor: String(data.vendor || '').toUpperCase(),
        Harga_Beli: Number(data.hargaBeli) || 0,
        Harga_Jual: Number(data.hargaJual) || 0,
        Isi_Paket: data.isiPaket || '',
        Harga_Paket: data.hargaPaket || '',
        Stok_Saat_Ini: Number(data.stokAwal) || 0
      });
      return { ok: true, pesan: `Produk ${nama} berhasil diperbarui.` };
    }
    const kodeBaru = `MNU-${String(DB.produk.length + 1).padStart(3, '0')}`;
    DB.produk.unshift({
      Kode: kodeBaru,
      Kategori: data.kategori,
      Tipe_Stok: data.tipeStok,
      Vendor: String(data.vendor || '').toUpperCase(),
      Nama_Produk: nama,
      Harga_Beli: Number(data.hargaBeli) || 0,
      Harga_Jual: Number(data.hargaJual) || 0,
      Isi_Paket: data.isiPaket || '',
      Harga_Paket: data.hargaPaket || '',
      Stok_Saat_Ini: Number(data.stokAwal) || 0,
      Aktif: 'YA'
    });
    return { ok: true, pesan: `Menu baru ${nama} (${kodeBaru}) ditambahkan!` };
  },

  ambilLaporanRekap(pin, mulai, selesai) {
    cekPin(pin);
    const rekap = buatRekapLaporan({
      transaksiList: DB.transaksi,
      detailList: DB.detail,
      stokLogList: DB.stokLog,
      piutangList: DB.piutang,
      tanggalMulai: mulai,
      tanggalSelesai: selesai
    });
    const riwayatTransaksi = DB.transaksi
      .filter(t => (!mulai || t.Tanggal >= mulai) && (!selesai || t.Tanggal <= selesai))
      .slice()
      .reverse();
    return { ...rekap, riwayatTransaksi };
  }
};

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
    const html = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'gas', 'Index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  if (req.method === 'POST' && req.url.startsWith('/api/')) {
    const fnName = req.url.replace('/api/', '');
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!handlers[fnName]) throw new Error(`Fungsi ${fnName} tidak ditemukan.`);
        const data = handlers[fnName](...(parsed.args || []));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Preview MIG Cafe berjalan di http://localhost:${PORT} (PIN: ${PIN_DEFAULT})`);
  });
}

module.exports = { server, handlers, DB };
