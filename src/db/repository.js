/**
 * Repositori SQL Lengkap MIG Cafe (Cloudflare D1 & SQLite)
 * Mencakup:
 * 1. Kasir POS + Proteksi Stok Kosong + Harga Paket Bulat + Gabung Bayar Piutang + Deposit
 * 2. Batal (Void) Nota Transaksi (otomatis kembalikan stok, piutang, dan saldo deposit)
 * 3. Stok & Vendor Harian + Barang Tidak Laku + Exp/Rusak/Hilang + Bahan Baku Operasional
 * 4. Tutup Kasir Sore (1-klik reset sisa barang Harian) & Cut-Off Akhir Bulan (Sisa Akhir Bulan = Awal Bulan Baru)
 * 5. Uang Muka (UM) Mingguan vs Realisasi Belanja
 * 6. Rekap Margin, Kartu Stok Bulanan, & Matriks QRIS Nama x Tanggal
 */

const {
  hitungPembayaranTransaksi,
  alokasiPelunasanPiutang,
  prosesMutasiStok
} = require('../core/logic');

function waktuWIB() {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  const iso = now.toISOString();
  return {
    tanggal: iso.slice(0, 10),
    periode: iso.slice(0, 7),
    waktu: iso.slice(11, 19),
    stamp: iso.replace(/[-:T]/g, '').slice(0, 14)
  };
}

/**
 * Mengonversi baris SQL `produk` (snake_case) ke properti yang ramah UI & modul logic.
 */
function mapProdukRow(r) {
  if (!r) return null;
  return {
    Kode: r.kode,
    Kategori: r.kategori,
    Tipe_Stok: r.tipe_stok,
    Vendor: r.vendor,
    Nama_Produk: r.nama_produk,
    Harga_Beli: Number(r.harga_beli) || 0,
    Harga_Jual: Number(r.harga_jual) || 0,
    Isi_Paket: r.isi_paket ?? '',
    Harga_Paket: r.harga_paket ?? '',
    Stok_Awal_Bulan: Number(r.stok_awal_bulan) || 0,
    Stok_Saat_Ini: Number(r.stok_saat_ini) || 0,
    Periode_Aktif: r.periode_aktif || ''
  };
}

function createRepository(db) {
  return {
    /**
     * Mengambil data awal dashboard untuk Kasir, Stok, Piutang, dan Uang Muka.
     */
    async ambilDataAwal() {
      const { tanggal, periode } = waktuWIB();
      const [produkRows, pelangganRows, piutangRows, trxRows, umList] = await Promise.all([
        db.all('SELECT * FROM produk WHERE aktif = 1 ORDER BY CASE tipe_stok WHEN \'HARIAN\' THEN 1 WHEN \'KONSINYASI\' THEN 2 WHEN \'STOK\' THEN 3 ELSE 4 END, kategori, nama_produk'),
        db.all('SELECT * FROM pelanggan ORDER BY CASE tipe WHEN \'Departemen\' THEN 0 ELSE 1 END, nama'),
        db.all("SELECT * FROM piutang WHERE status = 'BELUM_LUNAS' AND sisa_piutang > 0 ORDER BY tgl_beli ASC, id_piutang ASC"),
        db.all('SELECT * FROM transaksi WHERE tanggal = ? ORDER BY waktu DESC, id_trx DESC', [tanggal]),
        this.ambilDaftarUangMuka()
      ]);

      return {
        tanggalHariIni: tanggal,
        periodeHariIni: periode,
        produk: produkRows.map(mapProdukRow),
        pelanggan: pelangganRows.map(c => ({
          ID_Pelanggan: c.id_pelanggan,
          Nama: c.nama,
          Tipe: c.tipe,
          Saldo_Deposit: Number(c.saldo_deposit) || 0,
          Total_Piutang_Aktif: Number(c.total_piutang_aktif) || 0,
          Catatan: c.catatan || ''
        })),
        piutangAktif: piutangRows.map(p => ({
          ID_Piutang: p.id_piutang,
          Tgl_Beli: p.tgl_beli,
          ID_Trx: p.id_trx,
          Nama_Pelanggan: p.nama_pelanggan,
          Tipe_Pelanggan: p.tipe_pelanggan,
          Rincian: p.rincian,
          Nominal_Piutang: Number(p.nominal_piutang) || 0,
          Nominal_Terbayar: Number(p.nominal_terbayar) || 0,
          Sisa_Piutang: Number(p.sisa_piutang) || 0,
          Status: p.status
        })),
        transaksiHariIni: trxRows.map(t => ({
          ID_Trx: t.id_trx,
          Tanggal: t.tanggal,
          Waktu: t.waktu,
          Nama_Pelanggan: t.nama_pelanggan,
          Tipe_Pelanggan: t.tipe_pelanggan,
          Rincian_Ringkas: t.rincian_ringkas,
          Total_Belanja: Number(t.total_belanja) || 0,
          Bayar_Piutang_Lama: Number(t.bayar_piutang_lama) || 0,
          Total_Tagihan: Number(t.total_tagihan) || 0,
          Metode_Bayar: t.metode_bayar,
          Nominal_QRIS: Number(t.nominal_qris) || 0,
          Masuk_Piutang_Baru: Number(t.masuk_piutang_baru) || 0,
          Status_Trx: t.status_trx
        })),
        uangMukaList: umList
      };
    },

    /**
     * Menyimpan transaksi kasir baru dengan proteksi stok kosong & persamaan rekonsiliasi 0 selisih.
     */
    async simpanTransaksi(payload) {
      const { tanggal, waktu, stamp } = waktuWIB();
      const tglTrx = payload.tanggal || tanggal;
      const namaPelanggan = String(payload.namaPelanggan || 'UMUM / TUNAI').trim().toUpperCase();

      if (String(payload.metodeBayar).toUpperCase() === 'PIUTANG' && namaPelanggan === 'UMUM / TUNAI') {
        throw new Error('Untuk pembayaran Piutang/Kasbon, wajib mengisi Nama Pembeli!');
      }

      let pelanggan = await db.first('SELECT * FROM pelanggan WHERE nama = ?', [namaPelanggan]);
      const batchOps = [];

      if (!pelanggan) {
        const countRow = await db.first('SELECT COUNT(*) AS cnt FROM pelanggan');
        const idBaru = `CUST-${String((Number(countRow?.cnt) || 0) + 1).padStart(3, '0')}`;
        const tipeBaru = (namaPelanggan.includes('OWL') || namaPelanggan.includes('MEETING')) ? 'Departemen' : 'Karyawan';
        pelanggan = { id_pelanggan: idBaru, nama: namaPelanggan, tipe: tipeBaru, saldo_deposit: 0, total_piutang_aktif: 0 };
        batchOps.push({
          sql: 'INSERT INTO pelanggan (id_pelanggan, nama, tipe, saldo_deposit, total_piutang_aktif, catatan) VALUES (?, ?, ?, 0, 0, ?)',
          params: [idBaru, namaPelanggan, tipeBaru, 'Ditambahkan otomatis dari kasir']
        });
      }

      const itemsLengkap = [];
      for (const it of (payload.items || [])) {
        const prodRow = await db.first('SELECT * FROM produk WHERE kode = ?', [String(it.kode)]);
        if (!prodRow) throw new Error(`Produk ${it.kode} tidak ditemukan.`);
        const prod = mapProdukRow(prodRow);
        const qtyReq = Math.floor(Number(it.qty) || 0);

        // Proteksi Stok Kosong (kecuali kasir centang paksa jual saat stok fisik ada namun belum sempat diinput)
        if (!payload.izinkanStokKosong && prod.Stok_Saat_Ini < qtyReq) {
          throw new Error(
            `Stok "${prod.Nama_Produk}" di sistem sisa ${prod.Stok_Saat_Ini} pcs (mau dijual ${qtyReq} pcs). Input stok masuk pagi dulu, atau centang "Tetap Jual Walau Stok 0" jika barang fisiknya ada.`
          );
        }

        itemsLengkap.push({
          produk: prod,
          qty: qtyReq,
          hargaManual: it.hargaManual,
          catatan: it.catatan || ''
        });
      }

      const hasil = hitungPembayaranTransaksi({
        items: itemsLengkap,
        diskonPotongan: payload.diskonPotongan || 0,
        bayarPiutangLama: payload.bayarPiutangLama || 0,
        metodeBayar: payload.metodeBayar || 'QRIS',
        nominalQRIS: payload.nominalQRIS,
        nominalTunai: payload.nominalTunai,
        pakaiDeposit: payload.pakaiDeposit,
        saldoDepositTersedia: Number(pelanggan.saldo_deposit) || 0,
        simpanKembalianKeDeposit: Boolean(payload.simpanKembalianKeDeposit)
      });

      const idTrx = `TRX-${stamp}-${Math.floor(100 + Math.random() * 900)}`;

      // 1. Potong stok produk & insert detail_transaksi
      for (const d of hasil.detailItems) {
        batchOps.push({
          sql: 'UPDATE produk SET stok_saat_ini = MAX(0, stok_saat_ini - ?) WHERE kode = ?',
          params: [d.qty, d.kodeProduk]
        });
        batchOps.push({
          sql: `INSERT INTO detail_transaksi
                (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AKTIF', ?)`,
          params: [
            idTrx, tglTrx, namaPelanggan, d.kodeProduk, d.namaProduk, d.kategori, d.vendor,
            d.qty, d.hargaBeliSatuan, d.subtotalHPP, d.hargaJualEfektif, d.subtotalJual, d.catatanItem
          ]
        });
      }

      // 2. Insert transaksi utama
      batchOps.push({
        sql: `INSERT INTO transaksi
              (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AKTIF', ?)`,
        params: [
          idTrx, tglTrx, waktu, namaPelanggan, pelanggan.tipe, hasil.rincianRingkas,
          hasil.subtotalBelanja, hasil.diskonPotongan, hasil.totalBelanja, hasil.bayarPiutangLama,
          hasil.totalTagihan, hasil.metodeBayar, hasil.nominalQRIS, hasil.nominalTunai,
          hasil.pakaiDeposit, hasil.masukPiutangBaru, hasil.kelebihanKeDeposit,
          hasil.totalHPP, hasil.margin, payload.catatan || ''
        ]
      });

      // 3. Bila sekalian melunasi piutang lama
      let aktualPelunasanLama = 0;
      if (hasil.bayarPiutangLama > 0) {
        const openRows = await db.all(
          "SELECT * FROM piutang WHERE nama_pelanggan = ? AND status = 'BELUM_LUNAS' AND sisa_piutang > 0 ORDER BY tgl_beli ASC",
          [namaPelanggan]
        );
        const mappedOpen = openRows.map(r => ({
          ID_Piutang: r.id_piutang,
          Tgl_Beli: r.tgl_beli,
          Nama_Pelanggan: r.nama_pelanggan,
          Nominal_Piutang: r.nominal_piutang,
          Nominal_Terbayar: r.nominal_terbayar,
          Sisa_Piutang: r.sisa_piutang,
          Status: r.status,
          Tgl_Lunas: r.tgl_lunas
        }));
        const alok = alokasiPelunasanPiutang(mappedOpen, namaPelanggan, hasil.bayarPiutangLama, tglTrx, hasil.metodeBayar);
        aktualPelunasanLama = alok.totalTerbayar;

        for (const pUpd of alok.piutangDiupdate) {
          batchOps.push({
            sql: 'UPDATE piutang SET nominal_terbayar = ?, sisa_piutang = ?, status = ?, tgl_lunas = ?, metode_pelunasan = ? WHERE id_piutang = ?',
            params: [pUpd.Nominal_Terbayar, pUpd.Sisa_Piutang, pUpd.Status, pUpd.Tgl_Lunas, pUpd.Metode_Pelunasan, pUpd.ID_Piutang]
          });
        }
      }

      // 4. Bila menimbulkan piutang baru
      if (hasil.masukPiutangBaru > 0) {
        const idPtg = `PTG-${stamp}-${Math.floor(10 + Math.random() * 89)}`;
        batchOps.push({
          sql: `INSERT INTO piutang
                (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
                VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'BELUM_LUNAS', '', '', ?)`,
          params: [idPtg, tglTrx, idTrx, namaPelanggan, pelanggan.tipe, hasil.rincianRingkas, hasil.masukPiutangBaru, hasil.masukPiutangBaru, payload.catatan || '']
        });
      }

      // 5. Update saldo deposit & total piutang aktif pelanggan
      const depBaru = Math.max(0, (Number(pelanggan.saldo_deposit) || 0) - hasil.pakaiDeposit + hasil.kelebihanKeDeposit);
      const ptgBaru = Math.max(0, (Number(pelanggan.total_piutang_aktif) || 0) - aktualPelunasanLama + hasil.masukPiutangBaru);
      batchOps.push({
        sql: 'UPDATE pelanggan SET saldo_deposit = ?, total_piutang_aktif = ? WHERE nama = ?',
        params: [depBaru, ptgBaru, namaPelanggan]
      });

      await db.batch(batchOps);

      return {
        ok: true,
        idTrx,
        hasil,
        pesan: `Transaksi ${idTrx} (${namaPelanggan}) berhasil disimpan!`
      };
    },

    /**
     * Membatalkan (Void) nota transaksi yang salah input:
     * Mengembalikan stok produk, membatalkan piutang baru dari nota tersebut, dan mengembalikan saldo deposit pelanggan.
     */
    async batalkanTransaksi(idTrx, alasan = 'Salah input kasir') {
      const trx = await db.first('SELECT * FROM transaksi WHERE id_trx = ?', [String(idTrx)]);
      if (!trx) throw new Error('Nota transaksi tidak ditemukan.');
      if (trx.status_trx === 'BATAL') throw new Error('Nota ini sudah pernah dibatalkan sebelumnya.');
      if (Number(trx.bayar_piutang_lama) > 0) {
        throw new Error('Nota yang mengandung pelunasan piutang lama tidak bisa di-void otomatis agar histori cicilan tetap rapi.');
      }

      const details = await db.all('SELECT * FROM detail_transaksi WHERE id_trx = ? AND status_item = \'AKTIF\'', [String(idTrx)]);
      const piutangNota = await db.first('SELECT * FROM piutang WHERE id_trx = ?', [String(idTrx)]);
      if (piutangNota && Number(piutangNota.nominal_terbayar) > 0) {
        throw new Error('Nota piutang ini sudah pernah dicicil/dilunasi sehingga tidak bisa dibatalkan.');
      }

      const batchOps = [
        {
          sql: "UPDATE transaksi SET status_trx = 'BATAL', catatan = ? WHERE id_trx = ?",
          params: [`[BATAL: ${alasan}] ${trx.catatan || ''}`.trim(), trx.id_trx]
        },
        {
          sql: "UPDATE detail_transaksi SET status_item = 'BATAL' WHERE id_trx = ?",
          params: [trx.id_trx]
        }
      ];

      // Kembalikan stok semua item yang dibeli pada nota tersebut
      for (const d of details) {
        batchOps.push({
          sql: 'UPDATE produk SET stok_saat_ini = stok_saat_ini + ? WHERE kode = ?',
          params: [Number(d.qty) || 0, d.kode_produk]
        });
      }

      // Batalkan piutang baru bila nota tadi adalah kasbon
      if (piutangNota) {
        batchOps.push({
          sql: "UPDATE piutang SET status = 'BATAL', sisa_piutang = 0, keterangan = ? WHERE id_piutang = ?",
          params: [`Dibatalkan bersama ${trx.id_trx}`, piutangNota.id_piutang]
        });
      }

      // Kembalikan saldo deposit & piutang aktif pelanggan
      const pel = await db.first('SELECT * FROM pelanggan WHERE nama = ?', [trx.nama_pelanggan]);
      if (pel) {
        const depPulih = Math.max(0, (Number(pel.saldo_deposit) || 0) + (Number(trx.pakai_deposit) || 0) - (Number(trx.kelebihan_ke_deposit) || 0));
        const ptgPulih = Math.max(0, (Number(pel.total_piutang_aktif) || 0) - (Number(trx.masuk_piutang_baru) || 0));
        batchOps.push({
          sql: 'UPDATE pelanggan SET saldo_deposit = ?, total_piutang_aktif = ? WHERE nama = ?',
          params: [depPulih, ptgPulih, trx.nama_pelanggan]
        });
      }

      await db.batch(batchOps);
      return { ok: true, pesan: `Nota ${idTrx} berhasil dibatalkan dan stok produk telah dikembalikan.` };
    },

    /**
     * Melunasi piutang pelanggan (FIFO atau nota spesifik).
     */
    async lunasiPiutang(payload) {
      const { tanggal, waktu, stamp } = waktuWIB();
      const tglLunas = payload.tanggal || tanggal;
      const namaPelanggan = String(payload.namaPelanggan || '').trim().toUpperCase();
      const nominalBayar = Math.round(Number(payload.nominalBayar) || 0);
      const metode = String(payload.metode || 'QRIS').toUpperCase();

      if (!namaPelanggan || nominalBayar <= 0) {
        throw new Error('Nama pelanggan dan nominal pelunasan wajib diisi.');
      }

      const openRows = await db.all(
        "SELECT * FROM piutang WHERE nama_pelanggan = ? AND status = 'BELUM_LUNAS' AND sisa_piutang > 0 ORDER BY tgl_beli ASC",
        [namaPelanggan]
      );
      const mapped = openRows.map(r => ({
        ID_Piutang: r.id_piutang,
        Tgl_Beli: r.tgl_beli,
        Nama_Pelanggan: r.nama_pelanggan,
        Nominal_Piutang: r.nominal_piutang,
        Nominal_Terbayar: r.nominal_terbayar,
        Sisa_Piutang: r.sisa_piutang,
        Status: r.status,
        Tgl_Lunas: r.tgl_lunas
      }));

      const alok = alokasiPelunasanPiutang(mapped, namaPelanggan, nominalBayar, tglLunas, metode, payload.idPiutang || '');
      if (alok.totalTerbayar <= 0) throw new Error('Tidak ditemukan piutang aktif untuk pelanggan tersebut.');

      const pel = await db.first('SELECT * FROM pelanggan WHERE nama = ?', [namaPelanggan]);
      if (metode === 'DEPOSIT' && (!pel || Number(pel.saldo_deposit) < alok.totalTerbayar)) {
        throw new Error('Saldo deposit pelanggan tidak mencukupi untuk melunasi nominal tersebut.');
      }

      const batchOps = [];
      for (const pUpd of alok.piutangDiupdate) {
        batchOps.push({
          sql: 'UPDATE piutang SET nominal_terbayar = ?, sisa_piutang = ?, status = ?, tgl_lunas = ?, metode_pelunasan = ? WHERE id_piutang = ?',
          params: [pUpd.Nominal_Terbayar, pUpd.Sisa_Piutang, pUpd.Status, pUpd.Tgl_Lunas, pUpd.Metode_Pelunasan, pUpd.ID_Piutang]
        });
      }

      const idTrx = `PAY-${stamp}-${Math.floor(10 + Math.random() * 89)}`;
      const lebihDep = metode === 'DEPOSIT' ? 0 : alok.sisaLebihBayar;
      batchOps.push({
        sql: `INSERT INTO transaksi
              (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
              VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 'AKTIF', ?)`,
        params: [
          idTrx, tglLunas, waktu, namaPelanggan, pel ? pel.tipe : 'Karyawan',
          `PELUNASAN PIUTANG (${alok.piutangDiupdate.length} nota)`,
          alok.totalTerbayar, alok.totalTerbayar, metode,
          metode === 'QRIS' ? nominalBayar : 0,
          metode === 'TUNAI' ? nominalBayar : 0,
          metode === 'DEPOSIT' ? alok.totalTerbayar : 0,
          lebihDep,
          payload.keterangan || 'Pelunasan piutang'
        ]
      });

      if (pel) {
        const depBaru = Math.max(0, (Number(pel.saldo_deposit) || 0) - (metode === 'DEPOSIT' ? alok.totalTerbayar : 0) + lebihDep);
        const ptgBaru = Math.max(0, (Number(pel.total_piutang_aktif) || 0) - alok.totalTerbayar);
        batchOps.push({
          sql: 'UPDATE pelanggan SET saldo_deposit = ?, total_piutang_aktif = ? WHERE nama = ?',
          params: [depBaru, ptgBaru, namaPelanggan]
        });
      }

      await db.batch(batchOps);
      return {
        ok: true,
        totalTerbayar: alok.totalTerbayar,
        sisaLebihBayar: lebihDep,
        pesan: `Pelunasan Rp${alok.totalTerbayar.toLocaleString('id-ID')} (${namaPelanggan}) berhasil dicatat!`
      };
    },

    /**
     * Menyimpan mutasi stok batch:
     * Mendukung STOK_MASUK, RESTOCK, BARANG_TIDAK_LAKU, EXP_RUSAK_HILANG, PEMAKAIAN_BAHAN, dan KOREKSI.
     */
    async simpanMutasiStok(payload) {
      const { tanggal, waktu, stamp } = waktuWIB();
      const tgl = payload.tanggal || tanggal;
      const jenis = String(payload.jenisMutasi || 'STOK_MASUK').toUpperCase();
      const jenisUntukLogic = (jenis === 'EXP_RUSAK_HILANG' || jenis === 'PEMAKAIAN_BAHAN') ? 'BARANG_TIDAK_LAKU' : jenis;

      const batchOps = [];
      let counter = 0;
      const randTag = Math.floor(1000 + Math.random() * 9000);

      for (const it of (payload.items || [])) {
        const prodRow = await db.first('SELECT * FROM produk WHERE kode = ?', [String(it.kode)]);
        if (!prodRow) continue;
        const prod = mapProdukRow(prodRow);
        const res = prosesMutasiStok(prod, jenisUntukLogic, it.qty, it.hargaBeliBaru);

        batchOps.push({
          sql: 'UPDATE produk SET harga_beli = ?, stok_saat_ini = ? WHERE kode = ?',
          params: [res.hargaBeliDipakai, res.stokBaru, prod.Kode]
        });
        batchOps.push({
          sql: `INSERT INTO mutasi_stok
                (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            `STK-${stamp}-${randTag}-${++counter}`, tgl, waktu, jenis,
            prod.Kode, prod.Nama_Produk, prod.Kategori, prod.Vendor || '-',
            res.selisihQty, res.hargaBeliDipakai, res.totalHPP,
            it.keterangan || payload.keterangan || ''
          ]
        });
      }

      if (batchOps.length === 0) throw new Error('Pilih minimal 1 barang yang valid.');
      await db.batch(batchOps);

      return {
        ok: true,
        jumlahItem: counter,
        pesan: `${counter} produk berhasil diperbarui (${jenis}).`
      };
    },

    /**
     * 1-Klik Tutup Kasir Sore:
     * Semua sisa stok produk bertipe HARIAN / KONSINYASI otomatis dicatat sebagai BARANG_TIDAK_LAKU
     * dan direset ke 0 untuk besok pagi, sedangkan barang STOK (Jajanan & Es Krim) tetap utuh!
     */
    async tutupKasirSore(tanggalInput) {
      const { tanggal, waktu, stamp } = waktuWIB();
      const tgl = tanggalInput || tanggal;
      const sisaHarian = await db.all(
        "SELECT * FROM produk WHERE aktif = 1 AND tipe_stok IN ('HARIAN', 'KONSINYASI') AND stok_saat_ini > 0"
      );

      if (sisaHarian.length === 0) {
        return { ok: true, jumlahDireset: 0, pesan: 'Semua menu harian & konsinyasi sudah habis (0 sisa). Siap untuk besok!' };
      }

      const batchOps = [];
      let idx = 0;
      const randClose = Math.floor(1000 + Math.random() * 9000);
      for (const r of sisaHarian) {
        const sisa = Number(r.stok_saat_ini) || 0;
        const hb = Number(r.harga_beli) || 0;
        batchOps.push({
          sql: 'UPDATE produk SET stok_saat_ini = 0 WHERE kode = ?',
          params: [r.kode]
        });
        batchOps.push({
          sql: `INSERT INTO mutasi_stok
                (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
                VALUES (?, ?, ?, 'BARANG_TIDAK_LAKU', ?, ?, ?, ?, ?, ?, ?, 'Otomatis Tutup Kasir Sore')`,
          params: [`CLS-${stamp}-${randClose}-${++idx}`, tgl, waktu, r.kode, r.nama_produk, r.kategori, r.vendor, -sisa, hb, sisa * hb]
        });
      }

      await db.batch(batchOps);
      return {
        ok: true,
        jumlahDireset: sisaHarian.length,
        pesan: `Tutup Kasir Sore selesai: ${sisaHarian.length} menu harian dicatat tidak laku & direset ke 0. Stok Jajanan & Es Krim tetap aman!`
      };
    },

    /**
     * Cut-Off Persediaan Akhir Bulan -> Awal Bulan Baru:
     * Mengunci Kartu Stok bulan `periodeTutup` (YYYY-MM), menjadikan `stok_saat_ini` pada barang `STOK` & `OPERASIONAL`
     * sebagai `stok_awal_bulan` di `periodeBaru`, dan mereset barang `HARIAN` ke 0.
     */
    async tutupBukuBulanan(periodeTutup, periodeBaru) {
      if (!/^\d{4}-\d{2}$/.test(periodeTutup) || !/^\d{4}-\d{2}$/.test(periodeBaru)) {
        throw new Error('Format periode harus YYYY-MM (contoh: 2026-12 ke 2027-01).');
      }
      if (periodeBaru <= periodeTutup) {
        throw new Error('Periode bulan baru harus setelah periode bulan yang ditutup.');
      }

      const { tanggal } = waktuWIB();
      const kartu = await this.ambilKartuStokBulanan(periodeTutup);
      const batchOps = [];

      for (const item of kartu.items) {
        const terbawa = (item.tipeStok === 'STOK' || item.tipeStok === 'OPERASIONAL') ? item.stokAkhir : 0;

        batchOps.push({
          sql: `INSERT OR REPLACE INTO snapshot_persediaan_bulanan
                (periode_tutup, periode_baru, tgl_proses, kode_produk, nama_produk, kategori, tipe_stok, stok_awal_bulan, qty_masuk, qty_terjual, qty_rusak_tdk_laku, stok_akhir_bulan, stok_awal_bulan_baru, harga_beli_satuan, nilai_persediaan_akhir)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            periodeTutup, periodeBaru, tanggal, item.kode, item.namaProduk, item.kategori, item.tipeStok,
            item.stokAwalBulan, item.qtyMasuk, item.qtyTerjual, item.qtyRusakTdkLaku,
            item.stokAkhir, terbawa, item.hargaBeli, terbawa * item.hargaBeli
          ]
        });

        batchOps.push({
          sql: 'UPDATE produk SET stok_awal_bulan = ?, stok_saat_ini = ?, periode_aktif = ? WHERE kode = ?',
          params: [terbawa, terbawa, periodeBaru, item.kode]
        });
      }

      await db.batch(batchOps);
      return {
        ok: true,
        periodeTutup,
        periodeBaru,
        totalNilaiCarryOver: kartu.totalNilaiPersediaanAkhir,
        pesan: `Tutup Buku ${periodeTutup} selesai! Sisa persediaan senilai Rp${kartu.totalNilaiPersediaanAkhir.toLocaleString('id-ID')} resmi menjadi Saldo Awal Persediaan bulan ${periodeBaru}.`
      };
    },

    /**
     * Mengambil Kartu Stok Bulanan (live untuk periode berjalan, atau dari arsip snapshot bila bulan tersebut sudah di-cut-off).
     */
    async ambilKartuStokBulanan(periode) {
      const targetPeriode = periode || waktuWIB().periode;

      // Cek apakah bulan ini sudah punya snapshot tutup buku resmi (kecuali memang periode aktif saat ini)
      const produkAktif = await db.all('SELECT * FROM produk WHERE aktif = 1 ORDER BY kategori, nama_produk');
      const periodeBerjalan = produkAktif[0]?.periode_aktif || waktuWIB().periode;

      if (targetPeriode !== periodeBerjalan) {
        const snapRows = await db.all(
          'SELECT * FROM snapshot_persediaan_bulanan WHERE periode_tutup = ? ORDER BY kategori, nama_produk',
          [targetPeriode]
        );
        if (snapRows.length > 0) {
          const items = snapRows.map(s => ({
            kode: s.kode_produk,
            namaProduk: s.nama_produk,
            kategori: s.kategori,
            tipeStok: s.tipe_stok,
            stokAwalBulan: Number(s.stok_awal_bulan) || 0,
            qtyMasuk: Number(s.qty_masuk) || 0,
            qtyTerjual: Number(s.qty_terjual) || 0,
            qtyRusakTdkLaku: Number(s.qty_rusak_tdk_laku) || 0,
            stokAkhir: Number(s.stok_akhir_bulan) || 0,
            stokAwalBulanBaru: Number(s.stok_awal_bulan_baru) || 0,
            hargaBeli: Number(s.harga_beli_satuan) || 0,
            nilaiPersediaan: Number(s.nilai_persediaan_akhir) || 0
          }));
          const totalNilai = items.reduce((a, b) => a + b.nilaiPersediaan, 0);
          return { periode: targetPeriode, sumber: 'SNAPSHOT_ARSIP', totalNilaiPersediaanAkhir: totalNilai, items };
        }
      }

      // Hitung live dari mutasi_stok & detail_transaksi pada bulan `targetPeriode`
      const prefix = `${targetPeriode}-%`;
      const [mutasiRows, jualRows] = await Promise.all([
        db.all('SELECT kode_produk, jenis_mutasi, SUM(qty) AS total_qty FROM mutasi_stok WHERE tanggal LIKE ? GROUP BY kode_produk, jenis_mutasi', [prefix]),
        db.all("SELECT kode_produk, SUM(qty) AS total_jual FROM detail_transaksi WHERE tanggal LIKE ? AND status_item = 'AKTIF' GROUP BY kode_produk", [prefix])
      ]);

      const masukMap = {};
      const rusakMap = {};
      for (const m of mutasiRows) {
        const q = Number(m.total_qty) || 0;
        if (m.jenis_mutasi === 'STOK_MASUK' || m.jenis_mutasi === 'RESTOCK' || (m.jenis_mutasi === 'KOREKSI' && q > 0)) {
          masukMap[m.kode_produk] = (masukMap[m.kode_produk] || 0) + q;
        } else {
          rusakMap[m.kode_produk] = (rusakMap[m.kode_produk] || 0) + Math.abs(q);
        }
      }

      const jualMap = {};
      for (const j of jualRows) {
        jualMap[j.kode_produk] = Number(j.total_jual) || 0;
      }

      let totalNilaiPersediaanAkhir = 0;
      const items = produkAktif.map(p => {
        const stokAkhir = Number(p.stok_saat_ini) || 0;
        const hb = Number(p.harga_beli) || 0;
        const nilai = (p.tipe_stok === 'STOK' || p.tipe_stok === 'OPERASIONAL') ? stokAkhir * hb : 0;
        totalNilaiPersediaanAkhir += nilai;
        return {
          kode: p.kode,
          namaProduk: p.nama_produk,
          kategori: p.kategori,
          tipeStok: p.tipe_stok,
          stokAwalBulan: Number(p.stok_awal_bulan) || 0,
          qtyMasuk: masukMap[p.kode] || 0,
          qtyTerjual: jualMap[p.kode] || 0,
          qtyRusakTdkLaku: rusakMap[p.kode] || 0,
          stokAkhir,
          stokAwalBulanBaru: (p.tipe_stok === 'STOK' || p.tipe_stok === 'OPERASIONAL') ? stokAkhir : 0,
          hargaBeli: hb,
          nilaiPersediaan: nilai
        };
      });

      return { periode: targetPeriode, sumber: 'LIVE_BERJALAN', totalNilaiPersediaanAkhir, items };
    },

    /**
     * Menambah atau memperbarui produk / menu jualan / bahan baku operasional.
     */
    async simpanProdukBaruAtauEdit(data) {
      const namaClean = String(data.namaProduk || '').trim().toUpperCase();
      if (!namaClean) throw new Error('Nama menu / produk wajib diisi.');

      const kategori = String(data.kategori || 'Reguler - Lunch');
      const tipeStok = kategori.includes('Operasional') ? 'OPERASIONAL'
        : kategori.includes('Persediaan') ? 'STOK'
        : kategori.includes('Konsinyasi') ? 'KONSINYASI' : 'HARIAN';
      const vendor = String(data.vendor || 'SYIFA').trim().toUpperCase() || '-';
      const hb = Math.max(0, Math.round(Number(data.hargaBeli) || 0));
      const hj = tipeStok === 'OPERASIONAL' ? 0 : Math.max(0, Math.round(Number(data.hargaJual) || 0));
      if (tipeStok !== 'OPERASIONAL' && hj <= 0) {
        throw new Error('Harga jual satuan wajib diisi lebih dari Rp 0 untuk menu jualan.');
      }

      const isiPaket = Number(data.isiPaket) > 1 ? Math.floor(Number(data.isiPaket)) : null;
      const hargaPaket = isiPaket && Number(data.hargaPaket) > 0 ? Math.round(Number(data.hargaPaket)) : null;
      const stok = Math.max(0, Math.round(Number(data.stokAwal) || 0));
      const { tanggal, waktu, periode, stamp } = waktuWIB();

      if (data.kode) {
        await db.run(
          'UPDATE produk SET kategori=?, tipe_stok=?, vendor=?, nama_produk=?, harga_beli=?, harga_jual=?, isi_paket=?, harga_paket=?, stok_saat_ini=?, aktif=1 WHERE kode=?',
          [kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stok, data.kode]
        );
        return { ok: true, kode: data.kode, pesan: `Menu "${namaClean}" berhasil diperbarui!` };
      }

      // Cek apakah nama menu + vendor sudah pernah ada sebelumnya
      const sudahAda = await db.first(
        'SELECT kode, aktif FROM produk WHERE nama_produk = ? AND vendor = ?',
        [namaClean, vendor]
      );
      if (sudahAda && Number(sudahAda.aktif) === 1) {
        throw new Error(`Menu "${namaClean}" (${vendor}) sudah terdaftar dengan kode ${sudahAda.kode}. Gunakan tombol Edit jika ingin mengubah harga/stok.`);
      }
      if (sudahAda && Number(sudahAda.aktif) === 0) {
        await db.run(
          'UPDATE produk SET kategori=?, tipe_stok=?, vendor=?, nama_produk=?, harga_beli=?, harga_jual=?, isi_paket=?, harga_paket=?, stok_saat_ini=?, aktif=1 WHERE kode=?',
          [kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stok, sudahAda.kode]
        );
        return { ok: true, kode: sudahAda.kode, pesan: `Menu "${namaClean}" (${sudahAda.kode}) diaktifkan kembali & diperbarui!` };
      }

      const cntRow = await db.first('SELECT COUNT(*) AS cnt FROM produk');
      const prefix = tipeStok === 'OPERASIONAL' ? 'OPR'
        : kategori.includes('Snack') ? 'SNK'
        : kategori.includes('Lunch') ? 'LNC'
        : kategori.includes('Ice') ? 'ICE'
        : kategori.includes('Meeting') ? 'MTG'
        : kategori.includes('Konsinyasi') ? 'KNS' : 'JJN';

      let urut = (Number(cntRow?.cnt) || 0) + 1;
      let kodeBaru = `${prefix}-${String(urut).padStart(3, '0')}`;
      while (await db.first('SELECT kode FROM produk WHERE kode = ?', [kodeBaru])) {
        urut += 1;
        kodeBaru = `${prefix}-${String(urut).padStart(3, '0')}`;
      }

      const catatBelanja = Boolean(data.catatBelanjaHariIni) && stok > 0;
      const stokAwalBulan = catatBelanja ? 0 : (tipeStok === 'STOK' || tipeStok === 'OPERASIONAL' ? stok : 0);

      await db.run(
        `INSERT INTO produk (kode, kategori, tipe_stok, vendor, nama_produk, harga_beli, harga_jual, isi_paket, harga_paket, stok_awal_bulan, stok_saat_ini, periode_aktif, aktif)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [kodeBaru, kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stokAwalBulan, stok, periode]
      );

      if (catatBelanja) {
        const randTag = Math.floor(1000 + Math.random() * 9000);
        const idLog = `STK-${stamp}-${randTag}-NEW`;
        await db.run(
          `INSERT INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
           VALUES (?, ?, ?, 'STOK_MASUK', ?, ?, ?, ?, ?, ?, ?, 'Stok awal menu baru')`,
          [idLog, tanggal, waktu, kodeBaru, namaClean, kategori, vendor, stok, hb, stok * hb]
        );
      }

      return { ok: true, kode: kodeBaru, pesan: `Menu baru "${namaClean}" (${kodeBaru}) berhasil ditambahkan!` };
    },

    /**
     * Menonaktifkan (menyembunyikan) menu dari kasir & daftar aktif tanpa merusak histori transaksi lama.
     */
    async hapusProduk(data) {
      const kode = typeof data === 'string' ? data : String(data?.kode || '').trim();
      if (!kode) throw new Error('Kode menu tidak valid.');
      const prod = await db.first('SELECT kode, nama_produk FROM produk WHERE kode = ?', [kode]);
      if (!prod) throw new Error('Menu tidak ditemukan.');

      await db.run('UPDATE produk SET aktif = 0 WHERE kode = ?', [kode]);
      return { ok: true, kode, pesan: `Menu "${prod.nama_produk}" dinonaktifkan dari daftar kasir.` };
    },

    /**
     * Mencatat atau mengupdate Pengajuan Uang Muka (UM) Mingguan.
     */
    async simpanUangMuka(data) {
      const { tanggal, stamp } = waktuWIB();
      const judul = String(data.judulUm || '').trim();
      const mulai = String(data.tglMulai || '').slice(0, 10);
      const selesai = String(data.tglSelesai || '').slice(0, 10);
      const nominal = Math.max(0, Math.round(Number(data.nominalUm) || 0));

      if (!judul || !mulai || !selesai || nominal <= 0) {
        throw new Error('Judul UM, rentang tanggal pemakaian, dan nominal UM wajib diisi lengkap.');
      }

      const idUm = data.idUm || `UM-${stamp}`;
      await db.run(
        `INSERT OR REPLACE INTO uang_muka (id_um, judul_um, tgl_pengajuan, tgl_mulai_pakai, tgl_selesai_pakai, nominal_um, status_um, catatan)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [idUm, judul, data.tglPengajuan || tanggal, mulai, selesai, nominal, data.statusUm || 'AKTIF', data.catatan || '']
      );

      return { ok: true, idUm, pesan: `Data Uang Muka "${judul}" berhasil disimpan!` };
    },

    /**
     * Mengambil daftar Uang Muka (UM) beserta perhitungan otomatis Realisasi Belanja & Pengembalian/Kekurangan UM.
     */
    async ambilDaftarUangMuka() {
      const umRows = await db.all('SELECT * FROM uang_muka ORDER BY tgl_mulai_pakai DESC, id_um DESC');
      const hasil = [];

      for (const u of umRows) {
        // Realisasi belanja = seluruh stok masuk/restock barang dagangan & bahan operasional pada periode UM tersebut
        const belRow = await db.first(
          `SELECT COALESCE(SUM(total_hpp), 0) AS total_belanja
           FROM mutasi_stok
           WHERE tanggal >= ? AND tanggal <= ? AND jenis_mutasi IN ('STOK_MASUK', 'RESTOCK')`,
          [u.tgl_mulai_pakai, u.tgl_selesai_pakai]
        );
        const realisasiBelanja = Math.round(Number(belRow?.total_belanja) || 0);
        const nominalUm = Math.round(Number(u.nominal_um) || 0);
        const selisihUm = nominalUm - realisasiBelanja;

        hasil.push({
          idUm: u.id_um,
          judulUm: u.judul_um,
          tglPengajuan: u.tgl_pengajuan,
          tglMulai: u.tgl_mulai_pakai,
          tglSelesai: u.tgl_selesai_pakai,
          nominalUm,
          realisasiBelanja,
          selisihUm, // Positif = Pengembalian Sisa UM ke Kantor; Negatif = Kekurangan UM (Reimburse)
          statusSelisih: selisihUm >= 0 ? 'PENGEMBALIAN_UM' : 'KEKURANGAN_UM',
          statusUm: u.status_um,
          catatan: u.catatan || ''
        });
      }
      return hasil;
    },

    /**
     * Menyusun Laporan Rekap Lengkap + Matriks QRIS Nama x Tanggal (seperti sheet QRIS NOVEMBER).
     */
    async ambilLaporanRekap(tanggalMulai, tanggalSelesai) {
      const mulai = tanggalMulai || `${waktuWIB().periode}-01`;
      const selesai = tanggalSelesai || waktuWIB().tanggal;

      const [trxRows, detailRows, mutasiRows, piutangRows] = await Promise.all([
        db.all("SELECT * FROM transaksi WHERE tanggal >= ? AND tanggal <= ? AND status_trx = 'AKTIF' ORDER BY tanggal DESC, waktu DESC", [mulai, selesai]),
        db.all("SELECT * FROM detail_transaksi WHERE tanggal >= ? AND tanggal <= ? AND status_item = 'AKTIF'", [mulai, selesai]),
        db.all('SELECT * FROM mutasi_stok WHERE tanggal >= ? AND tanggal <= ?', [mulai, selesai]),
        db.all("SELECT * FROM piutang WHERE status = 'BELUM_LUNAS'")
      ]);

      let totalPenjualan = 0;
      let totalHPP = 0;
      let totalMargin = 0;
      let totalQRIS = 0;
      let totalTunai = 0;
      let totalPakaiDeposit = 0;
      let totalPiutangBaru = 0;
      let totalBayarPiutangLama = 0;
      let totalKelebihanDeposit = 0;

      const tanggalSet = new Set();
      const qrisMatrixMap = {}; // { nama: { total: 0, perTanggal: { '2026-12-01': 25000 } } }

      for (const t of trxRows) {
        const jual = Number(t.total_belanja) || 0;
        const hpp = Number(t.total_hpp) || 0;
        const mrg = Number(t.margin) || 0;
        const qris = Number(t.nominal_qris) || 0;
        const tunai = Number(t.nominal_tunai) || 0;
        const dep = Number(t.pakai_deposit) || 0;
        const ptgBaru = Number(t.masuk_piutang_baru) || 0;
        const byrLama = Number(t.bayar_piutang_lama) || 0;
        const lbhDep = Number(t.kelebihan_ke_deposit) || 0;

        totalPenjualan += jual;
        totalHPP += hpp;
        totalMargin += mrg;
        totalQRIS += qris;
        totalTunai += tunai;
        totalPakaiDeposit += dep;
        totalPiutangBaru += ptgBaru;
        totalBayarPiutangLama += byrLama;
        totalKelebihanDeposit += lbhDep;

        if (qris > 0) {
          tanggalSet.add(t.tanggal);
          if (!qrisMatrixMap[t.nama_pelanggan]) {
            qrisMatrixMap[t.nama_pelanggan] = { nama: t.nama_pelanggan, total: 0, perTanggal: {} };
          }
          qrisMatrixMap[t.nama_pelanggan].total += qris;
          qrisMatrixMap[t.nama_pelanggan].perTanggal[t.tanggal] = (qrisMatrixMap[t.nama_pelanggan].perTanggal[t.tanggal] || 0) + qris;
        }
      }

      const urutanKategori = [
        'Reguler - Snack',
        'Reguler - Lunch',
        'Persediaan - Jajanan',
        'Persediaan - Ice Cream',
        'Meeting - Training',
        'Meeting - OWL',
        'Konsinyasi'
      ];
      const katMap = {};
      urutanKategori.forEach(k => { katMap[k] = { kategori: k, qty: 0, penjualan: 0, hpp: 0, margin: 0 }; });

      const vendorMap = {};
      for (const d of detailRows) {
        const k = d.kategori || 'Persediaan - Jajanan';
        if (!katMap[k]) katMap[k] = { kategori: k, qty: 0, penjualan: 0, hpp: 0, margin: 0 };
        const q = Number(d.qty) || 0;
        const j = Number(d.subtotal_jual) || 0;
        const h = Number(d.subtotal_hpp) || 0;
        katMap[k].qty += q;
        katMap[k].penjualan += j;
        katMap[k].hpp += h;
        katMap[k].margin += (j - h);

        const v = d.vendor || '-';
        if (v !== '-') {
          if (!vendorMap[v]) vendorMap[v] = { vendor: v, qtyTerjual: 0, qtyTidakLaku: 0, nilaiHPP: 0, nilaiJual: 0 };
          vendorMap[v].qtyTerjual += q;
          vendorMap[v].nilaiHPP += h;
          vendorMap[v].nilaiJual += j;
        }
      }

      let biayaBahanDanRusak = 0;
      for (const m of mutasiRows) {
        if (m.jenis_mutasi === 'BARANG_TIDAK_LAKU' || m.jenis_mutasi === 'EXP_RUSAK_HILANG') {
          const v = m.vendor || '-';
          if (!vendorMap[v]) vendorMap[v] = { vendor: v, qtyTerjual: 0, qtyTidakLaku: 0, nilaiHPP: 0, nilaiJual: 0 };
          vendorMap[v].qtyTidakLaku += Math.abs(Number(m.qty) || 0);
          biayaBahanDanRusak += Number(m.total_hpp) || 0;
        } else if (m.jenis_mutasi === 'PEMAKAIAN_BAHAN') {
          biayaBahanDanRusak += Number(m.total_hpp) || 0;
        }
      }

      const rekonsiliasi = (totalQRIS + totalTunai + totalPakaiDeposit + totalPiutangBaru) - totalBayarPiutangLama - totalKelebihanDeposit;
      const selisihRekonsiliasi = rekonsiliasi - totalPenjualan;
      const totalPiutangBelumLunas = piutangRows.reduce((a, p) => a + (Number(p.sisa_piutang) || 0), 0);

      return {
        ringkasan: {
          jumlahTransaksi: trxRows.length,
          totalPenjualan,
          totalHPP,
          totalMarginKotor: totalMargin,
          biayaBahanDanRusak,
          marginBersihOperasional: totalMargin - biayaBahanDanRusak,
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
        perKategori: Object.values(katMap),
        perVendor: Object.values(vendorMap).sort((a, b) => b.nilaiJual - a.nilaiJual),
        qrisMatrix: {
          tanggalKolom: Array.from(tanggalSet).sort(),
          barisPelanggan: Object.values(qrisMatrixMap).sort((a, b) => b.total - a.total)
        },
        riwayatTransaksi: trxRows.map(t => ({
          ID_Trx: t.id_trx,
          Tanggal: t.tanggal,
          Waktu: t.waktu,
          Nama_Pelanggan: t.nama_pelanggan,
          Rincian_Ringkas: t.rincian_ringkas,
          Total_Belanja: Number(t.total_belanja) || 0,
          Bayar_Piutang_Lama: Number(t.bayar_piutang_lama) || 0,
          Metode_Bayar: t.metode_bayar,
          Nominal_QRIS: Number(t.nominal_qris) || 0,
          Masuk_Piutang_Baru: Number(t.masuk_piutang_baru) || 0,
          Margin: Number(t.margin) || 0
        }))
      };
    }
  };
}

module.exports = { createRepository, waktuWIB };
