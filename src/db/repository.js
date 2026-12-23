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
  hitungSubtotalItem,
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
    Periode_Aktif: r.periode_aktif || '',
    Selalu_Tersedia: Number(r.selalu_tersedia) === 1
  };
}

function createRepository(db) {
  return {
    /**
     * Auto-reset harian saat berganti hari (WIB):
     * Khusus menu harian/perishable (HARIAN, KONSINYASI, PESANAN) otomatis dikosongkan & diarsipkan
     * agar setiap pagi selalu bersih untuk diisi sendiri oleh pengelola.
     * Barang persediaan non-harian (STOK: Jajanan & Es Krim; OPERASIONAL: Gas/Minyak/dll) TIDAK disentuh.
     */
    async pastikanResetHarianOtomatis(tanggalInput) {
      const { tanggal, waktu, stamp } = waktuWIB();
      const tglSekarang = String(tanggalInput || tanggal).slice(0, 10);

      await db.run('CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
      const meta = await db.first("SELECT value FROM app_meta WHERE key = 'last_daily_reset_date'");

      if (!meta || !meta.value) {
        await db.run("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('last_daily_reset_date', ?)", [tglSekarang]);
        return { reset: false, tanggal: tglSekarang };
      }

      if (meta.value >= tglSekarang) {
        return { reset: false, tanggal: tglSekarang };
      }

      const tglKemarin = meta.value;
      const sisaHarian = await db.all(
        "SELECT * FROM produk WHERE aktif = 1 AND tipe_stok IN ('HARIAN', 'KONSINYASI') AND COALESCE(selalu_tersedia, 0) = 0 AND stok_saat_ini > 0"
      );

      const batchOps = [];
      let idx = 0;
      const randTag = Math.floor(1000 + Math.random() * 9000);
      for (const r of sisaHarian) {
        const sisa = Number(r.stok_saat_ini) || 0;
        const hb = Number(r.harga_beli) || 0;
        batchOps.push({
          sql: `INSERT INTO mutasi_stok
                (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
                VALUES (?, ?, ?, 'BARANG_TIDAK_LAKU', ?, ?, ?, ?, ?, ?, ?, 'Otomatis Reset Ganti Hari')`,
          params: [`AUTO-${stamp}-${randTag}-${++idx}`, tglKemarin, waktu, r.kode, r.nama_produk, r.kategori, r.vendor, -sisa, hb, sisa * hb]
        });
      }

      batchOps.push({
        sql: "UPDATE produk SET stok_saat_ini = 0, aktif = 0 WHERE tipe_stok IN ('HARIAN', 'KONSINYASI') AND COALESCE(selalu_tersedia, 0) = 0 AND (aktif = 1 OR stok_saat_ini > 0)",
        params: []
      });
      batchOps.push({
        sql: "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('last_daily_reset_date', ?)",
        params: [tglSekarang]
      });

      await db.batch(batchOps);
      return { reset: true, dariTanggal: tglKemarin, keTanggal: tglSekarang, jumlahSisaDicatat: sisaHarian.length };
    },

    /**
     * Mengambil data awal dashboard untuk Kasir, Stok, Piutang, dan Uang Muka.
     */
    async ambilDataAwal() {
      await this.pastikanResetHarianOtomatis();
      const { tanggal, periode } = waktuWIB();
      const [produkRows, produkNonaktifRows, pelangganRows, piutangRows, piutangLunasRows, trxRows, umList] = await Promise.all([
        db.all('SELECT * FROM produk WHERE aktif = 1 ORDER BY CASE tipe_stok WHEN \'HARIAN\' THEN 1 WHEN \'KONSINYASI\' THEN 2 WHEN \'STOK\' THEN 3 ELSE 4 END, kategori, nama_produk'),
        db.all('SELECT * FROM produk WHERE aktif = 0 ORDER BY kategori, nama_produk'),
        db.all('SELECT * FROM pelanggan ORDER BY CASE tipe WHEN \'Departemen\' THEN 0 ELSE 1 END, nama'),
        db.all("SELECT * FROM piutang WHERE status = 'BELUM_LUNAS' AND sisa_piutang > 0 ORDER BY tgl_beli ASC, id_piutang ASC"),
        db.all("SELECT * FROM piutang WHERE status = 'LUNAS' ORDER BY tgl_lunas DESC, id_piutang DESC LIMIT 100"),
        db.all('SELECT * FROM transaksi WHERE tanggal = ? ORDER BY waktu DESC, id_trx DESC', [tanggal]),
        this.ambilDaftarUangMuka()
      ]);

      const mapPiutang = p => ({
        ID_Piutang: p.id_piutang,
        Tgl_Beli: p.tgl_beli,
        ID_Trx: p.id_trx,
        Nama_Pelanggan: p.nama_pelanggan,
        Tipe_Pelanggan: p.tipe_pelanggan,
        Rincian: p.rincian,
        Nominal_Piutang: Number(p.nominal_piutang) || 0,
        Nominal_Terbayar: Number(p.nominal_terbayar) || 0,
        Sisa_Piutang: Number(p.sisa_piutang) || 0,
        Status: p.status,
        Tgl_Lunas: p.tgl_lunas || '',
        Metode_Pelunasan: p.metode_pelunasan || '',
        Catatan: p.keterangan || ''
      });

      return {
        tanggalHariIni: tanggal,
        periodeHariIni: periode,
        produk: produkRows.map(mapProdukRow),
        produkNonaktif: produkNonaktifRows.map(mapProdukRow),
        pelanggan: pelangganRows.map(c => ({
          ID_Pelanggan: c.id_pelanggan,
          Nama: c.nama,
          Tipe: c.tipe,
          Saldo_Deposit: Number(c.saldo_deposit) || 0,
          Total_Piutang_Aktif: Number(c.total_piutang_aktif) || 0,
          Catatan: c.catatan || ''
        })),
        piutangAktif: piutangRows.map(mapPiutang),
        piutangLunas: piutangLunasRows.map(mapPiutang),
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
          Status_Trx: t.status_trx,
          Catatan: t.catatan || ''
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

        // Proteksi Stok Kosong (menu PESANAN / Selalu Tersedia selalu bisa dipesan walau stok 0)
        const nmProd = String(prod.Nama_Produk || '').trim();
        const isSelaluBisaOrder = Boolean(prod.Selalu_Tersedia)
          || /^JUS\s/i.test(nmProd)
          || /^ES JERUK/i.test(nmProd)
          || /BUMBU\s*MIE/i.test(nmProd)
          || /\bINDOMIE\b/i.test(nmProd)
          || /\bMIE\s*SEDAP/i.test(nmProd)
          || /\bMIE\s+(GORENG|KUAH|REBUS|NYEMEK)\b/i.test(nmProd);
        if (prod.Tipe_Stok !== 'PESANAN' && !isSelaluBisaOrder && !payload.izinkanStokKosong && prod.Stok_Saat_Ini < qtyReq) {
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

      const idTrx = `TRX-${stamp}-${Math.floor(1000 + Math.random() * 9000)}`;

      // 1. Potong stok produk & insert detail_transaksi (seragamkan subtotal_jual setelah diskon agar selalu rekon 100% dengan transaksi)
      const totalSubtotalDetail = hasil.detailItems.reduce((s, d) => s + (Number(d.subtotalJual) || 0), 0);
      let sisaDiskonDetail = Math.max(0, Math.round(Number(hasil.diskonPotongan) || 0));
      for (let idx = 0; idx < hasil.detailItems.length; idx++) {
        const d = hasil.detailItems[idx];
        let jualNetto = Number(d.subtotalJual) || 0;
        if (sisaDiskonDetail > 0 && totalSubtotalDetail > 0) {
          const pot = idx === hasil.detailItems.length - 1
            ? sisaDiskonDetail
            : Math.min(sisaDiskonDetail, Math.round((hasil.diskonPotongan * jualNetto) / totalSubtotalDetail));
          jualNetto = Math.max(0, jualNetto - pot);
          sisaDiskonDetail = Math.max(0, sisaDiskonDetail - pot);
        }
        const hargaJualNetto = d.qty > 0 ? Math.round(jualNetto / d.qty) : d.hargaJualEfektif;
        batchOps.push({
          sql: "UPDATE produk SET stok_saat_ini = MAX(0, stok_saat_ini - ?) WHERE kode = ? AND tipe_stok != 'PESANAN'",
          params: [d.qty, d.kodeProduk]
        });
        batchOps.push({
          sql: `INSERT INTO detail_transaksi
                (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AKTIF', ?)`,
          params: [
            idTrx, tglTrx, namaPelanggan, d.kodeProduk, d.namaProduk, d.kategori, d.vendor,
            d.qty, d.hargaBeliSatuan, d.subtotalHPP, hargaJualNetto, jualNetto, d.catatanItem
          ]
        });
      }

      // 2. Bila sekalian melunasi piutang lama, lunasi kartu piutang & catat alokasi agar aman jika nota dibatalkan.
      //    Pemasukan QRIS pelunasan tetap dicatat pada tanggal bayar (hari ini) agar 100% klop dengan mutasi BRI Merchant harian.
      let aktualPelunasanLama = 0;
      if (hasil.bayarPiutangLama > 0) {
        const openRows = await db.all(
          "SELECT * FROM piutang WHERE nama_pelanggan = ? AND status = 'BELUM_LUNAS' AND sisa_piutang > 0 ORDER BY tgl_beli ASC",
          [namaPelanggan]
        );
        const openById = Object.fromEntries(openRows.map(r => [r.id_piutang, r]));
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
          const origPtg = openById[pUpd.ID_Piutang];
          const dibayarNotaIni = Math.max(0, (Number(pUpd.Nominal_Terbayar) || 0) - (Number(origPtg?.nominal_terbayar) || 0));
          if (dibayarNotaIni > 0) {
            batchOps.push({
              sql: 'INSERT INTO pelunasan_alokasi (id_trx_pembayar, id_piutang, id_trx_asal, nominal, metode) VALUES (?, ?, ?, ?, ?)',
              params: [idTrx, pUpd.ID_Piutang, origPtg?.id_trx || '', dibayarNotaIni, hasil.metodeBayar || 'QRIS']
            });
          }
        }
      }

      // 3. Insert transaksi utama hari ini (QRIS masuk dicatat penuh di tanggal bayar sesuai mutasi BRI Merchant)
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

      // 4. Bila menimbulkan piutang baru
      if (hasil.masukPiutangBaru > 0) {
        const idPtg = `PTG-${stamp}-${Math.floor(1000 + Math.random() * 9000)}`;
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
     * Menyimpan Order Meeting Besar (OWL / Training / Departemen) dengan 2 mode tagihan:
     * 1) PAKET_PAX       : Total Tagihan = (Jumlah Pax × Tarif/Pax) + Biaya Tambahan; rincian belanja vendor jadi HPP
     * 2) CHARGE_KATEGORI : Total Tagihan = Σ (Total Modal Item + Qty × Charge/Item) + Biaya Tambahan
     * Otomatis dicatat sebagai Piutang Departemen (penagihan ke perusahaan) tanpa memotong stok dan selisih = 0.
     */
    async simpanOrderMeetingBesar(payload) {
      const { tanggal, waktu, stamp } = waktuWIB();
      const tglTrx = payload.tanggal || tanggal;
      const namaPelanggan = String(payload.namaPelanggan || '').trim().toUpperCase();
      if (!namaPelanggan || namaPelanggan === 'UMUM / TUNAI') {
        throw new Error('Isi nama perusahaan / departemen dulu (misal: OWL, MEETING TRAINING, MEETING SUSTEIN).');
      }

      const kategori = (payload.kategori === 'Meeting - Training' || payload.kategori === 'Meeting - OWL')
        ? payload.kategori
        : (namaPelanggan.includes('OWL') ? 'Meeting - OWL' : 'Meeting - Training');
      const kodeProdukMeeting = kategori === 'Meeting - OWL' ? 'MTG-001' : 'MTG-002';
      const modeTagihan = String(payload.modeTagihan || 'PAKET_PAX').toUpperCase();
      const jumlahPax = Math.max(1, Math.floor(Number(payload.jumlahPax) || 1));
      const tarifPerPax = Math.max(0, Math.round(Number(payload.tarifPerPax) || 0));
      const biayaTambahan = Math.max(0, Math.round(Number(payload.biayaTambahan) || 0));
      const ketTambahan = String(payload.ketTambahan || 'TAMBAHAN DI LUAR PAKET').trim().toUpperCase();
      const catatanEvent = String(payload.catatanEvent || '').trim();

      const rawItems = Array.isArray(payload.items) ? payload.items : [];
      const cleanItems = rawItems
        .map((it) => {
          const namaItem = String(it.namaItem || '').trim().toUpperCase();
          const vendor = String(it.vendor || 'VENDOR LUAR').trim().toUpperCase();
          const jenis = String(it.jenis || 'MAKANAN').trim().toUpperCase();
          const qty = Math.max(1, Math.floor(Number(it.qty) || 1));
          const totalModal = Math.max(0, Math.round(Number(it.totalModal) || 0));
          const chargePerItem = Math.max(0, Math.round(Number(it.chargePerItem) || 0));
          return { namaItem, vendor, jenis, qty, totalModal, chargePerItem };
        })
        .filter((it) => it.namaItem.length > 0);

      if (cleanItems.length === 0) {
        throw new Error('Tambahkan minimal 1 item belanja vendor terlebih dahulu.');
      }

      const totalModal = cleanItems.reduce((s, it) => s + it.totalModal, 0);
      const detailRows = [];
      let totalTagihan = 0;
      let infoMode = '';
      const totalTagihanManual = Math.max(0, Math.round(Number(payload.totalTagihanManual) || 0));

      if (totalTagihanManual > 0) {
        totalTagihan = totalTagihanManual;
        let sisaAlokasi = totalTagihan;
        const perPaxInfo = Math.round(totalTagihan / jumlahPax);
        cleanItems.forEach((it, idx) => {
          const isLast = idx === cleanItems.length - 1;
          let subJual;
          if (isLast) {
            subJual = Math.max(0, sisaAlokasi);
          } else if (totalModal > 0) {
            subJual = Math.round((totalTagihan * it.totalModal) / totalModal);
            sisaAlokasi -= subJual;
          } else {
            subJual = Math.round(totalTagihan / cleanItems.length);
            sisaAlokasi -= subJual;
          }
          const namaLengkap = it.vendor && it.vendor !== 'VENDOR LUAR' && !it.namaItem.includes(it.vendor)
            ? `${it.vendor} - ${it.namaItem}`
            : it.namaItem;
          detailRows.push({
            kodeProduk: kodeProdukMeeting,
            namaProduk: namaLengkap,
            vendor: it.vendor || 'VENDOR LUAR',
            qty: it.qty,
            hargaBeliSatuan: Math.round(it.totalModal / it.qty),
            subtotalHPP: it.totalModal,
            hargaJualEfektif: Math.round(subJual / it.qty),
            subtotalJual: subJual,
            catatanItem: `Meeting ${jumlahPax} pax (~Rp${perPaxInfo.toLocaleString('id-ID')}/pax)`
          });
        });
        infoMode = payload.infoTagihan || `Meeting ${jumlahPax} pax (Total Rp${totalTagihan.toLocaleString('id-ID')})`;
      } else if (modeTagihan === 'CHARGE_KATEGORI') {
        for (const it of cleanItems) {
          const subJual = it.totalModal + (it.qty * it.chargePerItem);
          totalTagihan += subJual;
          const namaLengkap = it.vendor && it.vendor !== 'VENDOR LUAR' && !it.namaItem.includes(it.vendor)
            ? `${it.vendor} - ${it.namaItem}`
            : it.namaItem;
          detailRows.push({
            kodeProduk: kodeProdukMeeting,
            namaProduk: namaLengkap,
            vendor: it.vendor || 'VENDOR LUAR',
            qty: it.qty,
            hargaBeliSatuan: Math.round(it.totalModal / it.qty),
            subtotalHPP: it.totalModal,
            hargaJualEfektif: Math.round(subJual / it.qty),
            subtotalJual: subJual,
            catatanItem: `${it.jenis} · Charge +Rp${it.chargePerItem.toLocaleString('id-ID')}/item`
          });
        }
        if (biayaTambahan > 0) {
          totalTagihan += biayaTambahan;
          detailRows.push({
            kodeProduk: kodeProdukMeeting,
            namaProduk: ketTambahan,
            vendor: 'TAMBAHAN',
            qty: 1,
            hargaBeliSatuan: 0,
            subtotalHPP: 0,
            hargaJualEfektif: biayaTambahan,
            subtotalJual: biayaTambahan,
            catatanItem: 'Biaya tambahan meeting'
          });
        }
        infoMode = `Charge per kategori/item (${jumlahPax} pax)`;
      } else {
        // Mode default: PAKET_PAX
        if (tarifPerPax <= 0 && biayaTambahan <= 0) {
          throw new Error('Isi Tarif Paket per Orang (Pax) dulu ya.');
        }
        const tagihanPaket = jumlahPax * tarifPerPax;
        totalTagihan = tagihanPaket + biayaTambahan;

        // Distribusikan tagihanPaket secara proporsional ke item agar SUM(subtotal_jual) === totalTagihan
        let sisaAlokasi = tagihanPaket;
        cleanItems.forEach((it, idx) => {
          const isLast = idx === cleanItems.length - 1;
          let subJual;
          if (isLast) {
            subJual = Math.max(0, sisaAlokasi);
          } else if (totalModal > 0) {
            subJual = Math.round((tagihanPaket * it.totalModal) / totalModal);
            sisaAlokasi -= subJual;
          } else {
            subJual = Math.round(tagihanPaket / cleanItems.length);
            sisaAlokasi -= subJual;
          }
          const namaLengkap = it.vendor && it.vendor !== 'VENDOR LUAR' && !it.namaItem.includes(it.vendor)
            ? `${it.vendor} - ${it.namaItem}`
            : it.namaItem;
          detailRows.push({
            kodeProduk: kodeProdukMeeting,
            namaProduk: namaLengkap,
            vendor: it.vendor || 'VENDOR LUAR',
            qty: it.qty,
            hargaBeliSatuan: Math.round(it.totalModal / it.qty),
            subtotalHPP: it.totalModal,
            hargaJualEfektif: Math.round(subJual / it.qty),
            subtotalJual: subJual,
            catatanItem: `${it.jenis} · Paket ${jumlahPax} pax × Rp${tarifPerPax.toLocaleString('id-ID')}`
          });
        });

        if (biayaTambahan > 0) {
          detailRows.push({
            kodeProduk: kodeProdukMeeting,
            namaProduk: ketTambahan,
            vendor: 'TAMBAHAN',
            qty: 1,
            hargaBeliSatuan: 0,
            subtotalHPP: 0,
            hargaJualEfektif: biayaTambahan,
            subtotalJual: biayaTambahan,
            catatanItem: 'Tambahan di luar paket'
          });
        }
        infoMode = `Paket ${jumlahPax} pax × Rp${tarifPerPax.toLocaleString('id-ID')}${biayaTambahan > 0 ? ` + Tambahan Rp${biayaTambahan.toLocaleString('id-ID')}` : ''}`;
      }

      if (totalTagihan <= 0) {
        throw new Error('Total tagihan meeting harus lebih dari Rp0.');
      }

      const margin = totalTagihan - totalModal;
      const rincianRingkas = detailRows.map((d) => `${d.namaProduk} (${d.qty})`).join(', ');
      const catatanFinal = [infoMode, catatanEvent].filter(Boolean).join(' · ');

      const batchOps = [];
      let pelanggan = await db.first('SELECT * FROM pelanggan WHERE nama = ?', [namaPelanggan]);
      if (!pelanggan) {
        const countRow = await db.first('SELECT COUNT(*) AS cnt FROM pelanggan');
        const idBaru = `CUST-${String((Number(countRow?.cnt) || 0) + 1).padStart(3, '0')}`;
        pelanggan = { id_pelanggan: idBaru, nama: namaPelanggan, tipe: 'Departemen', saldo_deposit: 0, total_piutang_aktif: 0 };
        batchOps.push({
          sql: 'INSERT INTO pelanggan (id_pelanggan, nama, tipe, saldo_deposit, total_piutang_aktif, catatan) VALUES (?, ?, ?, 0, 0, ?)',
          params: [idBaru, namaPelanggan, 'Departemen', 'Ditambahkan otomatis dari Order Meeting Besar']
        });
      }

      const idTrx = `TRX-${stamp}-${Math.floor(1000 + Math.random() * 9000)}`;
      const idPtg = `PTG-${stamp}-${Math.floor(1000 + Math.random() * 9000)}`;

      for (const d of detailRows) {
        batchOps.push({
          sql: `INSERT INTO detail_transaksi
                (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AKTIF', ?)`,
          params: [
            idTrx, tglTrx, namaPelanggan, d.kodeProduk, d.namaProduk, kategori, d.vendor,
            d.qty, d.hargaBeliSatuan, d.subtotalHPP, d.hargaJualEfektif, d.subtotalJual, d.catatanItem
          ]
        });
      }

      batchOps.push({
        sql: `INSERT INTO transaksi
              (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
              VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'PIUTANG', 0, 0, 0, ?, 0, ?, ?, 'AKTIF', ?)`,
        params: [
          idTrx, tglTrx, waktu, namaPelanggan, pelanggan.tipe || 'Departemen', rincianRingkas,
          totalTagihan, totalTagihan, totalTagihan, totalTagihan, totalModal, margin, catatanFinal
        ]
      });

      batchOps.push({
        sql: `INSERT INTO piutang
              (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
              VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'BELUM_LUNAS', '', '', ?)`,
        params: [idPtg, tglTrx, idTrx, namaPelanggan, pelanggan.tipe || 'Departemen', rincianRingkas, totalTagihan, totalTagihan, catatanFinal]
      });

      const ptgBaru = (Number(pelanggan.total_piutang_aktif) || 0) + totalTagihan;
      batchOps.push({
        sql: 'UPDATE pelanggan SET total_piutang_aktif = ? WHERE nama = ?',
        params: [ptgBaru, namaPelanggan]
      });

      await db.batch(batchOps);

      return {
        ok: true,
        idTrx,
        idPiutang: idPtg,
        tanggal: tglTrx,
        namaPelanggan,
        kategori,
        modeTagihan,
        jumlahPax,
        totalModal,
        totalTagihan,
        margin,
        jumlahItem: detailRows.length,
        pesan: `Tagihan Meeting ${namaPelanggan} (Rp${totalTagihan.toLocaleString('id-ID')}) berhasil masuk ke Piutang Perusahaan!`
      };
    },

    /**
     * Mengambil daftar seluruh transaksi Order Meeting (OWL / Training / Departemen)
     * lengkap dengan rincian belanja, modal, tagihan, untung, dan status pelunasan piutang.
     */
    async ambilDaftarMeeting(payload = {}) {
      const limit = Math.min(300, Math.max(20, Number(payload.limit) || 150));
      const rows = await db.all(
        `SELECT t.id_trx, t.tanggal, t.waktu, t.nama_pelanggan, t.rincian_ringkas,
                t.total_belanja, t.total_hpp, t.margin, t.metode_bayar, t.catatan,
                p.id_piutang, p.sisa_piutang, p.status AS status_piutang, p.tgl_lunas
         FROM transaksi t
         LEFT JOIN piutang p ON p.id_trx = t.id_trx
         WHERE t.status_trx = 'AKTIF'
           AND t.total_belanja > 0
           AND (
             t.tipe_pelanggan = 'Departemen'
             OR t.nama_pelanggan LIKE '%OWL%'
             OR t.nama_pelanggan LIKE 'MEETING%'
             OR EXISTS (
               SELECT 1 FROM detail_transaksi d
               WHERE d.id_trx = t.id_trx AND d.status_item = 'AKTIF' AND d.kategori LIKE 'Meeting%'
             )
           )
         ORDER BY t.tanggal DESC, t.waktu DESC, t.id_trx DESC
         LIMIT ?`,
        [limit]
      );

      let totalTagihan = 0;
      let totalModal = 0;
      let totalUntung = 0;
      let belumLunas = 0;

      const daftar = rows.map((r) => {
        const tagihan = Number(r.total_belanja) || 0;
        const modal = Number(r.total_hpp) || 0;
        const untung = Number(r.margin) || (tagihan - modal);
        const isPiutang = String(r.metode_bayar || '').toUpperCase() === 'PIUTANG';
        const sisa = r.id_piutang ? (Number(r.sisa_piutang) || 0) : (isPiutang ? tagihan : 0);
        const lunas = r.id_piutang ? (r.status_piutang === 'LUNAS' || sisa <= 0) : !isPiutang;

        totalTagihan += tagihan;
        totalModal += modal;
        totalUntung += untung;
        if (!lunas) belumLunas += sisa;

        return {
          idTrx: r.id_trx,
          tanggal: r.tanggal,
          waktu: r.waktu || '',
          namaPelanggan: r.nama_pelanggan,
          rincian: r.rincian_ringkas || '-',
          totalModal: modal,
          totalTagihan: tagihan,
          margin: untung,
          metodeBayar: r.metode_bayar || 'PIUTANG',
          catatan: r.catatan || '',
          idPiutang: r.id_piutang || '',
          sisaPiutang: lunas ? 0 : sisa,
          statusLunas: lunas ? 'LUNAS' : 'BELUM_LUNAS',
          tglLunas: r.tgl_lunas || ''
        };
      });

      return {
        ringkasan: {
          jumlahOrder: daftar.length,
          totalTagihan,
          totalModal,
          totalUntung,
          belumLunas
        },
        daftar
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
      let alokasiRows = [];
      try {
        alokasiRows = await db.all('SELECT * FROM pelunasan_alokasi WHERE id_trx_pembayar = ?', [trx.id_trx]);
      } catch {
        alokasiRows = [];
      }
      if (Number(trx.bayar_piutang_lama) > 0 && alokasiRows.length === 0) {
        throw new Error('Nota pelunasan lama tanpa jejak alokasi tidak bisa di-void otomatis agar histori cicilan tetap rapi.');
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
          sql: "UPDATE produk SET stok_saat_ini = stok_saat_ini + ? WHERE kode = ? AND tipe_stok != 'PESANAN'",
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

      // Kembalikan piutang lama bila nota ini tadi sekalian melunasi hutang hari sebelumnya
      let totalHutangLamaKembali = 0;
      for (const al of alokasiRows) {
        const nom = Math.max(0, Number(al.nominal) || 0);
        if (nom <= 0) continue;
        totalHutangLamaKembali += nom;

        const ptgAsal = await db.first('SELECT * FROM piutang WHERE id_piutang = ?', [al.id_piutang]);
        if (ptgAsal) {
          const terbayarBaru = Math.max(0, (Number(ptgAsal.nominal_terbayar) || 0) - nom);
          const sisaBaru = Math.min(Number(ptgAsal.nominal_piutang) || 0, (Number(ptgAsal.sisa_piutang) || 0) + nom);
          batchOps.push({
            sql: "UPDATE piutang SET nominal_terbayar = ?, sisa_piutang = ?, status = 'BELUM_LUNAS', tgl_lunas = '', metode_pelunasan = '' WHERE id_piutang = ?",
            params: [terbayarBaru, sisaBaru, ptgAsal.id_piutang]
          });
        }
      }
      if (alokasiRows.length > 0) {
        batchOps.push({
          sql: 'DELETE FROM pelunasan_alokasi WHERE id_trx_pembayar = ?',
          params: [trx.id_trx]
        });
      }

      // Kembalikan saldo deposit & piutang aktif pelanggan
      const pel = await db.first('SELECT * FROM pelanggan WHERE nama = ?', [trx.nama_pelanggan]);
      if (pel) {
        const depPulih = Math.max(0, (Number(pel.saldo_deposit) || 0) + (Number(trx.pakai_deposit) || 0) - (Number(trx.kelebihan_ke_deposit) || 0));
        const ptgPulih = Math.max(0, (Number(pel.total_piutang_aktif) || 0) - (Number(trx.masuk_piutang_baru) || 0) + totalHutangLamaKembali);
        batchOps.push({
          sql: 'UPDATE pelanggan SET saldo_deposit = ?, total_piutang_aktif = ? WHERE nama = ?',
          params: [depPulih, ptgPulih, trx.nama_pelanggan]
        });
      }

      await db.batch(batchOps);
      return {
        ok: true,
        pesan: totalHutangLamaKembali > 0
          ? `Nota ${idTrx} berhasil dibatalkan; stok produk dan hutang lama Rp${totalHutangLamaKembali.toLocaleString('id-ID')} sudah dikembalikan.`
          : `Nota ${idTrx} berhasil dibatalkan dan stok produk telah dikembalikan.`
      };
    },

    /**
     * Mengambil daftar transaksi beserta ringkasan untuk tanggal tertentu (untuk cek & revisi tanggal sebelumnya).
     */
    async ambilTransaksiPerTanggal(tanggalInput) {
      const tgl = String(tanggalInput || waktuWIB().tanggal).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl)) {
        throw new Error('Format tanggal harus YYYY-MM-DD.');
      }

      const [trxRows, piutangCicilRows] = await Promise.all([
        db.all('SELECT * FROM transaksi WHERE tanggal = ? ORDER BY waktu DESC, id_trx DESC', [tgl]),
        db.all('SELECT id_trx, nominal_terbayar FROM piutang WHERE tgl_beli = ? AND nominal_terbayar > 0', [tgl])
      ]);

      const sudahDicicilSet = new Set(piutangCicilRows.map(r => r.id_trx));
      const transaksi = trxRows.map(t => ({
        ID_Trx: t.id_trx,
        Tanggal: t.tanggal,
        Waktu: t.waktu,
        Nama_Pelanggan: t.nama_pelanggan,
        Tipe_Pelanggan: t.tipe_pelanggan,
        Rincian_Ringkas: t.rincian_ringkas,
        Subtotal_Belanja: Number(t.subtotal_belanja) || 0,
        Diskon_Potongan: Number(t.diskon_potongan) || 0,
        Total_Belanja: Number(t.total_belanja) || 0,
        Bayar_Piutang_Lama: Number(t.bayar_piutang_lama) || 0,
        Total_Tagihan: Number(t.total_tagihan) || 0,
        Metode_Bayar: t.metode_bayar,
        Nominal_QRIS: Number(t.nominal_qris) || 0,
        Nominal_Tunai: Number(t.nominal_tunai) || 0,
        Pakai_Deposit: Number(t.pakai_deposit) || 0,
        Masuk_Piutang_Baru: Number(t.masuk_piutang_baru) || 0,
        Kelebihan_Ke_Deposit: Number(t.kelebihan_ke_deposit) || 0,
        Status_Trx: t.status_trx,
        Catatan: t.catatan || '',
        Bisa_Revisi: t.status_trx === 'AKTIF' && Number(t.bayar_piutang_lama) === 0 && !sudahDicicilSet.has(t.id_trx)
      }));

      const aktif = transaksi.filter(t => t.Status_Trx !== 'BATAL');
      const ringkasan = {
        jumlahAktif: aktif.length,
        totalBelanja: aktif.reduce((a, t) => a + t.Total_Belanja, 0),
        totalQRIS: aktif.reduce((a, t) => a + t.Nominal_QRIS, 0),
        totalTunai: aktif.reduce((a, t) => a + t.Nominal_Tunai, 0),
        totalPiutangBaru: aktif.reduce((a, t) => a + t.Masuk_Piutang_Baru, 0),
        totalBayarPiutangLama: aktif.reduce((a, t) => a + t.Bayar_Piutang_Lama, 0)
      };

      return { tanggal: tgl, ringkasan, transaksi };
    },

    /**
     * Mengambil detail lengkap 1 nota transaksi beserta item-itemnya untuk ditampilkan di modal revisi.
     */
    async ambilDetailTransaksi(idTrx) {
      const id = String(idTrx || '').trim();
      if (!id) throw new Error('ID transaksi tidak valid.');

      const [trx, details, piutangRow] = await Promise.all([
        db.first('SELECT * FROM transaksi WHERE id_trx = ?', [id]),
        db.all("SELECT * FROM detail_transaksi WHERE id_trx = ? AND status_item = 'AKTIF' ORDER BY id ASC", [id]),
        db.first('SELECT * FROM piutang WHERE id_trx = ?', [id])
      ]);

      if (!trx) throw new Error('Nota transaksi tidak ditemukan.');

      const sudahDicicil = Boolean(piutangRow && Number(piutangRow.nominal_terbayar) > 0);
      const items = [];
      for (const d of details) {
        const prodRow = await db.first('SELECT * FROM produk WHERE kode = ?', [String(d.kode_produk)]);
        const qty = Number(d.qty) || 1;
        const subtotalJual = Number(d.subtotal_jual) || 0;
        let pakaiHargaManual = true;
        if (prodRow) {
          const hitNormal = hitungSubtotalItem(mapProdukRow(prodRow), qty, null);
          if (hitNormal.subtotalJual === subtotalJual) {
            pakaiHargaManual = false;
          }
        }
        items.push({
          kode: d.kode_produk,
          namaProduk: d.nama_produk,
          kategori: d.kategori,
          vendor: d.vendor,
          qty,
          hargaBeli: Number(d.harga_beli_satuan) || 0,
          hargaJual: Number(d.harga_jual_efektif) || 0,
          subtotalJual,
          pakaiHargaManual,
          hargaManual: pakaiHargaManual ? (Number(d.harga_jual_efektif) || 0) : null,
          catatan: d.catatan_item || ''
        });
      }

      return {
        transaksi: {
          ID_Trx: trx.id_trx,
          Tanggal: trx.tanggal,
          Waktu: trx.waktu,
          Nama_Pelanggan: trx.nama_pelanggan,
          Tipe_Pelanggan: trx.tipe_pelanggan,
          Rincian_Ringkas: trx.rincian_ringkas,
          Subtotal_Belanja: Number(trx.subtotal_belanja) || 0,
          Diskon_Potongan: Number(trx.diskon_potongan) || 0,
          Total_Belanja: Number(trx.total_belanja) || 0,
          Bayar_Piutang_Lama: Number(trx.bayar_piutang_lama) || 0,
          Total_Tagihan: Number(trx.total_tagihan) || 0,
          Metode_Bayar: trx.metode_bayar,
          Nominal_QRIS: Number(trx.nominal_qris) || 0,
          Nominal_Tunai: Number(trx.nominal_tunai) || 0,
          Pakai_Deposit: Number(trx.pakai_deposit) || 0,
          Masuk_Piutang_Baru: Number(trx.masuk_piutang_baru) || 0,
          Kelebihan_Ke_Deposit: Number(trx.kelebihan_ke_deposit) || 0,
          Status_Trx: trx.status_trx,
          Catatan: trx.catatan || '',
          Bisa_Revisi: trx.status_trx === 'AKTIF' && Number(trx.bayar_piutang_lama) === 0 && !sudahDicicil
        },
        items
      };
    },

    /**
     * Merevisi nota transaksi yang sudah tersimpan (ubah tanggal, pembeli, daftar item/qty/harga, metode bayar, catatan)
     * secara atomik dengan menyesuaikan selisih stok, piutang, deposit, omzet, HPP, dan margin secara otomatis.
     */
    async revisiTransaksi(payload) {
      const idTrx = String(payload?.idTrx || '').trim();
      if (!idTrx) throw new Error('ID transaksi wajib diisi.');

      const trx = await db.first('SELECT * FROM transaksi WHERE id_trx = ?', [idTrx]);
      if (!trx) throw new Error('Nota transaksi tidak ditemukan.');
      if (trx.status_trx !== 'AKTIF') throw new Error('Nota yang sudah dibatalkan tidak bisa direvisi.');
      if (Number(trx.bayar_piutang_lama) > 0) {
        throw new Error('Nota yang mengandung pelunasan piutang lama tidak bisa direvisi langsung.');
      }

      const piutangLamaRow = await db.first('SELECT * FROM piutang WHERE id_trx = ?', [idTrx]);
      if (piutangLamaRow && Number(piutangLamaRow.nominal_terbayar) > 0) {
        throw new Error('Nota piutang ini sudah pernah dicicil/dilunasi sehingga tidak bisa direvisi.');
      }

      const tglBaru = String(payload.tanggal || trx.tanggal).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tglBaru)) {
        throw new Error('Format tanggal revisi harus YYYY-MM-DD.');
      }

      const metodeBaru = String(payload.metodeBayar || trx.metode_bayar || 'QRIS').toUpperCase();
      const namaPelanggan = String(payload.namaPelanggan || trx.nama_pelanggan || 'UMUM / TUNAI').trim().toUpperCase();
      if (metodeBaru === 'PIUTANG' && namaPelanggan === 'UMUM / TUNAI') {
        throw new Error('Untuk pembayaran Piutang/Kasbon, wajib mengisi Nama Pembeli!');
      }

      const rawItems = Array.isArray(payload.items) ? payload.items : [];
      if (rawItems.length === 0) {
        throw new Error('Minimal harus ada 1 item pada nota revisi (gunakan tombol Batal jika ingin membatalkan nota).');
      }

      const oldDetails = await db.all(
        "SELECT * FROM detail_transaksi WHERE id_trx = ? AND status_item = 'AKTIF'",
        [idTrx]
      );
      const oldQtyByKode = {};
      for (const d of oldDetails) {
        const k = String(d.kode_produk || '');
        const prodExist = await db.first('SELECT kode FROM produk WHERE kode = ?', [k]);
        if (prodExist) {
          oldQtyByKode[k] = (oldQtyByKode[k] || 0) + (Number(d.qty) || 0);
        }
      }

      const newQtyByKode = {};
      const prodByKodeCache = {};
      const itemsLengkap = [];

      for (const it of rawItems) {
        const qtyReq = Math.floor(Number(it.qty) || 0);
        if (qtyReq <= 0) continue;

        const kode = String(it.kode || '').trim();
        let prod = kode ? prodByKodeCache[kode] : null;
        if (!prod && kode) {
          const prodRow = await db.first('SELECT * FROM produk WHERE kode = ?', [kode]);
          if (prodRow) {
            prod = mapProdukRow(prodRow);
            prodByKodeCache[prod.Kode] = prod;
          }
        }

        if (prod) {
          newQtyByKode[prod.Kode] = (newQtyByKode[prod.Kode] || 0) + qtyReq;
          const nmRev = String(prod.Nama_Produk || '').trim();
          const isSelaluBisaOrderRev = Boolean(prod.Selalu_Tersedia)
            || /^JUS\s/i.test(nmRev)
            || /^ES JERUK/i.test(nmRev)
            || /BUMBU\s*MIE/i.test(nmRev)
            || /\bINDOMIE\b/i.test(nmRev)
            || /\bMIE\s*SEDAP/i.test(nmRev)
            || /\bMIE\s+(GORENG|KUAH|REBUS|NYEMEK)\b/i.test(nmRev);
          if (prod.Tipe_Stok !== 'PESANAN' && !isSelaluBisaOrderRev && !payload.izinkanStokKosong) {
            const tersedia = (Number(prod.Stok_Saat_Ini) || 0) + (oldQtyByKode[prod.Kode] || 0);
            if (newQtyByKode[prod.Kode] > tersedia) {
              throw new Error(
                `Stok "${prod.Nama_Produk}" tersedia untuk revisi hanya ${tersedia} pcs (diminta ${newQtyByKode[prod.Kode]} pcs). Centang "Izinkan stok 0" jika barang fisiknya ada / revisi hari sebelumnya.`
              );
            }
          }
          itemsLengkap.push({
            produk: prod,
            qty: qtyReq,
            hargaManual: it.hargaManual,
            subtotalManual: it.subtotalManual,
            catatan: it.catatan || ''
          });
        } else {
          // Item historis non-katalog (misalnya ITM-DES dari input import 1-4 Des)
          const hargaSatuan = Math.max(0, Math.round(Number(it.hargaManual ?? it.hargaJual) || 0));
          const hargaBeli = Math.max(0, Math.round(Number(it.hargaBeli) || 0));
          itemsLengkap.push({
            produk: {
              Kode: kode || 'ITM-REV',
              Kategori: String(it.kategori || 'Reguler - Snack'),
              Vendor: String(it.vendor || '-'),
              Nama_Produk: String(it.namaProduk || 'ITEM').trim().toUpperCase(),
              Harga_Beli: hargaBeli,
              Harga_Jual: hargaSatuan
            },
            qty: qtyReq,
            hargaManual: hargaSatuan,
            subtotalManual: it.subtotalManual,
            catatan: it.catatan || ''
          });
        }
      }

      if (itemsLengkap.length === 0) {
        throw new Error('Qty semua item tidak boleh 0.');
      }

      const oldPel = await db.first('SELECT * FROM pelanggan WHERE nama = ?', [trx.nama_pelanggan]);
      const oldDepPulih = Math.max(0, (Number(oldPel?.saldo_deposit) || 0) + (Number(trx.pakai_deposit) || 0) - (Number(trx.kelebihan_ke_deposit) || 0));
      const oldPtgPulih = Math.max(0, (Number(oldPel?.total_piutang_aktif) || 0) - (Number(trx.masuk_piutang_baru) || 0));

      const batchOps = [];
      let tipePelanggan = oldPel?.tipe || trx.tipe_pelanggan || 'Karyawan';
      let saldoDepositTersedia = oldDepPulih;
      let newPel = null;
      let createNewPel = false;
      let idPelBaru = '';

      if (namaPelanggan !== trx.nama_pelanggan) {
        newPel = await db.first('SELECT * FROM pelanggan WHERE nama = ?', [namaPelanggan]);
        if (newPel) {
          tipePelanggan = newPel.tipe || 'Karyawan';
          saldoDepositTersedia = Number(newPel.saldo_deposit) || 0;
        } else {
          const countRow = await db.first('SELECT COUNT(*) AS cnt FROM pelanggan');
          let urut = (Number(countRow?.cnt) || 0) + 1;
          idPelBaru = `CUST-${String(urut).padStart(3, '0')}`;
          while (await db.first('SELECT id_pelanggan FROM pelanggan WHERE id_pelanggan = ?', [idPelBaru])) {
            urut += 1;
            idPelBaru = `CUST-${String(urut).padStart(3, '0')}`;
          }
          tipePelanggan = (namaPelanggan.includes('OWL') || namaPelanggan.includes('MEETING')) ? 'Departemen' : 'Karyawan';
          saldoDepositTersedia = 0;
          createNewPel = true;
        }
      }

      const hasil = hitungPembayaranTransaksi({
        items: itemsLengkap,
        diskonPotongan: payload.diskonPotongan || 0,
        bayarPiutangLama: 0,
        metodeBayar: metodeBaru,
        nominalQRIS: payload.nominalQRIS,
        nominalTunai: payload.nominalTunai,
        pakaiDeposit: payload.pakaiDeposit,
        saldoDepositTersedia,
        simpanKembalianKeDeposit: Boolean(payload.simpanKembalianKeDeposit)
      });

      // 1. Sesuaikan selisih stok produk yang ada di master produk
      const semuaKode = new Set([...Object.keys(oldQtyByKode), ...Object.keys(newQtyByKode)]);
      for (const kode of semuaKode) {
        const delta = (oldQtyByKode[kode] || 0) - (newQtyByKode[kode] || 0);
        if (delta !== 0) {
          batchOps.push({
            sql: "UPDATE produk SET stok_saat_ini = MAX(0, stok_saat_ini + ?) WHERE kode = ? AND tipe_stok != 'PESANAN'",
            params: [delta, kode]
          });
        }
      }

      // 2. Ganti detail_transaksi dengan rincian item revisi
      batchOps.push({
        sql: 'DELETE FROM detail_transaksi WHERE id_trx = ?',
        params: [idTrx]
      });
      // Distribusikan diskon ke tiap item (sama seperti simpanTransaksi) agar SUM(subtotal_jual) === total_belanja
      const totalSubtotalRevisi = hasil.detailItems.reduce((s, d) => s + (Number(d.subtotalJual) || 0), 0);
      let sisaDiskonRevisi = Math.max(0, Math.round(Number(hasil.diskonPotongan) || 0));
      for (let idx = 0; idx < hasil.detailItems.length; idx++) {
        const d = hasil.detailItems[idx];
        let jualNetto = Number(d.subtotalJual) || 0;
        if (sisaDiskonRevisi > 0 && totalSubtotalRevisi > 0) {
          const pot = idx === hasil.detailItems.length - 1
            ? sisaDiskonRevisi
            : Math.min(sisaDiskonRevisi, Math.round((hasil.diskonPotongan * jualNetto) / totalSubtotalRevisi));
          jualNetto = Math.max(0, jualNetto - pot);
          sisaDiskonRevisi = Math.max(0, sisaDiskonRevisi - pot);
        }
        const hargaJualNetto = d.qty > 0 ? Math.round(jualNetto / d.qty) : d.hargaJualEfektif;
        batchOps.push({
          sql: `INSERT INTO detail_transaksi
                (id_trx, tanggal, nama_pelanggan, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, subtotal_hpp, harga_jual_efektif, subtotal_jual, status_item, catatan_item)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AKTIF', ?)`,
          params: [
            idTrx, tglBaru, namaPelanggan, d.kodeProduk, d.namaProduk, d.kategori, d.vendor,
            d.qty, d.hargaBeliSatuan, d.subtotalHPP, hargaJualNetto, jualNetto, d.catatanItem
          ]
        });
      }

      // 3. Update baris transaksi utama
      const catatanBaru = payload.catatan !== undefined ? String(payload.catatan || '').trim() : (trx.catatan || '');
      batchOps.push({
        sql: `UPDATE transaksi
              SET tanggal=?, nama_pelanggan=?, tipe_pelanggan=?, rincian_ringkas=?,
                  subtotal_belanja=?, diskon_potongan=?, total_belanja=?, total_tagihan=?,
                  metode_bayar=?, nominal_qris=?, nominal_tunai=?, pakai_deposit=?,
                  masuk_piutang_baru=?, kelebihan_ke_deposit=?, total_hpp=?, margin=?, catatan=?
              WHERE id_trx=?`,
        params: [
          tglBaru, namaPelanggan, tipePelanggan, hasil.rincianRingkas,
          hasil.subtotalBelanja, hasil.diskonPotongan, hasil.totalBelanja, hasil.totalTagihan,
          hasil.metodeBayar, hasil.nominalQRIS, hasil.nominalTunai, hasil.pakaiDeposit,
          hasil.masukPiutangBaru, hasil.kelebihanKeDeposit, hasil.totalHPP, hasil.margin, catatanBaru,
          idTrx
        ]
      });

      // 4. Sinkronkan piutang nota ini
      batchOps.push({
        sql: 'DELETE FROM piutang WHERE id_trx = ?',
        params: [idTrx]
      });
      if (hasil.masukPiutangBaru > 0) {
        const { stamp } = waktuWIB();
        const idPtg = piutangLamaRow?.id_piutang || `PTG-${stamp}-${Math.floor(10 + Math.random() * 89)}`;
        batchOps.push({
          sql: `INSERT INTO piutang
                (id_piutang, tgl_beli, id_trx, nama_pelanggan, tipe_pelanggan, rincian, nominal_piutang, nominal_terbayar, sisa_piutang, status, tgl_lunas, metode_pelunasan, keterangan)
                VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'BELUM_LUNAS', '', '', ?)`,
          params: [idPtg, tglBaru, idTrx, namaPelanggan, tipePelanggan, hasil.rincianRingkas, hasil.masukPiutangBaru, hasil.masukPiutangBaru, catatanBaru]
        });
      }

      // 5. Update saldo deposit & piutang aktif pelanggan
      if (namaPelanggan === trx.nama_pelanggan) {
        const depBaru = Math.max(0, oldDepPulih - hasil.pakaiDeposit + hasil.kelebihanKeDeposit);
        const ptgBaru = Math.max(0, oldPtgPulih + hasil.masukPiutangBaru);
        if (oldPel) {
          batchOps.push({
            sql: 'UPDATE pelanggan SET saldo_deposit = ?, total_piutang_aktif = ? WHERE nama = ?',
            params: [depBaru, ptgBaru, namaPelanggan]
          });
        }
      } else {
        if (oldPel) {
          batchOps.push({
            sql: 'UPDATE pelanggan SET saldo_deposit = ?, total_piutang_aktif = ? WHERE nama = ?',
            params: [oldDepPulih, oldPtgPulih, trx.nama_pelanggan]
          });
        }
        if (createNewPel) {
          const depTarget = Math.max(0, hasil.kelebihanKeDeposit);
          const ptgTarget = Math.max(0, hasil.masukPiutangBaru);
          batchOps.push({
            sql: 'INSERT INTO pelanggan (id_pelanggan, nama, tipe, saldo_deposit, total_piutang_aktif, catatan) VALUES (?, ?, ?, ?, ?, ?)',
            params: [idPelBaru, namaPelanggan, tipePelanggan, depTarget, ptgTarget, 'Ditambahkan dari revisi nota kasir']
          });
        } else if (newPel) {
          const depTarget = Math.max(0, (Number(newPel.saldo_deposit) || 0) - hasil.pakaiDeposit + hasil.kelebihanKeDeposit);
          const ptgTarget = Math.max(0, (Number(newPel.total_piutang_aktif) || 0) + hasil.masukPiutangBaru);
          batchOps.push({
            sql: 'UPDATE pelanggan SET saldo_deposit = ?, total_piutang_aktif = ? WHERE nama = ?',
            params: [depTarget, ptgTarget, namaPelanggan]
          });
        }
      }

      await db.batch(batchOps);
      return {
        ok: true,
        idTrx,
        tanggal: tglBaru,
        hasil,
        pesan: `Nota ${idTrx} (${namaPelanggan}) berhasil direvisi!`
      };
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

      const openById = Object.fromEntries(openRows.map(r => [r.id_piutang, r]));
      const idTrxPay = `PAY-${stamp}-${Math.floor(10 + Math.random() * 89)}`;
      const batchOps = [];
      for (const pUpd of alok.piutangDiupdate) {
        batchOps.push({
          sql: 'UPDATE piutang SET nominal_terbayar = ?, sisa_piutang = ?, status = ?, tgl_lunas = ?, metode_pelunasan = ? WHERE id_piutang = ?',
          params: [pUpd.Nominal_Terbayar, pUpd.Sisa_Piutang, pUpd.Status, pUpd.Tgl_Lunas, pUpd.Metode_Pelunasan, pUpd.ID_Piutang]
        });
        const origPtg = openById[pUpd.ID_Piutang];
        const dibayarNotaIni = Math.max(0, (Number(pUpd.Nominal_Terbayar) || 0) - (Number(origPtg?.nominal_terbayar) || 0));
        if (dibayarNotaIni > 0) {
          batchOps.push({
            sql: 'INSERT INTO pelunasan_alokasi (id_trx_pembayar, id_piutang, id_trx_asal, nominal, metode) VALUES (?, ?, ?, ?, ?)',
            params: [idTrxPay, pUpd.ID_Piutang, origPtg?.id_trx || '', dibayarNotaIni, metode]
          });
        }
      }

      // Catat pembayaran pelunasan di TANGGAL BAYAR (tglLunas) sesuai mutasi BRI Merchant harian,
      // tanpa mengubah omzet/penjualan hari ini (total_belanja = 0, bayar_piutang_lama = totalTerbayar)
      batchOps.push({
        sql: `INSERT INTO transaksi
              (id_trx, tanggal, waktu, nama_pelanggan, tipe_pelanggan, rincian_ringkas, subtotal_belanja, diskon_potongan, total_belanja, bayar_piutang_lama, total_tagihan, metode_bayar, nominal_qris, nominal_tunai, pakai_deposit, masuk_piutang_baru, kelebihan_ke_deposit, total_hpp, margin, status_trx, catatan)
              VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 'AKTIF', ?)`,
        params: [
          idTrxPay, tglLunas, waktu, namaPelanggan, pel ? pel.tipe : 'Karyawan',
          `PELUNASAN PIUTANG (${alok.piutangDiupdate.length} nota)`,
          alok.totalTerbayar, alok.totalTerbayar, metode,
          metode === 'QRIS' ? alok.totalTerbayar : 0,
          (metode === 'TUNAI' || metode === 'TAGIHAN_INVOICE') ? alok.totalTerbayar : 0,
          metode === 'DEPOSIT' ? alok.totalTerbayar : 0,
          payload.keterangan || `Pelunasan piutang ${metode}`
        ]
      });

      const lebihDep = metode === 'DEPOSIT' ? 0 : alok.sisaLebihBayar;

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
        "SELECT * FROM produk WHERE aktif = 1 AND tipe_stok IN ('HARIAN', 'KONSINYASI') AND COALESCE(selalu_tersedia, 0) = 0 AND stok_saat_ini > 0"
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
        const terbawa = (item.aktif !== false && (item.tipeStok === 'STOK' || item.tipeStok === 'OPERASIONAL')) ? item.stokAkhir : 0;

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
      const allProduk = await db.all('SELECT * FROM produk ORDER BY kategori, nama_produk');
      const periodeBerjalan = allProduk.find(p => Number(p.aktif) === 1)?.periode_aktif || allProduk[0]?.periode_aktif || waktuWIB().periode;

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
        if (m.jenis_mutasi === 'BELANJA_LPJ' || m.kode_produk === 'LPJ-UM' || m.kode_produk === 'UM-BELANJA') continue;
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
      const items = allProduk
        .filter(p => Number(p.aktif) === 1 || (masukMap[p.kode] || 0) > 0 || (jualMap[p.kode] || 0) > 0 || (rusakMap[p.kode] || 0) > 0)
        .map(p => {
          const isAktif = Number(p.aktif) === 1;
          const stokAkhir = Number(p.stok_saat_ini) || 0;
          const hb = Number(p.harga_beli) || 0;
          const nilai = (isAktif && (p.tipe_stok === 'STOK' || p.tipe_stok === 'OPERASIONAL')) ? stokAkhir * hb : 0;
          totalNilaiPersediaanAkhir += nilai;
          return {
            kode: p.kode,
            namaProduk: p.nama_produk,
            kategori: p.kategori,
            tipeStok: p.tipe_stok,
            aktif: isAktif,
            stokAwalBulan: Number(p.stok_awal_bulan) || 0,
            qtyMasuk: masukMap[p.kode] || 0,
            qtyTerjual: jualMap[p.kode] || 0,
            qtyRusakTdkLaku: rusakMap[p.kode] || 0,
            stokAkhir,
            stokAwalBulanBaru: (isAktif && (p.tipe_stok === 'STOK' || p.tipe_stok === 'OPERASIONAL')) ? stokAkhir : 0,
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
        : kategori.includes('Meeting') ? 'PESANAN'
        : kategori.includes('Konsinyasi') ? 'KONSINYASI' : 'HARIAN';
      const selaluTersedia = tipeStok === 'PESANAN' ? 1 : (data.selaluTersedia ? 1 : 0);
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
          'UPDATE produk SET kategori=?, tipe_stok=?, vendor=?, nama_produk=?, harga_beli=?, harga_jual=?, isi_paket=?, harga_paket=?, stok_saat_ini=?, selalu_tersedia=?, aktif=1 WHERE kode=?',
          [kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stok, selaluTersedia, data.kode]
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
          'UPDATE produk SET kategori=?, tipe_stok=?, vendor=?, nama_produk=?, harga_beli=?, harga_jual=?, isi_paket=?, harga_paket=?, stok_saat_ini=?, selalu_tersedia=?, aktif=1 WHERE kode=?',
          [kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stok, selaluTersedia, sudahAda.kode]
        );
        if (Boolean(data.catatBelanjaHariIni) && stok > 0) {
          const randTag = Math.floor(1000 + Math.random() * 9000);
          const idLog = `STK-${stamp}-${randTag}-RE`;
          await db.run(
            `INSERT INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
             VALUES (?, ?, ?, 'STOK_MASUK', ?, ?, ?, ?, ?, ?, ?, 'Stok masuk menu harian')`,
            [idLog, tanggal, waktu, sudahAda.kode, namaClean, kategori, vendor, stok, hb, stok * hb]
          );
        }
        return { ok: true, kode: sudahAda.kode, pesan: `Menu "${namaClean}" (${sudahAda.kode}) siap dijual hari ini!` };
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

      const stokEfektif = tipeStok === 'PESANAN' ? 0 : stok;
      const catatBelanja = tipeStok !== 'PESANAN' && Boolean(data.catatBelanjaHariIni) && stokEfektif > 0;
      const stokAwalBulan = catatBelanja ? 0 : (tipeStok === 'STOK' || tipeStok === 'OPERASIONAL' ? stokEfektif : 0);

      await db.run(
        `INSERT INTO produk (kode, kategori, tipe_stok, vendor, nama_produk, harga_beli, harga_jual, isi_paket, harga_paket, stok_awal_bulan, stok_saat_ini, periode_aktif, aktif, selalu_tersedia)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [kodeBaru, kategori, tipeStok, vendor, namaClean, hb, hj, isiPaket, hargaPaket, stokAwalBulan, stokEfektif, periode, selaluTersedia]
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
     * Mengubah mode menu antara "Selalu Ada" (tetap muncul & bisa dijual walau stok 0, tidak ikut reset pagi)
     * vs "Pakai Stok" (mengikuti jumlah stok fisik).
     */
    async toggleSelaluTersedia(data) {
      const kode = String(data?.kode || '').trim();
      if (!kode) throw new Error('Kode menu tidak valid.');
      const prod = await db.first('SELECT kode, nama_produk, selalu_tersedia FROM produk WHERE kode = ?', [kode]);
      if (!prod) throw new Error('Menu tidak ditemukan.');
      const nextVal = data?.selaluTersedia !== undefined
        ? (data.selaluTersedia ? 1 : 0)
        : (Number(prod.selalu_tersedia) === 1 ? 0 : 1);
      await db.run('UPDATE produk SET selalu_tersedia = ?, aktif = 1 WHERE kode = ?', [nextVal, kode]);
      return {
        ok: true,
        kode,
        selaluTersedia: nextVal === 1,
        pesan: nextVal === 1
          ? `Menu "${prod.nama_produk}" diatur jadi SELALU ADA (tetap muncul di Kasir walau stok 0).`
          : `Menu "${prod.nama_produk}" diatur jadi PAKAI STOK.`
      };
    },

    /**
     * Menonaktifkan (menyembunyikan/mengarsipkan) menu dari kasir & daftar aktif tanpa merusak histori transaksi lama.
     */
    async hapusProduk(data) {
      const kode = typeof data === 'string' ? data : String(data?.kode || '').trim();
      if (!kode) throw new Error('Kode menu tidak valid.');
      const prod = await db.first('SELECT kode, nama_produk FROM produk WHERE kode = ?', [kode]);
      if (!prod) throw new Error('Menu tidak ditemukan.');

      await db.run('UPDATE produk SET aktif = 0 WHERE kode = ?', [kode]);
      return { ok: true, kode, pesan: `Menu "${prod.nama_produk}" dihapus dari daftar kasir (data penjualan & laporan lama tetap aman).` };
    },

    /**
     * Memulihkan kembali menu yang pernah dihapus/diarsipkan agar muncul lagi di kasir.
     */
    async aktifkanProduk(data) {
      const kode = typeof data === 'string' ? data : String(data?.kode || '').trim();
      if (!kode) throw new Error('Kode menu tidak valid.');
      const prod = await db.first('SELECT kode, nama_produk FROM produk WHERE kode = ?', [kode]);
      if (!prod) throw new Error('Menu tidak ditemukan.');

      await db.run('UPDATE produk SET aktif = 1 WHERE kode = ?', [kode]);
      return { ok: true, kode, pesan: `Menu "${prod.nama_produk}" berhasil dipulihkan ke daftar aktif.` };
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
     * Menghapus satu tahap Uang Muka (UM).
     */
    async hapusUangMuka(idUm) {
      const id = String(idUm || '').trim();
      if (!id) throw new Error('ID Uang Muka tidak valid.');
      await db.run('DELETE FROM uang_muka WHERE id_um = ?', [id]);
      return { ok: true, idUm: id, pesan: 'Data Uang Muka berhasil dihapus.' };
    },

    /**
     * Menambahkan catatan pembelian langsung dari Uang Muka (untuk LPJ).
     */
    async tambahBelanjaUM(data) {
      const { tanggal, waktu, stamp } = waktuWIB();
      const tgl = String(data.tanggal || tanggal).slice(0, 10);
      const nama = String(data.namaProduk || '').trim().toUpperCase();
      if (!nama) throw new Error('Nama barang / keperluan pembelian wajib diisi.');
      const qty = Math.max(1, Math.round(Number(data.qty) || 1));
      const hargaBeli = Math.max(0, Math.round(Number(data.hargaBeli) || 0));
      if (hargaBeli <= 0) throw new Error('Harga satuan wajib lebih dari Rp 0.');
      const kategori = String(data.kategori || 'Bahan Baku & Operasional');
      const vendor = String(data.vendor || 'BELANJA UM').trim().toUpperCase() || '-';
      const keterangan = String(data.keterangan || 'Belanja Uang Muka (LPJ)').trim();
      const randTag = Math.floor(1000 + Math.random() * 9000);
      const idLog = `UMBLJ-${stamp}-${randTag}`;

      await db.run(
        `INSERT INTO mutasi_stok (id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan)
         VALUES (?, ?, ?, 'BELANJA_LPJ', 'UM-BELANJA', ?, ?, ?, ?, ?, ?, ?)`,
        [idLog, tgl, waktu, nama, kategori, vendor, qty, hargaBeli, qty * hargaBeli, keterangan]
      );
      return { ok: true, idLog, pesan: `Pembelian "${nama}" (${qty} × Rp${hargaBeli.toLocaleString('id-ID')}) berhasil ditambahkan ke LPJ UM!` };
    },

    /**
     * Mengedit satu catatan pembelian pada rincian LPJ UM.
     */
    async editBelanjaUM(data) {
      const idLog = String(data.idLog || '').trim();
      if (!idLog) throw new Error('ID catatan belanja tidak valid.');
      const tgl = String(data.tanggal || '').slice(0, 10);
      const nama = String(data.namaProduk || '').trim();
      if (!tgl || !nama) throw new Error('Tanggal dan nama barang wajib diisi.');
      const qty = Math.max(1, Math.round(Number(data.qty) || 1));
      const hargaBeli = Math.max(0, Math.round(Number(data.hargaBeli) || 0));
      if (hargaBeli <= 0) throw new Error('Harga satuan wajib lebih dari Rp 0.');
      const kategori = String(data.kategori || 'Bahan Baku & Operasional').trim();
      const vendor = String(data.vendor || '-').trim() || '-';
      const keterangan = String(data.keterangan || '').trim();

      await db.run(
        `UPDATE mutasi_stok
         SET tanggal = ?, nama_produk = ?, kategori = ?, vendor = ?, qty = ?, harga_beli_satuan = ?, total_hpp = ?, keterangan = ?
         WHERE id_log = ?`,
        [tgl, nama, kategori, vendor, qty, hargaBeli, qty * hargaBeli, keterangan, idLog]
      );
      return { ok: true, idLog, pesan: `Catatan belanja "${nama}" berhasil diperbarui!` };
    },

    /**
     * Menghapus satu catatan pembelian dari rincian LPJ UM.
     */
    async hapusBelanjaUM(idLog) {
      const id = String(idLog || '').trim();
      if (!id) throw new Error('ID catatan belanja tidak valid.');
      await db.run('DELETE FROM mutasi_stok WHERE id_log = ?', [id]);
      return { ok: true, idLog: id, pesan: 'Catatan pembelian berhasil dihapus.' };
    },

    /**
     * Mengambil profil lengkap satu pelanggan: total belanja, total QRIS, daftar piutang, dan riwayat item yang pernah dibeli.
     */
    async ambilRiwayatPelanggan(namaPelanggan) {
      const nama = String(namaPelanggan || '').trim().toUpperCase();
      if (!nama) throw new Error('Nama pelanggan wajib diisi.');

      const [pelRow, trxRows, piutangRows] = await Promise.all([
        db.first('SELECT * FROM pelanggan WHERE UPPER(nama) = ?', [nama]),
        db.all("SELECT * FROM transaksi WHERE UPPER(nama_pelanggan) = ? AND status_trx = 'AKTIF' ORDER BY tanggal DESC, waktu DESC LIMIT 100", [nama]),
        db.all('SELECT * FROM piutang WHERE UPPER(nama_pelanggan) = ? ORDER BY status ASC, tgl_beli DESC LIMIT 100', [nama])
      ]);

      const totalBelanja = trxRows.reduce((a, t) => a + (Number(t.total_belanja) || 0), 0);
      const totalQRIS = trxRows.reduce((a, t) => a + (Number(t.nominal_qris) || 0), 0);
      const piutangAktif = piutangRows.filter(p => p.status !== 'LUNAS' && Number(p.sisa_piutang) > 0);
      const totalPiutangAktif = piutangAktif.reduce((a, p) => a + (Number(p.sisa_piutang) || 0), 0);

      return {
        nama,
        tipe: pelRow?.tipe || 'Karyawan',
        saldoDeposit: Number(pelRow?.saldo_deposit) || 0,
        totalBelanja,
        totalQRIS,
        totalPiutangAktif,
        jumlahTransaksi: trxRows.length,
        piutangList: piutangRows.map(p => ({
          ID_Piutang: p.id_piutang,
          Tgl_Beli: p.tgl_beli,
          Rincian: p.rincian || '-',
          Nominal_Piutang: Number(p.nominal_piutang) || 0,
          Nominal_Terbayar: Number(p.nominal_terbayar) || 0,
          Sisa_Piutang: Number(p.sisa_piutang) || 0,
          Status: p.status,
          Tgl_Lunas: p.tgl_lunas || '',
          Metode_Pelunasan: p.metode_pelunasan || ''
        })),
        transaksiList: trxRows.map(t => ({
          ID_Trx: t.id_trx,
          Tanggal: t.tanggal,
          Waktu: t.waktu || '',
          Rincian_Ringkas: t.rincian_ringkas || '-',
          Total_Belanja: Number(t.total_belanja) || 0,
          Bayar_Piutang_Lama: Number(t.bayar_piutang_lama) || 0,
          Metode_Bayar: t.metode_bayar,
          Nominal_QRIS: Number(t.nominal_qris) || 0,
          Masuk_Piutang_Baru: Number(t.masuk_piutang_baru) || 0,
          Catatan: t.catatan || ''
        }))
      };
    },

    /**
     * Menambah, mengubah nama/tipe, atau memperbarui catatan anggota/pelanggan.
     */
    async simpanPelanggan(data) {
      const namaBaru = String(data.namaBaru || data.nama || '').trim().toUpperCase();
      const namaLama = String(data.namaLama || '').trim().toUpperCase();
      const tipe = data.tipe === 'Departemen' ? 'Departemen' : 'Karyawan';
      const catatan = String(data.catatan || '').trim();
      if (!namaBaru) throw new Error('Nama anggota wajib diisi.');

      if (namaLama && namaLama !== namaBaru) {
        const bentrok = await db.first('SELECT nama FROM pelanggan WHERE UPPER(nama) = ?', [namaBaru]);
        if (bentrok) {
          throw new Error(`Nama "${namaBaru}" sudah terdaftar. Gunakan nama lain atau hapus data duplikat terlebih dahulu.`);
        }
        await db.batch([
          { sql: 'UPDATE pelanggan SET nama = ?, tipe = ?, catatan = ? WHERE UPPER(nama) = ?', params: [namaBaru, tipe, catatan, namaLama] },
          { sql: 'UPDATE transaksi SET nama_pelanggan = ?, tipe_pelanggan = ? WHERE UPPER(nama_pelanggan) = ?', params: [namaBaru, tipe, namaLama] },
          { sql: 'UPDATE piutang SET nama_pelanggan = ?, tipe_pelanggan = ? WHERE UPPER(nama_pelanggan) = ?', params: [namaBaru, tipe, namaLama] }
        ]);
        return { ok: true, nama: namaBaru, pesan: `Anggota "${namaLama}" diubah menjadi "${namaBaru}".` };
      }

      const existing = await db.first('SELECT nama FROM pelanggan WHERE UPPER(nama) = ?', [namaBaru]);
      if (existing) {
        await db.run('UPDATE pelanggan SET tipe = ?, catatan = ? WHERE UPPER(nama) = ?', [tipe, catatan, namaBaru]);
        return { ok: true, nama: namaBaru, pesan: `Data anggota "${namaBaru}" diperbarui.` };
      }

      await db.run(
        'INSERT INTO pelanggan (nama, tipe, saldo_deposit, total_piutang_aktif, catatan) VALUES (?, ?, 0, 0, ?)',
        [namaBaru, tipe, catatan]
      );
      return { ok: true, nama: namaBaru, pesan: `Anggota baru "${namaBaru}" berhasil ditambahkan!` };
    },

    /**
     * Menghapus anggota yang tidak memiliki hutang aktif.
     */
    async hapusPelanggan(namaInput) {
      const nama = String(namaInput || '').trim().toUpperCase();
      if (!nama) throw new Error('Nama anggota tidak valid.');
      const pel = await db.first('SELECT * FROM pelanggan WHERE UPPER(nama) = ?', [nama]);
      if (!pel) throw new Error('Anggota tidak ditemukan.');
      const hutangRow = await db.first(
        "SELECT COALESCE(SUM(sisa_piutang), 0) AS total_sisa FROM piutang WHERE UPPER(nama_pelanggan) = ? AND status = 'BELUM_LUNAS'",
        [nama]
      );
      if ((Number(hutangRow?.total_sisa) || 0) > 0 || (Number(pel.total_piutang_aktif) || 0) > 0) {
        throw new Error(`Tidak dapat menghapus "${nama}" karena masih memiliki hutang aktif.`);
      }
      await db.run('DELETE FROM pelanggan WHERE UPPER(nama) = ?', [nama]);
      return { ok: true, nama, pesan: `Anggota "${nama}" berhasil dihapus.` };
    },

    /**
     * Mengambil daftar Uang Muka (UM) beserta perhitungan otomatis Realisasi Belanja & Pengembalian/Kekurangan UM.
     */
    async ambilDaftarUangMuka() {
      const umRows = await db.all('SELECT * FROM uang_muka ORDER BY tgl_mulai_pakai DESC, id_um DESC');
      const hasil = [];

      for (const u of umRows) {
        // Rincian LPJ HANYA membaca catatan belanja LPJ resmi (BELANJA_LPJ / LPJ-UM), terpisah total dari stok masuk/penjualan kasir.
        const rincianRows = await db.all(
          `SELECT id_log, tanggal, waktu, jenis_mutasi, kode_produk, nama_produk, kategori, vendor, qty, harga_beli_satuan, total_hpp, keterangan
           FROM mutasi_stok
           WHERE tanggal >= ? AND tanggal <= ? AND (jenis_mutasi = 'BELANJA_LPJ' OR kode_produk = 'LPJ-UM' OR id_log LIKE 'LPJ-%')
           ORDER BY tanggal ASC, id_log ASC`,
          [u.tgl_mulai_pakai, u.tgl_selesai_pakai]
        );
        const rincianBelanja = rincianRows.map(r => ({
          idLog: r.id_log,
          tanggal: r.tanggal,
          waktu: r.waktu || '',
          jenisMutasi: r.jenis_mutasi,
          kodeProduk: r.kode_produk,
          namaProduk: r.nama_produk,
          kategori: r.kategori,
          vendor: r.vendor || '-',
          qty: Number(r.qty) || 0,
          hargaBeli: Number(r.harga_beli_satuan) || 0,
          totalHpp: Number(r.total_hpp) || 0,
          keterangan: r.keterangan || ''
        }));
        const realisasiBelanja = rincianBelanja.reduce((acc, r) => acc + r.totalHpp, 0);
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
          catatan: u.catatan || '',
          jumlahItemBelanja: rincianBelanja.length,
          rincianBelanja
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
      const qrisMatrixMap = {}; // { nama: { total: 0, jumlahBayar: 0, tanggalTerakhir: '', perTanggal: {} } }
      const qrisPerTanggalMap = {}; // { tanggal: { tanggal, jumlahBayar, total } }
      const perHariMap = {};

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

        if (!perHariMap[t.tanggal]) {
          perHariMap[t.tanggal] = { tanggal: t.tanggal, jumlahTrx: 0, penjualan: 0, hpp: 0, margin: 0, qris: 0, piutangBaru: 0 };
        }
        perHariMap[t.tanggal].jumlahTrx += 1;
        perHariMap[t.tanggal].penjualan += jual;
        perHariMap[t.tanggal].hpp += hpp;
        perHariMap[t.tanggal].margin += mrg;
        perHariMap[t.tanggal].qris += qris;
        perHariMap[t.tanggal].piutangBaru += ptgBaru;

        if (qris > 0) {
          tanggalSet.add(t.tanggal);
          if (!qrisMatrixMap[t.nama_pelanggan]) {
            qrisMatrixMap[t.nama_pelanggan] = { nama: t.nama_pelanggan, total: 0, jumlahBayar: 0, tanggalTerakhir: t.tanggal, perTanggal: {} };
          }
          qrisMatrixMap[t.nama_pelanggan].total += qris;
          qrisMatrixMap[t.nama_pelanggan].jumlahBayar += 1;
          if (t.tanggal > qrisMatrixMap[t.nama_pelanggan].tanggalTerakhir) {
            qrisMatrixMap[t.nama_pelanggan].tanggalTerakhir = t.tanggal;
          }
          qrisMatrixMap[t.nama_pelanggan].perTanggal[t.tanggal] = (qrisMatrixMap[t.nama_pelanggan].perTanggal[t.tanggal] || 0) + qris;

          if (!qrisPerTanggalMap[t.tanggal]) {
            qrisPerTanggalMap[t.tanggal] = { tanggal: t.tanggal, jumlahBayar: 0, total: 0 };
          }
          qrisPerTanggalMap[t.tanggal].jumlahBayar += 1;
          qrisPerTanggalMap[t.tanggal].total += qris;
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
      const itemMap = {};
      const bosMap = {};
      const mapSlotBos = (d) => {
        const nm = String(d.nama_produk || '').trim().toUpperCase();
        const kd = String(d.kode_produk || '').trim().toUpperCase();
        const kat = String(d.kategori || '').trim();
        const vend = String(d.vendor || '').trim().toUpperCase();
        if (kd === 'LCH-001' || /^NASI\s*PUTIH\b/.test(nm)) return 'persediaan_nasi';
        if (kat === 'Reguler - Snack') return 'reguler_snack';
        if (kat === 'Reguler - Lunch') return 'reguler_lunch';
        if (kat === 'Persediaan - Ice Cream') return 'persediaan_ice_cream';
        if (kat === 'Persediaan - Jajanan') return 'persediaan_jajanan';
        if (kat === 'Meeting - Training') return 'meeting_training';
        if (kat === 'Meeting - OWL') return 'meeting_owl';
        if (kat === 'Konsinyasi') {
          if (vend.includes('MEY')) return 'konsinyasi_bu_mey';
          if (vend.includes('RANI')) return 'konsinyasi_mba_rani';
          if (vend.includes('RATU')) return 'konsinyasi_mba_ratu';
          return 'konsinyasi_lainnya';
        }
        return 'persediaan_jajanan';
      };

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

        const tglD = d.tanggal || '';
        if (tglD) {
          const slot = mapSlotBos(d);
          if (!bosMap[tglD]) bosMap[tglD] = {};
          if (!bosMap[tglD][slot]) bosMap[tglD][slot] = { penjualan: 0, pembelian: 0 };
          bosMap[tglD][slot].penjualan += j;
          bosMap[tglD][slot].pembelian += h;
        }

        const v = d.vendor || '-';
        if (v !== '-') {
          if (!vendorMap[v]) vendorMap[v] = { vendor: v, qtyTerjual: 0, qtyTidakLaku: 0, nilaiHPP: 0, nilaiJual: 0 };
          vendorMap[v].qtyTerjual += q;
          vendorMap[v].nilaiHPP += h;
          vendorMap[v].nilaiJual += j;
        }

        const nmProd = String(d.nama_produk || '').trim() || 'ITEM';
        const itemKey = `${nmProd}||${k}||${v}`;
        if (!itemMap[itemKey]) {
          itemMap[itemKey] = { namaProduk: nmProd, kategori: k, vendor: v, qtyTerjual: 0, totalHPP: 0, totalOmzet: 0, margin: 0 };
        }
        itemMap[itemKey].qtyTerjual += q;
        itemMap[itemKey].totalHPP += h;
        itemMap[itemKey].totalOmzet += j;
        itemMap[itemKey].margin += (j - h);
      }

      let biayaBahanDanRusak = 0;
      let totalPembelian = 0;
      const riwayatPembelian = [];
      for (const m of mutasiRows) {
        if (m.jenis_mutasi === 'STOK_MASUK' || m.jenis_mutasi === 'RESTOCK') {
          const hppBeli = Number(m.total_hpp) || 0;
          totalPembelian += hppBeli;
          riwayatPembelian.push({
            idLog: m.id_log,
            tanggal: m.tanggal,
            waktu: m.waktu || '',
            jenisMutasi: m.jenis_mutasi,
            kodeProduk: m.kode_produk,
            namaProduk: m.nama_produk,
            kategori: m.kategori,
            vendor: m.vendor || '-',
            qty: Number(m.qty) || 0,
            hargaBeli: Number(m.harga_beli_satuan) || 0,
            totalHpp: hppBeli,
            keterangan: m.keterangan || ''
          });
        } else if (m.jenis_mutasi === 'BARANG_TIDAK_LAKU' || m.jenis_mutasi === 'EXP_RUSAK_HILANG') {
          const v = m.vendor || '-';
          if (!vendorMap[v]) vendorMap[v] = { vendor: v, qtyTerjual: 0, qtyTidakLaku: 0, nilaiHPP: 0, nilaiJual: 0 };
          vendorMap[v].qtyTidakLaku += Math.abs(Number(m.qty) || 0);
          biayaBahanDanRusak += Number(m.total_hpp) || 0;
        } else if (m.jenis_mutasi === 'PEMAKAIAN_BAHAN') {
          biayaBahanDanRusak += Number(m.total_hpp) || 0;
        }
      }
      riwayatPembelian.sort((a, b) => (b.tanggal + b.waktu).localeCompare(a.tanggal + a.waktu));

      const rekonsiliasi = (totalQRIS + totalTunai + totalPakaiDeposit + totalPiutangBaru) - totalBayarPiutangLama - totalKelebihanDeposit;
      const selisihRekonsiliasi = rekonsiliasi - totalPenjualan;
      const totalPiutangBelumLunas = piutangRows.reduce((a, p) => a + (Number(p.sisa_piutang) || 0), 0);
      const uangMukaLPJ = await this.ambilDaftarUangMuka();

      // Hitung pelunasan utang lintas hari via QRIS untuk info Estimasi Mutasi HP QRIS harian
      const pelunasanLintasHari = await db.all(
        `SELECT nama_pelanggan, tgl_beli, tgl_lunas, nominal_terbayar
         FROM piutang
         WHERE status = 'LUNAS'
           AND UPPER(COALESCE(metode_pelunasan, '')) = 'QRIS'
           AND tgl_lunas != ''
           AND tgl_lunas != tgl_beli
           AND ((tgl_lunas >= ? AND tgl_lunas <= ?) OR (tgl_beli >= ? AND tgl_beli <= ?))`,
        [mulai, selesai, mulai, selesai]
      );

      for (const pl of pelunasanLintasHari) {
        const nom = Number(pl.nominal_terbayar) || 0;
        if (nom <= 0) continue;
        // Masuk di HP QRIS pada tgl_lunas
        if (pl.tgl_lunas >= mulai && pl.tgl_lunas <= selesai) {
          if (!qrisPerTanggalMap[pl.tgl_lunas]) {
            qrisPerTanggalMap[pl.tgl_lunas] = {
              tanggal: pl.tgl_lunas, jumlahBayar: 0, total: 0,
              pelunasanMasukHariIni: 0, pelunasanKeluarKeTglLain: 0, rincianPelunasanMasuk: []
            };
          }
          qrisPerTanggalMap[pl.tgl_lunas].pelunasanMasukHariIni = (qrisPerTanggalMap[pl.tgl_lunas].pelunasanMasukHariIni || 0) + nom;
          if (!qrisPerTanggalMap[pl.tgl_lunas].rincianPelunasanMasuk) qrisPerTanggalMap[pl.tgl_lunas].rincianPelunasanMasuk = [];
          qrisPerTanggalMap[pl.tgl_lunas].rincianPelunasanMasuk.push(`${pl.nama_pelanggan} Rp${nom.toLocaleString('id-ID')} (utang ${String(pl.tgl_beli || '').slice(5)})`);
        }
        // Di pembukuan nempel di tgl_beli, jadi di HP QRIS tgl_beli belum masuk saat itu
        if (pl.tgl_beli >= mulai && pl.tgl_beli <= selesai && qrisPerTanggalMap[pl.tgl_beli]) {
          qrisPerTanggalMap[pl.tgl_beli].pelunasanKeluarKeTglLain = (qrisPerTanggalMap[pl.tgl_beli].pelunasanKeluarKeTglLain || 0) + nom;
        }
      }

      const perTanggalQris = Object.values(qrisPerTanggalMap)
        .map(r => {
          const masuk = r.pelunasanMasukHariIni || 0;
          const keluar = r.pelunasanKeluarKeTglLain || 0;
          return {
            tanggal: r.tanggal,
            jumlahBayar: r.jumlahBayar || 0,
            total: r.total || 0,
            pelunasanMasukHariIni: masuk,
            pelunasanKeluarKeTglLain: keluar,
            rincianPelunasanMasuk: r.rincianPelunasanMasuk || [],
            estimasiMutasiHP: Math.max(0, (r.total || 0) - keluar + masuk)
          };
        })
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal));

      return {
        ringkasan: {
          jumlahTransaksi: trxRows.length,
          totalPenjualan,
          totalHPP,
          totalMarginKotor: totalMargin,
          biayaBahanDanRusak,
          marginBersihOperasional: totalMargin - biayaBahanDanRusak,
          persenMargin: totalPenjualan > 0 ? Number(((totalMargin / totalPenjualan) * 100).toFixed(1)) : 0,
          totalPembelian,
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
        perHari: Object.values(perHariMap).sort((a, b) => a.tanggal.localeCompare(b.tanggal)),
        matriksHarianBos: {
          tanggalList: Object.keys(bosMap).sort(),
          perTanggal: bosMap
        },
        perVendor: Object.values(vendorMap).sort((a, b) => b.nilaiJual - a.nilaiJual),
        perItem: Object.values(itemMap).sort((a, b) => b.totalOmzet - a.totalOmzet),
        qrisMatrix: {
          tanggalKolom: Array.from(tanggalSet).sort(),
          barisPelanggan: Object.values(qrisMatrixMap).sort((a, b) => b.total - a.total),
          perTanggal: perTanggalQris
        },
        riwayatPembelian,
        uangMukaLPJ,
        piutangAktif: piutangRows
          .map(p => ({
            idPiutang: p.id_piutang,
            tglBeli: p.tgl_beli,
            namaPelanggan: p.nama_pelanggan,
            tipePelanggan: p.tipe_pelanggan || 'Karyawan',
            rincian: p.rincian || '-',
            nominalPiutang: Number(p.nominal_piutang) || 0,
            nominalTerbayar: Number(p.nominal_terbayar) || 0,
            sisaPiutang: Number(p.sisa_piutang) || 0,
            keterangan: p.keterangan || ''
          }))
          .sort((a, b) => (a.tglBeli + a.namaPelanggan).localeCompare(b.tglBeli + b.namaPelanggan)),
        detailPenjualan: detailRows.map(d => ({
          idTrx: d.id_trx,
          tanggal: d.tanggal,
          kodeProduk: d.kode_produk,
          namaProduk: d.nama_produk,
          kategori: d.kategori,
          vendor: d.vendor || '-',
          qty: Number(d.qty) || 0,
          hargaBeli: Number(d.harga_beli_satuan) || 0,
          subtotalHPP: Number(d.subtotal_hpp) || 0,
          hargaJual: Number(d.harga_jual_efektif) || 0,
          subtotalJual: Number(d.subtotal_jual) || 0,
          margin: (Number(d.subtotal_jual) || 0) - (Number(d.subtotal_hpp) || 0)
        })),
        riwayatTransaksi: trxRows.map(t => ({
          ID_Trx: t.id_trx,
          Tanggal: t.tanggal,
          Waktu: t.waktu,
          Nama_Pelanggan: t.nama_pelanggan,
          Rincian_Ringkas: t.rincian_ringkas,
          Total_Belanja: Number(t.total_belanja) || 0,
          Total_HPP: Number(t.total_hpp) || 0,
          Bayar_Piutang_Lama: Number(t.bayar_piutang_lama) || 0,
          Metode_Bayar: t.metode_bayar,
          Nominal_QRIS: Number(t.nominal_qris) || 0,
          Masuk_Piutang_Baru: Number(t.masuk_piutang_baru) || 0,
          Margin: Number(t.margin) || 0,
          Catatan: t.catatan || ''
        }))
      };
    },

    /**
     * Memperbarui status presence pengguna aktif (ala Canva multiplayer) & mengembalikan daftar user online + log terbaru.
     * Mode `cursorOnly: true` melewati query log & cleanup agar update kursor secepat mungkin.
     */
    async heartbeatPresence(payload) {
      const now = Date.now();
      const sid = String(payload?.sessionId || '').trim();
      const username = String(payload?.username || 'admin').trim().toLowerCase();
      const displayName = String(payload?.displayName || username).trim();
      const role = String(payload?.role || 'ADMIN').trim().toUpperCase();
      const halaman = String(payload?.halaman || 'Kasir').trim().slice(0, 40);
      const aktivitas = String(payload?.aktivitas || `Membuka ${halaman}`).trim().slice(0, 120);
      const cursorX = Number.isFinite(Number(payload?.cursorX)) ? Number(payload.cursorX) : -1;
      const cursorY = Number.isFinite(Number(payload?.cursorY)) ? Number(payload.cursorY) : -1;
      const cursorOnly = Boolean(payload?.cursorOnly);
      const warnaMap = { ADMIN: '#10b981', PENGELOLA: '#f59e0b', KEUANGAN: '#3b82f6' };
      const warna = warnaMap[role] || '#8b5cf6';

      if (sid) {
        if (cursorOnly) {
          await db.run(
            `INSERT OR REPLACE INTO live_sessions
             (session_id, username, display_name, role, halaman, aktivitas, cursor_x, cursor_y, warna, last_seen_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [sid, username, displayName, role, halaman, aktivitas, cursorX, cursorY, warna, now]
          );
        } else {
          await db.batch([
            {
              sql: `INSERT OR REPLACE INTO live_sessions
                    (session_id, username, display_name, role, halaman, aktivitas, cursor_x, cursor_y, warna, last_seen_ms)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              params: [sid, username, displayName, role, halaman, aktivitas, cursorX, cursorY, warna, now]
            },
            {
              sql: 'DELETE FROM live_sessions WHERE last_seen_ms < ?',
              params: [now - 5 * 60 * 1000]
            }
          ]);
        }
      }

      if (cursorOnly) {
        const onlineRows = await db.all(
          'SELECT * FROM live_sessions WHERE last_seen_ms >= ? ORDER BY last_seen_ms DESC',
          [now - 25000]
        );
        return {
          serverTimeMs: now,
          cursorOnly: true,
          onlineUsers: onlineRows.map(r => ({
            sessionId: r.session_id,
            username: r.username,
            displayName: r.display_name,
            role: r.role,
            halaman: r.halaman,
            aktivitas: r.aktivitas,
            cursorX: Number(r.cursor_x),
            cursorY: Number(r.cursor_y),
            warna: r.warna,
            lastSeenMs: Number(r.last_seen_ms)
          }))
        };
      }

      const [onlineRows, logRows] = await Promise.all([
        db.all('SELECT * FROM live_sessions WHERE last_seen_ms >= ? ORDER BY last_seen_ms DESC', [now - 25000]),
        db.all('SELECT * FROM live_activity_log ORDER BY id DESC LIMIT 30')
      ]);

      return {
        serverTimeMs: now,
        onlineUsers: onlineRows.map(r => ({
          sessionId: r.session_id,
          username: r.username,
          displayName: r.display_name,
          role: r.role,
          halaman: r.halaman,
          aktivitas: r.aktivitas,
          cursorX: Number(r.cursor_x),
          cursorY: Number(r.cursor_y),
          warna: r.warna,
          lastSeenMs: Number(r.last_seen_ms)
        })),
        recentLogs: logRows.map(l => ({
          id: l.id,
          waktu: l.waktu_wib,
          username: l.username,
          displayName: l.display_name,
          role: l.role,
          aksi: l.aksi,
          ringkasan: l.ringkasan
        }))
      };
    },

    /**
     * Menghapus sesi presence saat user keluar / menutup tab.
     */
    async keluarPresence(sessionId) {
      const sid = String(sessionId || '').trim();
      if (sid) {
        await db.run('DELETE FROM live_sessions WHERE session_id = ?', [sid]);
      }
      return { ok: true };
    },

    /**
     * Mencatat satu baris aktivitas penting ke feed live tracking & riwayat penggunaan fitur.
     */
    async catatAktivitas({ username, displayName, role, aksi, ringkasan }) {
      const { tanggal, waktu } = waktuWIB();
      const waktuWib = `${tanggal.slice(5)} ${waktu}`;
      await db.run(
        `INSERT INTO live_activity_log (waktu_wib, username, display_name, role, aksi, ringkasan)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [waktuWib, String(username || 'admin'), String(displayName || 'Admin'), String(role || 'ADMIN'), String(aksi || ''), String(ringkasan || '').slice(0, 300)]
      );
      await db.run('DELETE FROM live_activity_log WHERE id NOT IN (SELECT id FROM live_activity_log ORDER BY id DESC LIMIT 300)');
      return { ok: true };
    },

    /**
     * Mengambil riwayat penggunaan fitur lengkap dengan filter opsional per pengguna / aksi / kata kunci.
     */
    async ambilRiwayatAktivitas(filter = {}) {
      const limit = Math.min(300, Math.max(10, Number(filter?.limit) || 150));
      const username = String(filter?.username || '').trim().toLowerCase();
      const aksi = String(filter?.aksi || '').trim();
      const where = [];
      const params = [];

      if (username && username !== 'all') {
        where.push('LOWER(username) = ?');
        params.push(username);
      }
      if (aksi && aksi !== 'ALL') {
        where.push('aksi = ?');
        params.push(aksi);
      }

      const sql = `SELECT * FROM live_activity_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
      params.push(limit);

      const [rows, userRows] = await Promise.all([
        db.all(sql, params),
        db.all('SELECT DISTINCT username, display_name, role FROM live_activity_log ORDER BY display_name')
      ]);

      return {
        logs: rows.map(l => ({
          id: l.id,
          waktu: l.waktu_wib,
          username: l.username,
          displayName: l.display_name,
          role: l.role,
          aksi: l.aksi,
          ringkasan: l.ringkasan
        })),
        users: userRows.map(u => ({
          username: u.username,
          displayName: u.display_name,
          role: u.role
        }))
      };
    },

    async simpanLampiranNota(payload) {
      const id = String(payload.id || `NOTA-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim();
      const tanggal = String(payload.tanggal || '').trim();
      const keterangan = String(payload.keterangan || '').trim();
      const nominal = Math.max(0, Math.round(Number(payload.nominal) || 0));
      const isGabungan = payload.isGabungan ? 1 : 0;
      const rincianGabungan = String(payload.rincianGabungan || '').trim();
      const mimeType = String(payload.mimeType || 'image/jpeg').trim();
      const dataUrl = String(payload.dataUrl || '').trim();
      if (!tanggal) throw new Error('Tanggal nota wajib diisi.');
      if (!dataUrl || !dataUrl.startsWith('data:image/')) {
        throw new Error('Data foto nota tidak valid.');
      }
      if (dataUrl.length > 1_200_000) {
        throw new Error('Ukuran foto terlalu besar setelah dikompres. Coba foto ulang dengan resolusi lebih kecil.');
      }
      await db.run(
        `INSERT OR REPLACE INTO lampiran_nota (id, tanggal, keterangan, nominal, is_gabungan, rincian_gabungan, mime_type, data_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, tanggal, keterangan, nominal, isGabungan, rincianGabungan, mimeType, dataUrl]
      );
      return { ok: true, id, tanggal, keterangan, nominal, isGabungan: !!isGabungan };
    },

    async ambilDaftarLampiranNota() {
      const rows = await db.all(
        `SELECT id, tanggal, keterangan, nominal, is_gabungan, rincian_gabungan, mime_type, data_url, created_at
         FROM lampiran_nota
         ORDER BY tanggal DESC, created_at DESC`
      );
      return rows.map(r => ({
        id: r.id,
        tanggal: r.tanggal,
        keterangan: r.keterangan || '',
        nominal: Number(r.nominal) || 0,
        isGabungan: Boolean(r.is_gabungan),
        rincianGabungan: r.rincian_gabungan || '',
        mimeType: r.mime_type || 'image/jpeg',
        dataUrl: r.data_url,
        createdAt: r.created_at
      }));
    },

    async hapusLampiranNota(idInput) {
      const id = String(idInput || '').trim();
      if (!id) throw new Error('ID foto nota tidak valid.');
      await db.run('DELETE FROM lampiran_nota WHERE id = ?', [id]);
      return { ok: true, id };
    }
  };
}

module.exports = { createRepository, waktuWIB };
