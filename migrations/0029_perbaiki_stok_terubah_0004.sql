-- Perbaiki 18 produk tipe STOK yang stok_saat_ini-nya ikut ter-reset ke angka SO 4 Des
-- saat wrangler d1 migrations apply tidak sengaja menjalankan ulang 0004_so_desember_4.sql.
-- Nilai dihitung: MAX(0, SO_4_Des - terjual_5_sd_20_Des - terjual_21_Des).
-- Item yang terlihat sudah di-update manual/restock (TELOR NEW, KERUPUK, CIRENG RUJAK,
-- HAKU BLUEBERRY CHEESE CAKE CUP, RISOL ROGUT, ES JERUK PERAS) sengaja tidak diubah.

UPDATE produk SET stok_saat_ini = 18 WHERE kode = 'JJN-020'; -- ASTOR (SO4=30 - J5-20=10 - J21=2)
UPDATE produk SET stok_saat_ini = 1  WHERE kode = 'JJN-003'; -- BENGBENG (SO4=7 - J5-20=5 - J21=1)
UPDATE produk SET stok_saat_ini = 19 WHERE kode = 'JJN-034'; -- BETTER (SO4=22 - J5-20=2 - J21=1)
UPDATE produk SET stok_saat_ini = 43 WHERE kode = 'JJN-008'; -- CHOCOLATOS (SO4=87 - J5-20=37 - J21=7)
UPDATE produk SET stok_saat_ini = 13 WHERE kode = 'JJN-031'; -- FRECHFRIS (SO4=15 - J5-20=1 - J21=1)
UPDATE produk SET stok_saat_ini = 4  WHERE kode = 'ICE-002'; -- FROSTBITE KOPI JELLY & BOBA (SO4=6 - J5-20=2 - J21=0)
UPDATE produk SET stok_saat_ini = 12 WHERE kode = 'ICE-003'; -- FROSTBITE STIK & JCONE & CUP (SO4=28 - J5-20=16 - J21=0)
UPDATE produk SET stok_saat_ini = 7  WHERE kode = 'JJN-037'; -- INDOMIE GORENG BIASA (SO4=15 - J5-20=7 - J21=1)
UPDATE produk SET stok_saat_ini = 2  WHERE kode = 'JJN-015'; -- MAKARONI (SO4=5 - J5-20=3 - J21=0)
UPDATE produk SET stok_saat_ini = 0  WHERE kode = 'JJN-007'; -- MIE GEMEZ (SO4=4 - J5-20=4 - J21=0)
UPDATE produk SET stok_saat_ini = 45 WHERE kode = 'JJN-026'; -- MIE KREMES (SO4=86 - J5-20=31 - J21=10)
UPDATE produk SET stok_saat_ini = 8  WHERE kode = 'JJN-019'; -- MIE SOBA (SO4=16 - J5-20=8 - J21=0)
UPDATE produk SET stok_saat_ini = 13 WHERE kode = 'JJN-028'; -- MOCABE LVL 15 (SO4=21 - J5-20=8 - J21=0)
UPDATE produk SET stok_saat_ini = 3  WHERE kode = 'JJN-021'; -- OREO (SO4=29 - J5-20=11 - J21=15)
UPDATE produk SET stok_saat_ini = 3  WHERE kode = 'JJN-042'; -- POP MIE ALL VARIAN (SO4=4 - J5-20=1 - J21=0)
UPDATE produk SET stok_saat_ini = 3  WHERE kode = 'JJN-023'; -- POTABEE (SO4=7 - J5-20=3 - J21=1)
UPDATE produk SET stok_saat_ini = 0  WHERE kode = 'JJN-033'; -- SALTCHEESE (SO4=10 - J5-20=10 - J21=0)
UPDATE produk SET stok_saat_ini = 4  WHERE kode = 'ICE-011'; -- WAKU WAKU ALL VARIAN (SO4=20 - J5-20=15 - J21=1)
