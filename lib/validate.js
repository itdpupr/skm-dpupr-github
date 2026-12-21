// Validasi isian responden (fungsi murni, ada tesnya). Dipakai submitSurvey di server;
// aturan yang sama dicerminkan di frontend hanya untuk kenyamanan, server tetap penentu.
import { PENDIDIKAN, KERJA } from './config.js';
import { AppError } from './auth.js';

export const USIA_MIN = 10,
  USIA_MAKS = 120,
  HARI_MAKS = 365;

const NAMA_RE = /^[\p{L}\p{M}][\p{L}\p{M} .,'’-]{1,99}$/u;
const bersih = (v, max) =>
  String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const geser = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** today: "YYYY-MM-DD" menurut zona waktu WITA. Mengembalikan data yang sudah dibersihkan. */
export function validateResponden(d = {}, today) {
  if (d.setuju !== true)
    throw new AppError('Mohon centang pernyataan persetujuan penggunaan data pribadi untuk melanjutkan.');

  const tanggal = String(d.tanggal || '').trim();
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) ||
    new Date(tanggal + 'T00:00:00Z').toISOString().slice(0, 10) !== tanggal
  )
    throw new AppError('Tanggal menerima layanan tidak valid.');
  if (tanggal > today) throw new AppError('Tanggal menerima layanan tidak boleh melebihi hari ini.');
  if (tanggal < geser(today, -HARI_MAKS))
    throw new AppError('Tanggal menerima layanan terlalu lama (maksimal 1 tahun terakhir).');

  const nama = bersih(d.nama, 100);
  if (nama.length < 2) throw new AppError('Nama lengkap wajib diisi.');
  if (!NAMA_RE.test(nama))
    throw new AppError('Nama hanya boleh berisi huruf, spasi, titik, koma, apostrof, dan tanda hubung.');

  if (!['Laki-Laki', 'Perempuan'].includes(d.jk)) throw new AppError('Jenis kelamin wajib dipilih.');

  const usiaStr = String(d.usia == null ? '' : d.usia).trim();
  const usia = /^\d{1,3}$/.test(usiaStr) ? Number(usiaStr) : NaN;
  if (!(usia >= USIA_MIN && usia <= USIA_MAKS))
    throw new AppError(`Usia harus berupa angka bulat ${USIA_MIN}–${USIA_MAKS} tahun.`);

  const pendidikan = String(d.pendidikan || '').trim(),
    pekerjaan = String(d.pekerjaan || '').trim();
  if (!PENDIDIKAN.includes(pendidikan)) throw new AppError('Pendidikan wajib dipilih dari daftar.');
  if (!KERJA.includes(pekerjaan)) throw new AppError('Pekerjaan wajib dipilih dari daftar.');

  let telp = String(d.telp || '').trim();
  if (telp) {
    const digit = telp.replace(/\D/g, '');
    if (!/^\+?[0-9][0-9 \-]*$/.test(telp) || digit.length < 8 || digit.length > 15)
      throw new AppError('Nomor telepon tidak valid (8–15 angka, boleh diawali +).');
    telp = telp.replace(/\s+/g, ' ');
  }

  const saran = String(d.saran == null ? '' : d.saran)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 1000);
  return { tanggal, nama, jk: d.jk, usia, pendidikan, pekerjaan, telp, saran };
}

/** Jawaban harus bilangan bulat 1..max untuk SETIAP pertanyaan aktif. */
export function validateJawaban(ans, qs) {
  const a = ans && typeof ans === 'object' && !Array.isArray(ans) ? ans : {};
  return qs.map((p, i) => {
    const raw = String(a[p.id] == null ? '' : a[p.id]).trim();
    const v = /^[1-9]$/.test(raw) ? Number(raw) : NaN;
    if (!(v >= 1 && v <= p.max))
      throw new AppError(`Pertanyaan ${i + 1} belum dijawab atau jawabannya tidak valid.`);
    return { pid: p.id, teks: p.teks, v, max: p.max, label: p.labels[5 - v] || '' };
  });
}
