# SKM Dinas PUPR Barito Kuala

Aplikasi Survei Kepuasan Masyarakat untuk layanan tata ruang, bangunan gedung, dan peil banjir.
Masyarakat mengisi survei lewat ponsel atau QR di loket, lalu petugas memantau hasilnya di halaman admin.

## Yang bisa dilakukan

- **Dashboard:** nilai IKM per periode, target tahunan, dan perbandingan dengan periode sebelumnya.
- **Tindak Lanjut:** setiap saran bisa diberi status, penanggung jawab, dan catatan.
- **Data Responden:** daftar isian dan unduhan CSV.
- **Pengaturan:** pertanyaan, akun admin, QR Code, dan riwayat aktivitas.
- **Hasil untuk publik:** `/ringkasan.html`, hanya angka rekap.

## Memasang di Vercel

1. Impor repositori ke Vercel, lalu hubungkan database Neon (Storage → Neon).
2. Isi Environment Variables:

| Nama | Keterangan |
|---|---|
| `SESSION_SECRET` | Teks acak yang panjang |
| `ADMIN_USERNAME` | Akun utama (superadmin) |
| `ADMIN_PASSWORD` | Password awal akun utama |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Opsional, untuk CAPTCHA |
| `SURVEY_MAX_PER_JAM` | Opsional, batas kiriman per jaringan (bawaan 20) |
| `RETENSI_HARI` | Opsional, bawaan 183 hari |

3. Deploy. Tabel database disiapkan otomatis saat pertama kali dibuka.

## Data pribadi

Setelah 6 bulan, nama dan nomor telepon responden diganti secara permanen saat ada admin yang masuk.
Jawaban survei tetap tersimpan. Cadangkan lebih dulu jika data tersebut masih diperlukan.

## Untuk pengembang

```bash
npm install
npm test
npx vercel dev
```
