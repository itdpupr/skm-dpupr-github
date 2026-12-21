import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildDashboard, addDays, mutuOf } from '../lib/dashboard.js';
import { hashPassword, verifyPassword, makeToken, readToken, SessionError } from '../lib/auth.js';

process.env.SESSION_SECRET = 'rahasia-untuk-pengujian-saja-123';

test('addDays melewati pergantian bulan & tahun', () => {
  assert.equal(addDays('2026-12-11', -29), '2026-11-12');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('batas mutu sama dengan Code.js (80/60/40/20)', () => {
  assert.deepEqual([100, 80, 79.99, 60, 59.99, 40, 39.99, 20, 19.99, 0].map(mutuOf), [
    'Sangat Baik',
    'Sangat Baik',
    'Baik',
    'Baik',
    'Cukup',
    'Cukup',
    'Kurang',
    'Kurang',
    'Buruk',
    'Buruk'
  ]);
});

test('buildDashboard menghitung indeks, sebaran, dan tren', () => {
  const resp = (id, tgl, extra = {}) => ({
    id,
    nama: 'N' + id,
    jk: 'Laki-Laki',
    usia: 30,
    pendidikan: 'S1',
    pekerjaan: 'Wiraswasta/Pengusaha',
    saran: '',
    tanggal: tgl,
    tgl,
    ...extra
  });
  const jw = (r, p, nilai, maks, teks) => ({ resp_id: r, pertanyaan_id: p, pertanyaan: teks, nilai, maks });
  const d = buildDashboard({
    kat: { id: 'K1', nama: 'Layanan A' },
    today: '2026-12-11',
    ver: '7',
    responden: [
      resp('R1', '2026-12-11', { saran: 'Mantap' }),
      resp('R2', '2026-12-08', { jk: 'Perempuan', usia: 45 }),
      resp('R3', '2026-11-01', { usia: 19, pendidikan: 'SMA/SMK/Sederajat' })
    ],
    jawaban: [
      jw('R1', 'Q1', 5, 5, 'Satu'),
      jw('R1', 'Q2', 4, 4, 'Dua'),
      jw('R2', 'Q1', 3, 5, 'Satu'),
      jw('R2', 'Q2', 2, 4, 'Dua'),
      jw('R3', 'Q1', 1, 5, 'Satu'),
      jw('R3', 'Q2', 1, 4, 'Dua')
    ],
    pertanyaan: [
      { id: 'Q2', teks: 'Dua', urutan: 2 },
      { id: 'Q1', teks: 'Satu', urutan: 1 }
    ]
  });

  assert.equal(d.ver, '7');
  assert.equal(d.total, 3);
  assert.equal(d.hariIni, 1);
  assert.equal(d.minggu, 2); // R1 + R2 (R3 di luar 7 hari)
  assert.deepEqual(
    d.unsur.map((u) => u.teks),
    ['Satu', 'Dua']
  ); // urut sesuai kolom urutan
  assert.deepEqual(
    d.unsur.map((u) => u.no),
    [1, 2]
  );
  assert.equal(d.unsur[0].pct, 60);
  assert.ok(Math.abs(d.unsur[1].pct - 58.3333) < 0.001);
  assert.deepEqual(d.unsur[0].dist, [1, 0, 1, 0, 1]);
  assert.ok(Math.abs(d.ikm - 59.1667) < 0.001);
  assert.equal(d.mutu, 'Cukup');
  assert.deepEqual(d.mutuDist, [1, 0, 1, 1, 0]); // R1=100, R2=55, R3=22.5
  assert.equal(d.tren.tgl.length, 30);
  assert.equal(d.tren.tgl.at(-1), '2026-12-11');
  assert.equal(d.tren.n.at(-1), 1);
  assert.equal(d.tren.n[d.tren.tgl.indexOf('2026-12-08')], 1);
  assert.equal(d.tren.ikm.at(-1), 100);
  assert.equal(d.tren.ikm.at(-2), null); // hari tanpa data -> null (garis putus)
  assert.deepEqual(d.jk, [
    ['Laki-Laki', 2],
    ['Perempuan', 1]
  ]);
  assert.equal(d.usia.find((x) => x[0] === '< 20')[1], 1);
  assert.equal(d.pend.find((x) => x[0] === 'S1')[1], 2);
  assert.deepEqual(d.saran, [{ nama: 'NR1', tanggal: '2026-12-11', saran: 'Mantap' }]);
});

test('buildDashboard tanpa data tidak error', () => {
  const d = buildDashboard({
    kat: { id: 'K1', nama: 'X' },
    today: '2026-12-11',
    ver: '1',
    responden: [],
    jawaban: [],
    pertanyaan: []
  });
  assert.equal(d.total, 0);
  assert.equal(d.mutu, '-');
  assert.equal(d.ikm, 0);
  assert.deepEqual(d.mutuDist, [0, 0, 0, 0, 0]);
  assert.equal(d.tren.n.length, 30);
});

test('password: scrypt, hash lama Apps Script tetap diterima', () => {
  const h = hashPassword('rahasia123');
  assert.match(h, /^scrypt\$/);
  assert.deepEqual(verifyPassword('rahasia123', h), { ok: true, legacy: false });
  assert.equal(verifyPassword('salah', h).ok, false);
  const lama = crypto.createHash('sha256').update('skm-pupr-batola:admin123').digest('hex');
  assert.deepEqual(verifyPassword('admin123', lama), { ok: true, legacy: true });
  assert.equal(verifyPassword('x', lama).ok, false);
});

test('token sesi: valid, dirusak, kedaluwarsa', () => {
  const t = makeToken('admin');
  assert.equal(readToken(t).u, 'admin');
  const [b, s] = t.split('.');
  const palsu = Buffer.from(JSON.stringify({ u: 'admin', exp: 9999999999 })).toString('base64url');
  assert.throws(() => readToken(palsu + '.' + s), SessionError);
  assert.throws(() => readToken(b + '.xxxx'), SessionError);
  assert.throws(() => readToken(undefined), SessionError);
  assert.throws(() => readToken('abc'), SessionError);
  // kedaluwarsa
  const exp = Buffer.from(JSON.stringify({ u: 'admin', exp: 1 })).toString('base64url');
  const sig = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(exp).digest('base64url');
  assert.throws(() => readToken(exp + '.' + sig), SessionError);
});
