import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';
import { KATEGORI, UNSUR, LABEL_DEFAULT, SKTR } from './config.js';

let _sql;
export async function q(text, params = []) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL belum diatur.');
  _sql ??= neon(process.env.DATABASE_URL);
  return _sql.query(text, params);
}

export const uid = () => crypto.randomUUID().slice(0, 8).toUpperCase();

const DDL = [
  `create table if not exists kategori (
     id text primary key,
     nama text not null)`,
  `create table if not exists pertanyaan (
     id text primary key,
     kategori text not null references kategori(id),
     teks text not null,
     labels text[] not null,          -- urutan: nilai 5,4,3,2,1 (label ke-5 boleh kosong = 4 pilihan)
     urutan int not null default 0,
     aktif boolean not null default true)`,
  `create table if not exists responden (
     id text primary key,
     waktu_isi timestamptz not null default now(),
     tanggal date not null,           -- tanggal menerima layanan
     nama text not null,
     jk text not null,
     telp text not null default '',
     usia int not null,
     pendidikan text not null,
     pekerjaan text not null,
     kategori text not null references kategori(id),
     saran text not null default '')`,
  `create table if not exists jawaban (
     id bigserial primary key,
     resp_id text not null references responden(id) on delete cascade,
     kategori text not null,
     pertanyaan_id text not null,     -- tanpa FK: jawaban lama tetap ada walau pertanyaan dihapus
     pertanyaan text not null,
     nilai int not null,
     maks int not null,
     label text not null default '')`,
  `create table if not exists admin (
     username text primary key,       -- disimpan huruf kecil
     password_hash text not null,
     nama text not null default '',
     kat text not null default 'ALL')`, // 'ALL' = semua bidang, atau ID kategori (mis. K1)
  `create table if not exists meta (
     k text primary key,
     v text not null)`,
  `create table if not exists login_fail (
     k text primary key,
     n int not null,
     first_at timestamptz not null default now())`,
  `create index if not exists responden_kat_idx on responden(kategori, waktu_isi desc)`,
  `create index if not exists jawaban_resp_idx on jawaban(resp_id)`,
  `create index if not exists jawaban_kat_idx on jawaban(kategori)`
];

let ready;
/** Menyiapkan tabel dan data awal saat database masih kosong. */
function initSchema() {
  ready ??= (async () => {
    let done = [];
    try {
      done = await q(`select v from meta where k = 'ready'`);
    } catch {
      /* tabel belum ada */
    }
    if (done.length) return;

    for (const s of DDL) await q(s);

    const ks = await q('select 1 from kategori limit 1');
    if (!ks.length) {
      await q('insert into kategori(id, nama) select * from unnest($1::text[], $2::text[])', [
        KATEGORI.map((k) => k[0]),
        KATEGORI.map((k) => k[1])
      ]);
    }

    const ps = await q('select 1 from pertanyaan limit 1');
    if (!ps.length) {
      const rows = [];
      for (const [kid] of KATEGORI) {
        if (kid === 'K1') SKTR.forEach(([t, labs], i) => rows.push([uid(), kid, t, labs, i + 1]));
        else UNSUR.forEach((t, i) => rows.push([uid(), kid, t, LABEL_DEFAULT, i + 1]));
      }
      for (const r of rows) {
        await q('insert into pertanyaan(id, kategori, teks, labels, urutan) values ($1,$2,$3,$4,$5)', r);
      }
    }

    await q(
      `insert into meta(k, v) values ('qver','1'), ('dver','1'), ('ready','1') on conflict (k) do nothing`
    );
  })().catch((e) => {
    ready = undefined;
    throw e;
  });
  return ready;
}

/** Menandai ada data baru agar halaman admin memuat ulang. */
export const bump = (key) =>
  q(
    `insert into meta(k, v) values ($1, '1')
     on conflict (k) do update set v = (meta.v::bigint + 1)::text`,
    [key]
  );

export const getMeta = async (key) => {
  const r = await q('select v from meta where k = $1', [key]);
  return r.length ? String(r[0].v) : '0';
};

const MIGRASI = [
  `update kategori set nama = 'LAYANAN SURAT KETERANGAN TATA RUANG (SKTR)' where id = 'K1' and nama = 'LAYANAN REKOMENDASI SURAT KETERANGAN TATA RUANG (SKTR)'`,
  `alter table responden add column if not exists tl_status text not null default 'baru'`,
  `alter table responden add column if not exists tl_pj text not null default ''`,
  `alter table responden add column if not exists tl_catatan text not null default ''`,
  `create table if not exists target(kategori text not null, tahun int not null, nilai float8 not null, primary key(kategori, tahun))`,
  `alter table admin add column if not exists aktif boolean not null default true`,
  `alter table admin add column if not exists token_version int not null default 0`,
  `alter table responden add column if not exists dihapus_pada timestamptz`,
  `create table if not exists rate_limit(k text primary key, n int not null, first_at timestamptz not null default now())`,
  `create table if not exists audit_log(id bigserial primary key, waktu timestamptz not null default now(),
     username text not null, aksi text not null, target text not null default '', detail jsonb)`
];
let migrated;
export function ensureSchema() {
  migrated ??= (async () => {
    await initSchema();
    for (const s of MIGRASI) await q(s);
  })().catch((e) => {
    migrated = undefined;
    throw e;
  });
  return migrated;
}

/** Menambah hitungan percobaan dalam satu query, aman untuk permintaan serentak. */
export async function hit(k, menit) {
  const lama = `rate_limit.first_at <= now() - make_interval(mins => $2::int)`;
  const r = await q(
    `insert into rate_limit(k, n) values ($1, 1) on conflict (k) do update set
       n = case when ${lama} then 1 else rate_limit.n + 1 end,
       first_at = case when ${lama} then now() else rate_limit.first_at end
     returning n`,
    [k, menit]
  );
  return r[0].n;
}
export const audit = (username, aksi, target = '', detail = null) =>
  q('insert into audit_log(username, aksi, target, detail) values ($1,$2,$3,$4::jsonb)', [
    username,
    aksi,
    target,
    JSON.stringify(detail)
  ]);
