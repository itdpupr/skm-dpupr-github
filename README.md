# SKM PUPR Barito Kuala — versi Vercel

Konversi dari Google Apps Script + Google Sheets menjadi aplikasi Node.js + Postgres yang berjalan di Vercel.

```
public/index.html   Frontend (sama seperti sebelumnya; google.script.run diganti fetch)
api/rpc.js          Satu endpoint serverless: POST /api/rpc { fn, args }
lib/handlers.js     Semua fungsi backend (port dari Code.js)
lib/dashboard.js    Perhitungan IKM / mutu / tren (fungsi murni, ada tesnya)
lib/auth.js         Hash password (scrypt) & token sesi bertanda tangan
lib/db.js           Koneksi Postgres + pembuatan tabel otomatis
```

## Deploy

1. **Database.** Di dashboard Vercel: *Storage → Create → Neon (Postgres)* dan hubungkan ke project.
   Variabel `DATABASE_URL` terisi otomatis. (Boleh juga Postgres lain, selama memakai Neon driver/URL Neon.)
2. **Environment Variables** (Project → Settings → Environment Variables):
   | Nama | Isi |
   |---|---|
   | `SESSION_SECRET` | string acak panjang: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
   | `ADMIN_USERNAME` | mis. `admin` |
   | `ADMIN_PASSWORD` | password admin utama (tidak lagi tertulis di kode) |
3. **Deploy**: push ke GitHub lalu *Import Project* di Vercel, atau jalankan `npx vercel --prod`.
4. Buka situs. Tabel dan 3 kategori + pertanyaan bawaan dibuat otomatis pada permintaan pertama.
   Akun admin dibuat saat login pertama dari `ADMIN_USERNAME` / `ADMIN_PASSWORD`.

Uji lokal: `npm install`, salin `.env.example` ke `.env`, lalu `npx vercel dev`.
Tes logika: `npm test`.

## Admin per bidang

Frontend mendukung admin yang hanya memegang satu kategori (`kat` = `K1`, `K2`, atau `K3`); `ALL` = semua bidang.
Belum ada layar untuk membuatnya, jadi tambahkan lewat SQL:

```bash
npm run hash -- "passwordnya"      # menghasilkan nilai password_hash
```
```sql
insert into admin(username, password_hash, nama, kat)
values ('sktr', '<hasil hash>', 'Admin SKTR', 'K1');
```

## Perbedaan dari versi Apps Script

- Database: Google Sheets → Postgres. Data lama **tidak** ikut pindah otomatis.
- Sesi login: token bertanda tangan (berlaku 6 jam), bukan `CacheService`. Logout menghapus token di browser; token tidak bisa dicabut dari server sebelum kedaluwarsa.
- Password: scrypt. Hash SHA-256 lama dari Apps Script tetap diterima dan diperbarui otomatis saat login.
- Jawaban kini menyimpan skala maksimum (4 atau 5) saat diisi, sehingga perhitungan tetap benar walau pertanyaan kemudian dihapus.
