# Standar Kerja Agentic — MIG Cafe POS

Aturan ini otomatis aktif di proyek ini supaya AI bisa **Planning → Eksekusi → Evaluasi → Deploy** tanpa perlu diinstruksikan ulang.

## 1. Gaya & Batasan Perubahan (Ponytail)
- Buat perubahan **sekecil mungkin** yang menyelesaikan tugas secara tuntas.
- **Jangan tambah tombol, filter, atau subteks** yang tidak diminta user. UI harus lega dan mudah dibaca.
- Sebelum menghapus/mengubah elemen HTML (`id="..."`), **wajib grep** semua `getElementById` pemanggilnya di `public/index.html` agar tidak ada error `null`.

## 2. Aturan Data & Database
- **Uang Muka / LPJ (`BELANJA_LPJ`)** harus selalu terpisah dari stok masuk kasir harian (`STOK_MASUK` / `RESTOCK`).
- File migrasi baru ditaruh di `migrations/00XX_<nama>.sql` dan bersifat idempoten (`INSERT OR REPLACE` / `IF NOT EXISTS`).
- Untuk menjalankan migrasi ke Cloudflare D1 produksi, gunakan:
  ```powershell
  npx.cmd wrangler d1 execute mig-cafe-db --remote --file=migrations/<nama_file>.sql -y
  ```
  *(Jangan pakai `d1 migrations apply` karena migrasi lama dijalankan langsung via `d1 execute`.)*

## 3. Evaluasi Wajib Sebelum Deploy / Commit
1. Cek syntax inline JS di `public/index.html`:
   ```powershell
   node -e "const fs=require('fs');const h=fs.readFileSync('public/index.html','utf8');[...h.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].forEach(m=>new Function(m[1]));console.log('JS OK');"
   ```
2. Jalankan seluruh unit test dan pastikan **0 fail**:
   ```powershell
   node --test
   ```
3. Setiap logika baru non-trivial (uang, filter, edit/hapus data) wajib ditambah minimal 1 unit test di `tests/`.

## 4. Deploy & Git
- Deploy ke `migcafe.my.id`: `npx.cmd wrangler deploy`
- Commit rapi dengan format Conventional Commits (`feat:`, `fix:`, `test:`, `refactor:`, `docs:`).
- Untuk perubahan besar/berisiko (hapus data produksi, ubah skema tabel inti), konfirmasi ke user dulu sebelum eksekusi.
