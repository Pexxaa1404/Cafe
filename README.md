# MIG Cafe — Sistem Kasir, Stok Harian, Piutang & Rekap Margin (Google Sheets + Apps Script)

Aplikasi web kasir (POS) dan manajemen operasional internal **MIG Cafe** berbasis **Google Sheets + Google Apps Script**. Dirancang khusus menggantikan input manual berulang di Excel sehingga sekali klik di kasir otomatis memotong stok, mencatat pembayaran QRIS/Piutang/Deposit, menghitung HPP & margin, serta menjaga rekonsiliasi kasir **Rp 0 selisih**.

## Fitur Utama

- **Kasir Cepat (POS Internal)**:
  - Autocomplete **107 nama karyawan & departemen** (`OWL`, `MEETING TRAINING`, dll) hasil pembersihan data bulan November.
  - Deteksi otomatis bila pembeli punya **Piutang Aktif** (bisa gabung bayar piutang lama + belanja hari ini dalam 1x transfer QRIS) atau **Saldo Deposit**.
  - Hitungan otomatis **Harga Paket Bulat** (misal beli 3 pcs Snack Pasar otomatis `Rp10.000`, bukan `Rp9.999,99` desimal) + kolom cepat untuk **Harga Diskon/Sale Sore**.
  - Kelebihan transfer QRIS otomatis masuk ke **Saldo Deposit** pembeli.
- **Stok & Vendor Harian**:
  - Input sekaligus stok datang pagi hari (Snack/Lunch Syifa, Konsinyasi, Meeting, atau Restock Jajanan/Es Krim) dan pencatatan **Barang Tidak Laku** sore hari.
  - Tambah menu baru atau ubah harga langsung dari aplikasi.
- **Piutang & Deposit**:
  - Pantau piutang karyawan vs tagihan departemen, lengkap tombol **Lunasi** (penuh atau cicil sebagian, otomatis FIFO).
- **Rekap, Margin & Export Excel/CSV**:
  - Laporan otomatis per kategori (persis format laporan Excel MIG Cafe), tagihan per vendor, cek selisih rekonsiliasi, dan tombol download `.CSV` (siap dibuka di Excel).

---

## Struktur Proyek

```text
├── data/
│   └── initial_seed.json     # Data master awal hasil ekstraksi Excel November (122 menu, 107 pelanggan, 29 piutang)
├── dist/
│   ├── KodeLengkap.gs        # File gabungan siap copy-paste ke Google Apps Script (Code.gs)
│   └── Index.html            # File antarmuka siap copy-paste ke Google Apps Script (Index.html)
├── scripts/
│   ├── build-gas.js          # Penggabung modul kode ke folder dist/
│   └── preview-server.js     # Server simulasi lokal (http://localhost:3456) tanpa internet/deploy
├── src/
│   ├── core/logic.js         # Logika bisnis murni (harga paket, rekonsiliasi, piutang FIFO, rekap margin)
│   └── gas/                  # Kode sumber Google Apps Script modular (Code.gs, Logic.gs, Index.html)
└── tests/
    └── logic.test.js         # Pengujian unit & integrasi otomatis (Node.js test runner)
```

---

## Cara Mengaktifkan Web Online (2 Menit di Google Sheets)

Database Google Sheet sudah disiapkan di:
`https://docs.google.com/spreadsheets/d/1ZIXSu0GxVr5h4n0Ls75ms8IcJetUB_FVovnPINEKZTQ/edit`

1. Buka link Google Sheet di atas, lalu klik menu **Extensions (Ekstensi) > Apps Script**.
2. Pada file `Code.gs` yang terbuka, hapus isinya lalu copy-paste seluruh isi file [`dist/KodeLengkap.gs`](./dist/KodeLengkap.gs).
3. Klik tombol **`+` (Add a file) > HTML**, beri nama persis **`Index`** (tanpa `.html`, otomatis menjadi `Index.html`), lalu copy-paste seluruh isi file [`dist/Index.html`](./dist/Index.html).
4. Klik tombol biru **Deploy > New deployment**:
   - Pilih tipe (**Select type**): **Web app**
   - **Execute as**: `Me` (akun Google pemilik Sheet)
   - **Who has access**: `Anyone` (tenang, aplikasi tetap dikunci PIN di layar depan)
5. Klik **Deploy**, izinkan akses (*Authorize access*), lalu salin **Web App URL** yang muncul.
6. Bagikan link tersebut ke laptop/HP pengelola cafe. **PIN Default: `1234`** (bisa diganti di baris atas `CONFIG.PIN_AKSES` pada `Code.gs`).

---

## Cara Menjalankan Preview Lokal & Pengujian (Di Laptop)

Prasyarat: **Node.js >= 18** (tanpa perlu install library tambahan/`npm install`).

### 1. Menjalankan Simulasi Web App di Lokal
```bash
node scripts/preview-server.js
```
Buka `http://localhost:3456` di browser dan masuk dengan PIN `1234`.

### 2. Membangun Ulang File `dist/` Google Apps Script
```bash
node scripts/build-gas.js
```

### 3. Menjalankan Unit Test
```bash
node --test
```

---

## Contoh Output Pengujian & Rekonsiliasi

```text
✔ hitungSubtotalItem: harga paket 3 pcs Rp10.000 otomatis bulat tanpa angka desimal
✔ hitungPembayaranTransaksi: kasus nyata Mba Klara (belanja hari ini + bayar piutang kemarin dalam 1x QRIS)
✔ hitungPembayaranTransaksi: kasus nyata Mba Intan (kelebihan transfer QRIS otomatis jadi Saldo Deposit)
✔ alokasiPelunasanPiutang: melunasi nota piutang terlama lebih dulu (FIFO) & cicilan sebagian
✔ prosesMutasiStok & buatRekapLaporan: stok masuk, barang tidak laku, dan rekonsiliasi 0 selisih
✔ integrasi handlers & data awal MIG Cafe: memuat 122 produk, 107 pelanggan, dan checkout end-to-end
ℹ pass 6 | fail 0
```
