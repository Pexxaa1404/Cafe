# MIG Cafe Cloud POS — Sistem Kasir, Kartu Stok Bulanan, Piutang & Uang Muka (Cloudflare Workers + D1)

Aplikasi web kasir (POS), inventaris, dan keuangan jangka panjang untuk **MIG Cafe** berbasis **Cloudflare Workers + Database SQL Cloudflare D1 (SQLite)**. Berjalan cepat (`< 0,2 detik`), **Rp 0 / bulan**, siap dipasang domain sendiri (misal `kasir.migcafe.my.id`), dan tetap menyertakan fitur **Export ke CSV/Excel** kapan pun kantor butuh laporan spreadsheet.

- **Domain Utama Aktif 24 Jam**: https://migcafe.my.id (atau https://kasir.migcafe.my.id)
- **Link Cadangan Worker**: https://mig-cafe-pos.mig-cafe-sifa.workers.dev
- **PIN Default Pengelola**: `1234`
- **Database Cloudflare D1 (`mig-cafe-db` - Region APAC)**: `915c95ba-6faf-4a52-91ea-2300b88d1ffb`

---

## Fitur Lengkap

1. **Kasir Cepat (POS Internal) + Proteksi & Batal Nota**:
   - Terisi awal **122 menu jualan**, **6 bahan baku operasional**, **107 nama karyawan & departemen** (`OWL`, `MEETING TRAINING`, dll), dan **29 piutang aktif** dari bulan November.
   - **Proteksi Stok Kosong**: Mencegah salah klik saat stok belum diinput pagi hari (dengan opsi *override* bila barang fisik sudah ada).
   - **Harga Paket Bulat Otomatis** (`3 pcs = Rp10.000` tanpa desimal keriting) + **Harga Diskon/Sale Sore**.
   - **Gabung Bayar Piutang Lama + Belanja Hari Ini** dalam 1x QRIS & **Lebih Transfer otomatis masuk Saldo Deposit**.
   - **Tombol Batal (Void) Nota**: Jika salah klik menu/nama pembeli, 1x klik langsung membatalkan nota dan mengembalikan stok, piutang, serta saldo deposit seperti semula.
2. **Stok Harian, Bahan Baku & Cut-Off Akhir Bulan**:
   - **Tutup Kasir Sore (1-Klik)**: Sisa menu `HARIAN & KONSINYASI` otomatis dicatat *Barang Tidak Laku* dan direset `0` untuk besok, sedangkan `Jajanan, Es Krim & Bahan Baku` tetap utuh.
   - **Cut-Off Akhir Bulan (`Sisa Akhir Bulan = Persediaan Awal Bulan Baru`)**: Mengunci arsip Kartu Stok bulan lama (lengkap nilai aset Rupiah) dan membawa sisa stok Jajanan/Es Krim/Bahan Baku menjadi **Saldo Awal Bulan Baru**.
   - Pencatatan khusus **Exp / Rusak / Hilang** dan **Belanja/Pemakaian Bahan Operasional** (Gas, Minyak, Bumbu, Plastik).
3. **Piutang & Saldo Deposit**:
   - Pemisahan Piutang Karyawan vs Tagihan Departemen + pelunasan otomatis FIFO (penuh atau cicilan).
4. **Uang Muka (UM) Mingguan**:
   - Bandingkan otomatis nominal UM mingguan dengan seluruh realisasi belanja stok & bahan baku → langsung keluar angka **Pengembalian Sisa UM** atau **Kekurangan UM (Reimburse)**.
5. **Rekap Margin, Matriks QRIS & Export Excel (`.CSV`)**:
   - Rekap per kategori, rekap vendor, **Matriks QRIS Nama × Tanggal** (persis sheet `QRIS NOVEMBER`), indikator rekonsiliasi **`Rp 0 (KLOP)`**, dan tombol download `.CSV` untuk Excel.

---

## Struktur Proyek

```text
├── data/
│   └── initial_seed.json          # Sumber data ekstraksi Excel bulan November
├── migrations/
│   ├── 0001_schema.sql            # Skema tabel SQLite / Cloudflare D1 berindeks
│   └── 0002_seed_november.sql     # Data master awal + cut-off Nov -> Des
├── public/
│   └── index.html                 # Antarmuka Web App lengkap (5 Tab)
├── scripts/
│   ├── generate-seed-sql.js       # Generator SQL seed dari data awal
│   └── local-server.js            # Server SQLite permanen lokal/Wi-Fi (Node 24 node:sqlite)
├── src/
│   ├── core/logic.js              # Logika kalkulasi harga paket, pembayaran, FIFO piutang
│   ├── db/adapter.js              # Adapter seragam Cloudflare D1 & Node SQLite
│   ├── db/repository.js           # Repositori SQL lengkap seluruh fitur bisnis
│   └── worker.mjs                 # Entrypoint Cloudflare Workers + D1
├── tests/
│   ├── d1-repository.test.js      # Uji integrasi SQL penuh (Cut-off bulanan, Void, UM, QRIS)
│   └── logic.test.js              # Uji unit rumus akuntansi & harga paket
└── wrangler.toml                  # Konfigurasi deployment Cloudflare Workers + D1
```

---

## Cara Menjalankan di Lokal / Wi-Fi (Database SQLite Permanen)

Prasyarat: **Node.js >= 22.5** (sudah terpasang Node v24 di perangkat ini, tanpa perlu `npm install` paket tambahan).

```bash
node scripts/local-server.js
```
- Buka `http://localhost:3456` (PIN default: `1234`).
- Semua transaksi tersimpan permanen di `data/migcafe.sqlite`.

### Menjalankan Unit & Integration Test
```bash
node --test
```

---

## Cara Deploy Online Gratis 24 Jam ke Cloudflare (Opsi 1 + Custom Domain)

1. **Login ke akun Cloudflare** (disarankan pakai email khusus cafe, gratis):
   ```bash
   npx wrangler login
   ```
2. **Buat Database Cloudflare D1**:
   ```bash
   npx wrangler d1 create mig-cafe-db
   ```
   Salin `database_id` yang muncul di terminal, lalu tempel menggantikan tulisan `GANTI_DENGAN_DATABASE_ID_DARI_WRANGLER` di file [`wrangler.toml`](./wrangler.toml).
3. **Jalankan Migrasi Tabel & Isi Data Awal ke Cloud**:
   ```bash
   npx wrangler d1 migrations apply mig-cafe-db --remote
   ```
4. **Online-kan Aplikasi Web**:
   ```bash
   npx wrangler deploy
   ```
   Akan langsung keluar link aktif 24 jam seperti `https://mig-cafe-pos.<akun>.workers.dev`!
5. **(Opsional) Pasang Domain Sendiri (~Rp 25rb/tahun `.my.id`)**:
   - Tambahkan domain ke Cloudflare Dashboard → buka menu **Workers & Pages → mig-cafe-pos → Settings → Domains & Routes → Add Custom Domain** (misal `kasir.migcafe.my.id`). SSL `https` otomatis aktif gratis.

---

## Contoh Output Pengujian

```text
✔ SQL D1 Repository: proteksi stok kosong, stok masuk pagi, checkout, dan Batal (Void) Nota
✔ SQL D1 Repository: Tutup Kasir Sore & Cut-Off Akhir Bulan (Sisa Akhir Bulan = Awal Bulan Baru)
✔ SQL D1 Repository: Uang Muka (UM) Mingguan vs Belanja Stok + Bahan Operasional & Matriks QRIS
✔ hitungSubtotalItem: harga paket 3 pcs Rp10.000 otomatis bulat tanpa angka desimal
✔ hitungPembayaranTransaksi: kasus nyata Mba Klara (belanja hari ini + bayar piutang kemarin dalam 1x QRIS)
✔ hitungPembayaranTransaksi: kasus nyata Mba Intan (kelebihan transfer QRIS otomatis jadi Saldo Deposit)
✔ alokasiPelunasanPiutang: melunasi nota piutang terlama lebih dulu (FIFO) & cicilan sebagian
✔ prosesMutasiStok & buatRekapLaporan: stok masuk, barang tidak laku, dan rekonsiliasi 0 selisih
ℹ pass 8 | fail 0
```
