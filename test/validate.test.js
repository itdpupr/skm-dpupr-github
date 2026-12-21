import assert from 'node:assert/strict';
import { validateResponden, validateJawaban } from '../lib/validate.js';
import { AppError } from '../lib/auth.js';

const TODAY = '2026-12-11';
const ok = () => ({
  setuju: true,
  tanggal: '2026-12-10',
  nama: "Siti Nur'aini, S.T.",
  jk: 'Perempuan',
  usia: '34',
  pendidikan: 'S1',
  pekerjaan: 'Pegawai Swasta',
  telp: '+62 812-3456-7890',
  saran: 'Cepat dan ramah'
});
const bad = (patch, re) =>
  assert.throws(
    () => validateResponden({ ...ok(), ...patch }, TODAY),
    (e) => e instanceof AppError && re.test(e.message)
  );

const r = validateResponden(ok(), TODAY);
assert.equal(r.usia, 34);
assert.equal(r.nama, "Siti Nur'aini, S.T.");

bad({ setuju: false }, /persetujuan/);
bad({ setuju: 'true' }, /persetujuan/);
bad({ tanggal: '2026-12-12' }, /melebihi hari ini/);
bad({ tanggal: '2026-02-30' }, /tidak valid/);
bad({ tanggal: '2025-12-10' }, /terlalu lama/);
bad({ tanggal: '' }, /tidak valid/);
bad({ nama: '' }, /Nama lengkap/);
bad({ nama: 'A' }, /Nama lengkap/);
bad({ nama: '12345' }, /hanya boleh/);
bad({ nama: '<script>' }, /hanya boleh/);
bad({ jk: 'Lainnya' }, /Jenis kelamin/);
for (const u of ['12abc', '9', '121', '3.5', '-4', '', '1e2']) bad({ usia: u }, /Usia/);
bad({ pendidikan: 'Profesor' }, /Pendidikan/);
bad({ pekerjaan: 'Hacker' }, /Pekerjaan/);
for (const t of ['------', 'abc12345', '12345', '08 12 34 56 78 90 12 345 6']) bad({ telp: t }, /telepon/);
assert.equal(validateResponden({ ...ok(), telp: '' }, TODAY).telp, '');
assert.equal(validateResponden({ ...ok(), saran: 'x'.repeat(2000) }, TODAY).saran.length, 1000);
assert.equal(validateResponden({ ...ok(), tanggal: TODAY, usia: 10 }, TODAY).usia, 10);

// jawaban
const qs = [
  { id: 'A', teks: 't1', max: 5, labels: ['5', '4', '3', '2', '1'] },
  { id: 'B', teks: 't2', max: 4, labels: ['', 'a', 'b', 'c', 'd'] }
];
assert.deepEqual(
  validateJawaban({ A: 5, B: '4' }, qs).map((x) => [x.v, x.label]),
  [
    [5, '5'],
    [4, 'a']
  ]
);
for (const a of [
  {},
  { A: 5 },
  { A: 6, B: 1 },
  { A: 5, B: 5 },
  { A: 0, B: 1 },
  { A: 'x', B: 1 },
  { A: 2.5, B: 1 },
  null,
  []
])
  assert.throws(() => validateJawaban(a, qs), AppError);
console.log('validate.test.js: semua tes lulus');
