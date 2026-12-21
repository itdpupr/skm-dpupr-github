import { q, uid, bump, getMeta, ensureSchema, hit, audit } from './db.js';
import { AppError, SessionError, hashPassword, verifyPassword, makeToken, readToken } from './auth.js';
import { buildDashboard } from './dashboard.js';
import { JUDUL, TZ, MAX_FAIL, FAIL_WINDOW_MIN } from './config.js';
import { validateResponden, validateJawaban } from './validate.js';

const str = (v, max = 500) =>
  String(v == null ? '' : v)
    .trim()
    .slice(0, max);

/* ---------- Util ---------- */
const qOut = (p) => ({
  id: p.id,
  kategori: p.kategori,
  teks: p.teks,
  labels: p.labels,
  max: p.labels[0] ? 5 : 4,
  urutan: p.urutan,
  aktif: p.aktif
});

const getKategori = async (id) => (await q('select id, nama from kategori where id = $1', [id]))[0];

/** Admin bidang hanya boleh mengakses kategorinya sendiri; admin 'ALL' bebas memilih. */
const scopeKat = (admin, kat) => (admin.kat !== 'ALL' ? admin.kat : kat || '');

async function requireKat(admin, kat) {
  let id = scopeKat(admin, kat);
  if (!id) id = (await q('select id from kategori order by id limit 1'))[0]?.id;
  const k = id && (await getKategori(id));
  if (!k) throw new AppError('Layanan tidak ditemukan.');
  return k;
}

/* ================= PUBLIK (Responden) ================= */
export async function getInit() {
  const kategori = await q('select id, nama from kategori order by id');
  return {
    judul: JUDUL,
    kategori,
    qver: await getMeta('qver'),
    captchaKey: process.env.TURNSTILE_SECRET ? process.env.TURNSTILE_SITE_KEY || '' : ''
  };
}

export const getPublicVersion = () => getMeta('qver');

export async function getQuestions(kat) {
  const rows = await q('select * from pertanyaan where kategori = $1 and aktif order by urutan, id', [
    str(kat, 20)
  ]);
  return rows.map(qOut);
}

async function cekCaptcha(token, ip) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret || !process.env.TURNSTILE_SITE_KEY) return; // CAPTCHA belum diaktifkan
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: str(token, 2048), remoteip: ip })
  }).then((x) => x.json());
  if (!r.success) throw new AppError('Verifikasi CAPTCHA gagal. Silakan ulangi.');
}

export async function submitSurvey(ip, d = {}) {
  const maks = Number(process.env.SURVEY_MAX_PER_JAM) || 20;
  if ((await hit('survey:' + ip, 60)) > maks)
    throw new AppError('Terlalu banyak kiriman dari jaringan ini. Coba lagi nanti.');
  await cekCaptcha(d.captcha, ip);
  const kat = await getKategori(str(d.kategori, 20));
  if (!kat) throw new AppError('Layanan tidak ditemukan.');

  const today = (await q(`select to_char(now() at time zone $1::text, 'YYYY-MM-DD') as d`, [TZ]))[0].d;
  const { tanggal, nama, jk, usia, pendidikan, pekerjaan, telp, saran } = validateResponden(d, today);

  const qs = await getQuestions(kat.id);
  if (!qs.length) throw new AppError('Belum ada pertanyaan untuk layanan ini.');
  const rows = validateJawaban(d.jawaban, qs);

  // Cegah kiriman ganda (klik dua kali / refresh): orang & layanan yang sama dalam 10 menit terakhir.
  const dup = await q(
    `select 1 from responden where kategori = $1 and lower(nama) = lower($2) and tanggal = $3::date and dihapus_pada is null
       and waktu_isi > now() - interval '10 minutes' limit 1`,
    [kat.id, nama, tanggal]
  );
  if (dup.length) throw new AppError('Survei Anda sudah terkirim. Terima kasih.');

  const id = uid();
  // Disimpan sekaligus supaya tidak ada responden tanpa jawaban.
  await q(
    `with r as (
       insert into responden(id, tanggal, nama, jk, telp, usia, pendidikan, pekerjaan, kategori, saran)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id)
     insert into jawaban(resp_id, kategori, pertanyaan_id, pertanyaan, nilai, maks, label)
     select $1, $9, * from unnest($11::text[], $12::text[], $13::int[], $14::int[], $15::text[])`,
    [
      id,
      tanggal,
      nama,
      jk,
      telp,
      usia,
      pendidikan,
      pekerjaan,
      kat.id,
      saran,
      rows.map((x) => x.pid),
      rows.map((x) => x.teks),
      rows.map((x) => x.v),
      rows.map((x) => x.max),
      rows.map((x) => x.label)
    ]
  );
  await bump('dver');
  return { ok: true };
}

/* ================= AUTENTIKASI ADMIN ================= */
async function seedAdminIfEmpty() {
  if ((await q('select 1 from admin limit 1')).length) return;
  const u = str(process.env.ADMIN_USERNAME, 50).toLowerCase(),
    p = process.env.ADMIN_PASSWORD;
  if (!u || !p) return;
  await q(
    `insert into admin(username, password_hash, nama, kat) values ($1,$2,'Administrator','ALL')
           on conflict do nothing`,
    [u, hashPassword(p)]
  );
}

/** Retensi data pribadi: bawaan 6 bulan (183 hari), bisa diubah lewat RETENSI_HARI. Nama & telepon lama dihapus permanen. */
async function anonimkan() {
  const hari = parseInt(process.env.RETENSI_HARI || '183', 10);
  if (!(hari > 0)) return;
  await q(
    `update responden set nama = '(dianonimkan)', telp = ''
           where nama <> '(dianonimkan)' and waktu_isi < now() - make_interval(days => $1::int)`,
    [hari]
  );
}

export async function adminLogin(ip, user, pass) {
  await seedAdminIfEmpty();
  const uname = str(user, 50).toLowerCase();
  pass = String(pass ?? '').slice(0, 100);
  const fk = `login:${ip}:${uname}`;
  // Dihitung SEBELUM verifikasi agar permintaan serentak tidak lolos.
  const perIp = await hit('login:' + ip, FAIL_WINDOW_MIN);
  if (perIp > MAX_FAIL * 6 || (await hit(fk, FAIL_WINDOW_MIN)) > MAX_FAIL)
    throw new AppError(`Terlalu banyak percobaan. Coba lagi dalam ${FAIL_WINDOW_MIN} menit.`);

  const a = (await q('select * from admin where username = $1', [uname]))[0];
  const chk = a ? verifyPassword(pass, a.password_hash) : (hashPassword(pass), { ok: false }); // tetap hitung hash agar username yang tidak ada tidak ketahuan
  if (!a || !chk.ok || !a.aktif) throw new AppError('Username atau password salah.');
  await q('delete from rate_limit where k = $1', [fk]);
  await q(`delete from rate_limit where first_at < now() - interval '1 day'`);
  await anonimkan();
  await audit(a.username, 'login', '', { ip });
  if (chk.legacy)
    await q('update admin set password_hash = $2 where username = $1', [uname, hashPassword(pass)]);

  const katNama = a.kat === 'ALL' ? 'Semua Bidang' : (await getKategori(a.kat))?.nama || a.kat;
  return {
    token: makeToken(a.username, a.token_version),
    nama: a.nama || a.username,
    kat: a.kat,
    katNama,
    superadmin: isSuper(a)
  };
}

/** Superadmin = akun utama sesuai ADMIN_USERNAME. */
const isSuper = (a) => a.username === str(process.env.ADMIN_USERNAME, 50).toLowerCase();

/** Memastikan token masih berlaku sebelum fungsi admin dijalankan. */
export async function authenticate(token) {
  const p = readToken(token);
  const a = (
    await q('select username, nama, kat, token_version, aktif from admin where username = $1', [p.u])
  )[0];
  if (!a || !a.aktif || p.v !== a.token_version) throw new SessionError();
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
  await q('update admin set password_hash = $2, token_version = token_version + 1 where username = $1', [
    admin.username,
    hashPassword(newPass)
  ]);
  await audit(admin.username, 'ganti_password');
  return { token: makeToken(admin.username, admin.token_version + 1) };
}

/* ================= ADMIN: polling ================= */
export async function adminPoll() {
  const r = await q(`select k, v from meta where k in ('qver','dver')`);
  const m = Object.fromEntries(r.map((x) => [x.k, String(x.v)]));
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
  const labels = (Array.isArray(d.labels) ? d.labels : []).map((l) => str(l, 100));
  // urutan label: nilai 5,4,3,2,1. Pilihan tertinggi (nilai 5) boleh kosong = skala 4 pilihan.
  if (labels.length !== 5 || !labels[1] || !labels[2] || !labels[3] || !labels[4])
    throw new AppError('Label level 1 sampai 4 wajib diisi (level 5 boleh kosong untuk 4 pilihan).');
  if (new Set(labels.filter(Boolean).map((l) => l.toLowerCase())).size !== labels.filter(Boolean).length)
    throw new AppError('Label jawaban tidak boleh sama satu dengan yang lain.');
  const aktif = d.aktif !== false;
  let urutan = parseInt(d.urutan, 10);
  if (!(urutan > 0 && urutan < 1000)) urutan = null; // otomatis: urutan terakhir + 1

  if (d.id) {
    const ex = (await q('select * from pertanyaan where id = $1', [str(d.id, 20)]))[0];
    if (!ex) throw new AppError('Pertanyaan tidak ditemukan.');
    if (admin.kat !== 'ALL' && ex.kategori !== admin.kat)
      throw new AppError('Anda tidak berhak mengubah pertanyaan ini.');
    // kategori pertanyaan tidak dapat dipindah
    await q(
      `update pertanyaan set teks = $2, labels = $3, aktif = $4,
         urutan = coalesce($5::int, urutan) where id = $1`,
      [str(d.id, 20), teks, labels, aktif, urutan]
    );
    const isi = (x) => ({ teks: x.teks, labels: x.labels, urutan: x.urutan, aktif: x.aktif });
    await audit(admin.username, 'edit_pertanyaan', str(d.id, 20), {
      sebelum: isi(ex),
      sesudah: isi({ teks, labels, urutan: urutan ?? ex.urutan, aktif })
    });
  } else {
    const idBaru = uid();
    await q(
      `insert into pertanyaan(id, kategori, teks, labels, urutan, aktif)
       values ($1, $2, $3, $4, coalesce($5::int,
         (select coalesce(max(urutan), 0) + 1 from pertanyaan where kategori = $2)), $6)`,
      [idBaru, k.id, teks, labels, urutan, aktif]
    );
    await audit(admin.username, 'tambah_pertanyaan', idBaru, { kategori: k.id, teks, labels, aktif });
  }
  await bump('qver');
  return true;
}

export async function adminDeleteQuestion(admin, id) {
  const p = (await q('select kategori from pertanyaan where id = $1', [str(id, 20)]))[0];
  if (!p) return true;
  if (admin.kat !== 'ALL' && p.kategori !== admin.kat)
    throw new AppError('Anda tidak berhak menghapus pertanyaan ini.');
  const lama = (await q('select * from pertanyaan where id = $1', [str(id, 20)]))[0];
  await audit(admin.username, 'hapus_pertanyaan', str(id, 20), lama);
  await q('delete from pertanyaan where id = $1', [str(id, 20)]);
  await bump('qver');
  return true;
}

/* ================= ADMIN: Dashboard & Responden ================= */
export async function adminDashboard(admin, kat, dari, sampai) {
  const k = await requireKat(admin, kat);
  const a = tglOk(dari) ? dari : '2000-01-01';
  const b = tglOk(sampai) ? sampai : '2100-12-31';
  const [responden, jawaban, pertanyaan, today, ver] = await Promise.all([
    q(
      `select id, nama, jk, usia, pendidikan, pekerjaan, saran,
              to_char(tanggal, 'YYYY-MM-DD') as tanggal,
              to_char(waktu_isi at time zone $2::text, 'YYYY-MM-DD') as tgl
       from responden where kategori = $1 and dihapus_pada is null
         and (waktu_isi at time zone $2::text)::date between $3::date and $4::date
       order by waktu_isi desc`,
      [k.id, TZ, a, b]
    ),
    q(
      `select resp_id, pertanyaan_id, pertanyaan, nilai, maks from jawaban where kategori = $1
         and resp_id in (select id from responden where dihapus_pada is null
           and (waktu_isi at time zone $2::text)::date between $3::date and $4::date)`,
      [k.id, TZ, a, b]
    ),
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
     order by r.waktu_isi desc`,
    [id, TZ]
  );
  return rows;
}

export async function adminDeleteResponse(admin, id) {
  const r = (await q('select kategori from responden where id = $1', [str(id, 20)]))[0];
  if (!r) return true;
  if (admin.kat !== 'ALL' && r.kategori !== admin.kat) throw new AppError('Anda tidak berhak menghapus data ini.');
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
  return q(
    `select to_char(waktu at time zone $1::text, 'YYYY-MM-DD HH24:MI:SS') as waktu,
              username, aksi, target, detail::text as detail
            from audit_log order by id desc limit 200`,
    [TZ]
  );
}

/* ================= SUPERADMIN: Kelola admin ================= */
const wajibSuper = (a) => {
  if (!isSuper(a)) throw new AppError('Menu ini hanya untuk superadmin.');
};

export async function adminGetAccounts(admin) {
  wajibSuper(admin);
  const rows = await q('select username, nama, kat, aktif from admin order by username');
  return rows.map((r) => ({ ...r, superadmin: isSuper(r) }));
}

export async function adminSaveAccount(admin, d = {}) {
  wajibSuper(admin);
  const username = str(d.username, 50).toLowerCase(),
    nama = str(d.nama, 100);
  const kat = str(d.kat, 20),
    aktif = d.aktif !== false,
    pass = String(d.password ?? '');
  if (!/^[a-z0-9._-]{3,50}$/.test(username))
    throw new AppError('Username 3-50 karakter: huruf kecil, angka, titik, _ atau -.');
  if (kat !== 'ALL' && !(await getKategori(kat))) throw new AppError('Bidang tidak valid.');
  if (pass && (pass.length < 8 || pass.length > 100 || !/[A-Za-z]/.test(pass) || !/\d/.test(pass)))
    throw new AppError('Password minimal 8 karakter dan mengandung huruf serta angka.');
  const lama = (await q('select nama, kat, aktif from admin where username = $1', [username]))[0];

  if (d.baru) {
    if (lama) throw new AppError('Username sudah dipakai.');
    if (!pass) throw new AppError('Password wajib diisi.');
    await q('insert into admin(username, password_hash, nama, kat, aktif) values ($1,$2,$3,$4,$5)', [
      username,
      hashPassword(pass),
      nama,
      kat,
      aktif
    ]);
    await audit(admin.username, 'tambah_admin', username, { nama, kat, aktif });
    return true;
  }
  if (!lama) throw new AppError('Admin tidak ditemukan.');
  if (isSuper({ username }) && (!aktif || kat !== 'ALL' || pass))
    throw new AppError(
      'Akun superadmin tidak bisa dinonaktifkan atau dipindah bidang; password diubah lewat tab Akun.'
    );
  // Sesi lama dicabut bila hak akses atau password berubah.
  const cabut = pass || kat !== lama.kat || aktif !== lama.aktif ? 1 : 0;
  await q(
    `update admin set nama = $2, kat = $3, aktif = $4, password_hash = coalesce($5::text, password_hash),
             token_version = token_version + $6::int where username = $1`,
    [username, nama, kat, aktif, pass ? hashPassword(pass) : null, cabut]
  );
  await audit(admin.username, 'edit_admin', username, {
    sebelum: lama,
    sesudah: { nama, kat, aktif },
    reset_password: !!pass
  });
  return true;
}

/* ================= Laporan, target, ringkasan publik ================= */
const MIN_PUBLIK = 5; // di bawah ini angka publik disembunyikan
const tglOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

/** IKM = rata-rata persentase tiap unsur. per = 'kategori' atau 'bulan'. */
function ringkas(dari, sampai, per = 'kategori') {
  const k = per === 'bulan' ? `to_char(r.waktu_isi at time zone $3::text, 'YYYY-MM')` : 'r.kategori';
  return q(
    `with d as (
      select ${k} as k, r.id, j.pertanyaan_id, j.nilai, j.maks from responden r join jawaban j on j.resp_id = r.id
      where r.dihapus_pada is null and (r.waktu_isi at time zone $3::text)::date between $1::date and $2::date),
    u as (select k, pertanyaan_id, avg(nilai)::float8 / max(maks) * 100 as p from d group by 1, 2)
    select u.k, avg(u.p)::float8 as ikm, (select count(distinct id)::int from d where d.k = u.k) as n
    from u group by u.k order by u.k`,
    [dari, sampai, TZ]
  );
}

export async function getPublicDashboard() {
  const th = new Date(Date.now() + 8 * 3600e3).getUTCFullYear(),
    a = `${th}-01-01`,
    b = `${th}-12-31`;
  const saring = (rows) => rows.map((r) => (r.n < MIN_PUBLIK ? { k: r.k, n: null, ikm: null } : r));
  return {
    tahun: th,
    kategori: await q('select id, nama from kategori order by id'),
    layanan: saring(await ringkas(a, b)),
    bulan: saring(await ringkas(a, b, 'bulan'))
  };
}

export async function adminLaporan(admin, dari, sampai) {
  if (!tglOk(dari) || !tglOk(sampai) || dari > sampai) throw new AppError('Rentang tanggal tidak valid.');
  const hari = (Date.parse(sampai) - Date.parse(dari)) / 864e5 + 1;
  const geser = (s) => new Date(Date.parse(s) - hari * 864e5).toISOString().slice(0, 10);
  const [kini, lalu, kat, tg] = await Promise.all([
    ringkas(dari, sampai),
    ringkas(geser(dari), geser(sampai)),
    q('select id, nama from kategori order by id'),
    q('select kategori, nilai from target where tahun = $1', [Number(sampai.slice(0, 4))])
  ]);
  return kat
    .filter((k) => admin.kat === 'ALL' || k.id === admin.kat)
    .map((k) => {
      const x = kini.find((r) => r.k === k.id);
      return {
        id: k.id,
        nama: k.nama,
        n: x?.n || 0,
        ikm: x?.ikm ?? null,
        lalu: lalu.find((r) => r.k === k.id)?.ikm ?? null,
        target: tg.find((t) => t.kategori === k.id)?.nilai ?? null
      };
    });
}

export async function adminSaveTarget(admin, kat, tahun, nilai) {
  const k = await requireKat(admin, str(kat, 20));
  const t = Number(tahun),
    v = Number(nilai);
  if (!Number.isInteger(t) || t < 2000 || t > 2100 || !(v > 0 && v <= 100))
    throw new AppError('Target harus 1-100.');
  await q(`insert into target values ($1,$2,$3) on conflict (kategori, tahun) do update set nilai = $3`, [
    k.id,
    t,
    v
  ]);
  await audit(admin.username, 'ubah_target', k.id, { tahun: t, nilai: v });
  return true;
}

/* ================= Tindak lanjut saran ================= */
export const adminGetTiket = (admin) =>
  q(
    `select id, kategori, to_char(tanggal, 'YYYY-MM-DD') as tanggal, saran, tl_status, tl_pj, tl_catatan
   from responden where dihapus_pada is null and saran <> '' and ($1::text = 'ALL' or kategori = $1::text)
   order by (tl_status = 'selesai'), waktu_isi desc limit 200`,
    [admin.kat]
  );

export async function adminSaveTiket(admin, d = {}) {
  if (!['baru', 'ditindaklanjuti', 'selesai'].includes(d.status)) throw new AppError('Status tidak valid.');
  const id = str(d.id, 20),
    pj = str(d.pj, 100),
    cat = str(d.catatan, 1000);
  const r = await q(
    `update responden set tl_status = $2, tl_pj = $3, tl_catatan = $4
      where id = $1 and dihapus_pada is null and ($5::text = 'ALL' or kategori = $5::text) returning id`,
    [id, d.status, pj, cat, admin.kat]
  );
  if (!r.length) throw new AppError('Data tidak ditemukan atau bukan bidang Anda.');
  await audit(admin.username, 'tindak_lanjut', id, { status: d.status, pj, catatan: cat });
  return true;
}

/* ================= Daftar fungsi yang boleh dipanggil lewat API ================= */
export const PUBLIC_FNS = {
  getInit,
  getPublicVersion,
  getQuestions,
  submitSurvey,
  adminLogin,
  getPublicDashboard
};
export const ADMIN_FNS = {
  adminPoll,
  adminChangePassword,
  adminGetQuestions,
  adminSaveQuestion,
  adminDeleteQuestion,
  adminDashboard,
  adminGetResponses,
  adminDeleteResponse,
  adminLogout,
  adminLogExport,
  adminGetAudit,
  adminGetAccounts,
  adminSaveAccount,
  adminLaporan,
  adminSaveTarget,
  adminGetTiket,
  adminSaveTiket
};
export { ensureSchema };
