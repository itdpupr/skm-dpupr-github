import { q, uid, bump, getMeta, ensureSchema, hit, audit } from './db.js';
import { AppError, SessionError, hashPassword, verifyPassword, makeToken, readToken } from './auth.js';
import { buildDashboard } from './dashboard.js';
import { JUDUL, TZ, MAX_FAIL, FAIL_WINDOW_MIN } from './config.js';
import { validateResponden, validateJawaban } from './validate.js';

const str = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);

/* ---------- Util ---------- */
const qOut = p => ({
  id: p.id, kategori: p.kategori, teks: p.teks, labels: p.labels,
  max: p.labels[0] ? 5 : 4, urutan: p.urutan, aktif: p.aktif
});

const getKategori = async id => (await q('select id, nama from kategori where id = $1', [id]))[0];

/** Admin bidang hanya boleh mengakses kategorinya sendiri; admin 'ALL' bebas memilih. */
const scopeKat = (admin, kat) => (admin.kat !== 'ALL' ? admin.kat : kat || '');

async function requireKat(admin, kat) {
  let id = scopeKat(admin, kat);
  if (!id) id = (await q('select id from kategori order by id limit 1'))[0]?.id;
  const k = id && (await getKategori(id));
  if (!k) throw new AppError('Kategori tidak valid.');
  return k;
}

/* ================= PUBLIK (Responden) ================= */
export async function getInit() {
  const kategori = await q('select id, nama from kategori order by id');
  return { judul: JUDUL, kategori, qver: await getMeta('qver'),
    captchaKey: process.env.TURNSTILE_SECRET ? process.env.TURNSTILE_SITE_KEY || '' : '' };
}

export const getPublicVersion = () => getMeta('qver');

export async function getQuestions(kat) {
  const rows = await q(
    'select * from pertanyaan where kategori = $1 and aktif order by urutan, id', [str(kat, 20)]);
  return rows.map(qOut);
}

async function cekCaptcha(token, ip) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret || !process.env.TURNSTILE_SITE_KEY) return; // CAPTCHA belum diaktifkan
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret, response: str(token, 2048), remoteip: ip })
  }).then(x => x.json());
  if (!r.success) throw new AppError('Verifikasi CAPTCHA gagal. Silakan ulangi.');
}

export async function submitSurvey(ip, d = {}) {
  const maks = Number(process.env.SURVEY_MAX_PER_JAM) || 20;
  if (await hit('survey:' + ip, 60) > maks) throw new AppError('Terlalu banyak kiriman dari jaringan ini. Coba lagi nanti.');
  await cekCaptcha(d.captcha, ip);
  const kat = await getKategori(str(d.kategori, 20));
  if (!kat) throw new AppError('Kategori tidak valid.');

  const today = (await q(`select to_char(now() at time zone $1::text, 'YYYY-MM-DD') as d`, [TZ]))[0].d;
  const { tanggal, nama, jk, usia, pendidikan, pekerjaan, telp, saran } = validateResponden(d, today);

  const qs = await getQuestions(kat.id);
  if (!qs.length) throw new AppError('Belum ada pertanyaan pada kategori ini.');
  const rows = validateJawaban(d.jawaban, qs);

  // Cegah kiriman ganda (klik dua kali / refresh): orang & layanan yang sama dalam 10 menit terakhir.
  const dup = await q(
    `select 1 from responden where kategori = $1 and lower(nama) = lower($2) and tanggal = $3::date and dihapus_pada is null
       and waktu_isi > now() - interval '10 minutes' limit 1`, [kat.id, nama, tanggal]);
  if (dup.length) throw new AppError('Survey Anda sudah terkirim. Terima kasih.');

  const id = uid();
  // Satu statement = atomik: responden dan seluruh jawabannya masuk bersama atau tidak sama sekali.
  await q(
    `with r as (
       insert into responden(id, tanggal, nama, jk, telp, usia, pendidikan, pekerjaan, kategori, saran)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id)
     insert into jawaban(resp_id, kategori, pertanyaan_id, pertanyaan, nilai, maks, label)
     select $1, $9, * from unnest($11::text[], $12::text[], $13::int[], $14::int[], $15::text[])`,
    [id, tanggal, nama, jk, telp, usia, pendidikan, pekerjaan, kat.id, saran,
      rows.map(x => x.pid), rows.map(x => x.teks), rows.map(x => x.v), rows.map(x => x.max), rows.map(x => x.label)]
  );
  await bump('dver');
  return { ok: true };
}

/* ================= AUTENTIKASI ADMIN ================= */
async function seedAdminIfEmpty() {
  if ((await q('select 1 from admin limit 1')).length) return;
  const u = str(process.env.ADMIN_USERNAME, 50).toLowerCase(), p = process.env.ADMIN_PASSWORD;
  if (!u || !p) return;
  await q(`insert into admin(username, password_hash, nama, kat) values ($1,$2,'Administrator','ALL')
           on conflict do nothing`, [u, hashPassword(p)]);
}

/** Retensi data pribadi: bawaan 6 bulan (183 hari), bisa diubah lewat RETENSI_HARI. Nama & telepon lama dihapus permanen. */
async function anonimkan() {
  const hari = parseInt(process.env.RETENSI_HARI || '183', 10);
  if (!(hari > 0)) return;
  await q(`update responden set nama = '(dianonimkan)', telp = ''
           where nama <> '(dianonimkan)' and waktu_isi < now() - make_interval(days => $1::int)`, [hari]);
}

export async function adminLogin(ip, user, pass) {
  await seedAdminIfEmpty();
  const uname = str(user, 50).toLowerCase();
  pass = String(pass ?? '').slice(0, 100);
  const fk = `login:${ip}:${uname}`;
  // Dihitung SEBELUM verifikasi agar permintaan serentak tidak lolos.
  const perIp = await hit('login:' + ip, FAIL_WINDOW_MIN);
  if (perIp > MAX_FAIL * 6 || await hit(fk, FAIL_WINDOW_MIN) > MAX_FAIL)
    throw new AppError(`Terlalu banyak percobaan. Coba lagi dalam ${FAIL_WINDOW_MIN} menit.`);

  const a = (await q('select * from admin where username = $1', [uname]))[0];
  const chk = a ? verifyPassword(pass, a.password_hash) : (hashPassword(pass), { ok: false }); // hash semu: waktu respons sama
  if (!a || !chk.ok) throw new AppError('Username atau password salah.');
  await q('delete from rate_limit where k = $1', [fk]);
  await q(`delete from rate_limit where first_at < now() - interval '1 day'`);
  await anonimkan();
  await audit(a.username, 'login', '', { ip });
  if (chk.legacy) await q('update admin set password_hash = $2 where username = $1', [uname, hashPassword(pass)]);

  const katNama = a.kat === 'ALL' ? 'Semua Bidang' : (await getKategori(a.kat))?.nama || a.kat;
  return { token: makeToken(a.username, a.token_version), nama: a.nama || a.username, kat: a.kat, katNama, superadmin: isSuper(a) };
}

/** Superadmin = akun utama sesuai ADMIN_USERNAME. */
const isSuper = a => a.username === str(process.env.ADMIN_USERNAME, 50).toLowerCase();

/** Dipanggil dispatcher untuk semua fungsi admin: token -> baris admin. */
export async function authenticate(token) {
  const p = readToken(token);
  const a = (await q('select username, nama, kat, token_version from admin where username = $1', [p.u]))[0];
  if (!a || p.v !== a.token_version) throw new SessionError();
  return a;
}

/** Mencabut semua token milik admin ini (semua perangkat). */
export async function adminLogout(admin) {
  await q('update admin set token_version = token_version + 1 where username = $1', [admin.username]);
  return true;
}

export async function adminChangePassword(admin, oldPass, newPass) {
  newPass = String(newPass == null ? '' : newPass);
  if (newPass.length < 8 || newPass.length > 100 || !/[A-Za-z]/.test(newPass) || !/\d/.test(newPass))
    throw new AppError('Password baru minimal 8 karakter dan mengandung huruf serta angka.');
  if (newPass === String(oldPass)) throw new AppError('Password baru harus berbeda dari password lama.');
  const a = (await q('select password_hash from admin where username = $1', [admin.username]))[0];
  if (!a || !verifyPassword(oldPass, a.password_hash).ok) throw new AppError('Password lama salah.');
  await q('update admin set password_hash = $2, token_version = token_version + 1 where username = $1', [admin.username, hashPassword(newPass)]);
  await audit(admin.username, 'ganti_password');
  return { token: makeToken(admin.username, admin.token_version + 1) };
}

/* ================= ADMIN: polling ================= */
export async function adminPoll() {
  const r = await q(`select k, v from meta where k in ('qver','dver')`);
  const m = Object.fromEntries(r.map(x => [x.k, String(x.v)]));
  return { ver: m.dver || '0', qver: m.qver || '0' };
}

/* ================= ADMIN: Pertanyaan ================= */
export async function adminGetQuestions(admin, kat) {
  const k = await requireKat(admin, kat);
  return (await q('select * from pertanyaan where kategori = $1 order by urutan, id', [k.id])).map(qOut);
}

export async function adminSaveQuestion(admin, d = {}) {
  const k = await requireKat(admin, d.kategori);
  const teks = str(d.teks, 500);
  if (!teks) throw new AppError('Teks pertanyaan wajib diisi.');
  if (teks.length < 5) throw new AppError('Teks pertanyaan terlalu pendek.');
  const labels = (Array.isArray(d.labels) ? d.labels : []).map(l => str(l, 100));
  // urutan label: nilai 5,4,3,2,1. Pilihan tertinggi (nilai 5) boleh kosong = skala 4 pilihan.
  if (labels.length !== 5 || !labels[1] || !labels[2] || !labels[3] || !labels[4])
    throw new AppError('Label level 1 sampai 4 wajib diisi (level 5 boleh kosong untuk 4 pilihan).');
  if (new Set(labels.filter(Boolean).map(l => l.toLowerCase())).size !== labels.filter(Boolean).length)
    throw new AppError('Label jawaban tidak boleh sama satu dengan yang lain.');
  const aktif = d.aktif !== false;
  let urutan = parseInt(d.urutan, 10);
  if (!(urutan > 0 && urutan < 1000)) urutan = null; // otomatis: urutan terakhir + 1

  if (d.id) {
    const ex = (await q('select * from pertanyaan where id = $1', [str(d.id, 20)]))[0];
    if (!ex) throw new AppError('Pertanyaan tidak ditemukan.');
    if (admin.kat !== 'ALL' && ex.kategori !== admin.kat) throw new AppError('Tidak berhak mengubah pertanyaan ini.');
    // kategori pertanyaan tidak dapat dipindah
    await q(
      `update pertanyaan set teks = $2, labels = $3, aktif = $4,
         urutan = coalesce($5::int, urutan) where id = $1`,
      [str(d.id, 20), teks, labels, aktif, urutan]);
    const isi = x => ({ teks: x.teks, labels: x.labels, urutan: x.urutan, aktif: x.aktif });
    await audit(admin.username, 'edit_pertanyaan', str(d.id, 20),
      { sebelum: isi(ex), sesudah: isi({ teks, labels, urutan: urutan ?? ex.urutan, aktif }) });
  } else {
    const idBaru = uid();
    await q(
      `insert into pertanyaan(id, kategori, teks, labels, urutan, aktif)
       values ($1, $2, $3, $4, coalesce($5::int,
         (select coalesce(max(urutan), 0) + 1 from pertanyaan where kategori = $2)), $6)`,
      [idBaru, k.id, teks, labels, urutan, aktif]);
    await audit(admin.username, 'tambah_pertanyaan', idBaru, { kategori: k.id, teks, labels, aktif });
  }
  await bump('qver');
  return true;
}

export async function adminDeleteQuestion(admin, id) {
  const p = (await q('select kategori from pertanyaan where id = $1', [str(id, 20)]))[0];
  if (!p) return true;
  if (admin.kat !== 'ALL' && p.kategori !== admin.kat) throw new AppError('Tidak berhak menghapus pertanyaan ini.');
  const lama = (await q('select * from pertanyaan where id = $1', [str(id, 20)]))[0];
  await audit(admin.username, 'hapus_pertanyaan', str(id, 20), lama);
  await q('delete from pertanyaan where id = $1', [str(id, 20)]);
  await bump('qver');
  return true;
}

/* ================= ADMIN: Dashboard & Responden ================= */
export async function adminDashboard(admin, kat) {
  const k = await requireKat(admin, kat);
  const [responden, jawaban, pertanyaan, today, ver] = await Promise.all([
    q(`select id, nama, jk, usia, pendidikan, pekerjaan, saran,
              to_char(tanggal, 'YYYY-MM-DD') as tanggal,
              to_char(waktu_isi at time zone $2::text, 'YYYY-MM-DD') as tgl
       from responden where kategori = $1 and dihapus_pada is null order by waktu_isi desc`, [k.id, TZ]),
    q(`select resp_id, pertanyaan_id, pertanyaan, nilai, maks from jawaban where kategori = $1
         and resp_id in (select id from responden where dihapus_pada is null)`, [k.id]),
    q('select id, teks, urutan from pertanyaan where kategori = $1', [k.id]),
    q(`select to_char(now() at time zone $1::text, 'YYYY-MM-DD') as d`, [TZ]),
    getMeta('dver')
  ]);
  return buildDashboard({ kat: k, responden, jawaban, pertanyaan, today: today[0].d, ver });
}

export async function adminGetResponses(admin, kat) {
  const id = scopeKat(admin, kat);
  const rows = await q(
    `select r.id, to_char(r.waktu_isi at time zone $2::text, 'YYYY-MM-DD HH24:MI:SS') as waktu,
            to_char(r.tanggal, 'YYYY-MM-DD') as tanggal,
            r.nama, r.jk, r.telp, r.usia::text as usia, r.pendidikan, r.pekerjaan,
            k.nama as kategori, r.saran,
            (select round(avg(j.nilai)::numeric, 2)::float8 from jawaban j where j.resp_id = r.id) as skor
     from responden r join kategori k on k.id = r.kategori
     where r.dihapus_pada is null and ($1::text = '' or r.kategori = $1::text)
     order by r.waktu_isi desc`, [id, TZ]);
  return rows;
}

export async function adminDeleteResponse(admin, id) {
  const r = (await q('select kategori from responden where id = $1', [str(id, 20)]))[0];
  if (!r) return true;
  if (admin.kat !== 'ALL' && r.kategori !== admin.kat) throw new AppError('Tidak berhak menghapus data ini.');
  await q('update responden set dihapus_pada = now() where id = $1', [str(id, 20)]); // soft delete
  await audit(admin.username, 'hapus_responden', str(id, 20));
  await bump('dver');
  return true;
}

export async function adminLogExport(admin, jumlah) {
  await audit(admin.username, 'unduh_csv', '', { jumlah: Number(jumlah) || 0 });
  return true;
}

export async function adminGetAudit(admin) {
  if (!isSuper(admin)) throw new AppError('Hanya superadmin yang dapat melihat audit log.');
  return q(`select to_char(waktu at time zone $1::text, 'YYYY-MM-DD HH24:MI:SS') as waktu,
              username, aksi, target, detail::text as detail
            from audit_log order by id desc limit 200`, [TZ]);
}

/* ================= Peta fungsi untuk dispatcher ================= */
export const PUBLIC_FNS = { getInit, getPublicVersion, getQuestions, submitSurvey, adminLogin };
export const ADMIN_FNS = {
  adminPoll, adminChangePassword, adminGetQuestions, adminSaveQuestion,
  adminDeleteQuestion, adminDashboard, adminGetResponses, adminDeleteResponse, adminLogout, adminLogExport, adminGetAudit
};
export { ensureSchema };
