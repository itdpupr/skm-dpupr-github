import { PENDIDIKAN } from './config.js';

export const mutuIdx = (v) => (v >= 80 ? 0 : v >= 60 ? 1 : v >= 40 ? 2 : v >= 20 ? 3 : 4);
export const MUTU = ['Sangat Baik', 'Baik', 'Cukup', 'Kurang', 'Buruk'];
export const mutuOf = (v) => MUTU[mutuIdx(v)];

// "YYYY-MM-DD" + n hari (aritmetika tanggal murni, tanpa zona waktu)
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

const GRUP_USIA = [
  ['< 20', 0, 19],
  ['20–29', 20, 29],
  ['30–39', 30, 39],
  ['40–49', 40, 49],
  ['50–59', 50, 59],
  ['≥ 60', 60, 200]
];

/**
 * responden : [{ id, nama, jk, usia, pendidikan, pekerjaan, saran, tanggal, tgl }]  (urut terbaru -> lama)
 *             tgl = tanggal pengisian (YYYY-MM-DD, zona waktu WITA)
 * jawaban   : [{ resp_id, pertanyaan_id, pertanyaan, nilai, maks }]
 * pertanyaan: [{ id, teks, urutan }]   (pertanyaan yang masih ada)
 */
export function buildDashboard({ kat, responden, jawaban, pertanyaan, today, ver }) {
  const qInfo = new Map(pertanyaan.map((p) => [p.id, p]));

  // --- per unsur pelayanan ---
  const per = new Map();
  for (const a of jawaban) {
    let u = per.get(a.pertanyaan_id);
    if (!u) {
      u = { id: a.pertanyaan_id, teks: a.pertanyaan, sum: 0, n: 0, max: 0, dist: [0, 0, 0, 0, 0] };
      per.set(a.pertanyaan_id, u);
    }
    u.sum += a.nilai;
    u.n++;
    u.max = Math.max(u.max, a.maks);
    if (a.nilai >= 1 && a.nilai <= 5) u.dist[a.nilai - 1]++;
  }
  const unsur = [...per.values()]
    .sort((a, b) => (qInfo.get(a.id)?.urutan ?? 9999) - (qInfo.get(b.id)?.urutan ?? 9999))
    .map((u, i) => {
      const avg = u.sum / u.n;
      return {
        no: i + 1,
        teks: qInfo.get(u.id)?.teks ?? u.teks,
        avg,
        max: u.max,
        pct: (avg / u.max) * 100,
        n: u.n,
        dist: u.dist
      };
    });
  const ikm = unsur.length ? mean(unsur.map((u) => u.pct)) : 0;

  // --- indeks per responden (dipakai untuk sebaran mutu & tren) ---
  const byResp = new Map();
  for (const a of jawaban) {
    if (!byResp.has(a.resp_id)) byResp.set(a.resp_id, []);
    byResp.get(a.resp_id).push(a.nilai / a.maks);
  }
  const idx = new Map([...byResp].map(([id, v]) => [id, mean(v) * 100]));

  const mutuDist = [0, 0, 0, 0, 0];
  for (const v of idx.values()) mutuDist[mutuIdx(v)]++;

  // --- ringkasan waktu ---
  const awalMinggu = addDays(today, -6);
  const hariIni = responden.filter((r) => r.tgl === today).length;
  const minggu = responden.filter((r) => r.tgl >= awalMinggu && r.tgl <= today).length;

  // --- tren 30 hari ---
  const tgl = [];
  for (let i = 29; i >= 0; i--) tgl.push(addDays(today, -i));
  const tren = { tgl, n: [], ikm: [] };
  for (const t of tgl) {
    const rs = responden.filter((r) => r.tgl === t);
    tren.n.push(rs.length);
    tren.ikm.push(round(mean(rs.map((r) => idx.get(r.id)).filter((v) => v != null)), 2));
  }

  // --- demografi ---
  const count = (arr, f) => {
    const m = new Map();
    for (const x of arr) {
      const k = f(x);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  };
  const jkM = count(responden, (r) => r.jk);
  const jk = [
    ['Laki-Laki', jkM.get('Laki-Laki') || 0],
    ['Perempuan', jkM.get('Perempuan') || 0]
  ];
  const usia = GRUP_USIA.map(([l, a, b]) => [l, responden.filter((r) => r.usia >= a && r.usia <= b).length]);
  const pendM = count(responden, (r) => r.pendidikan);
  const pend = [
    ...PENDIDIKAN.map((p) => [p, pendM.get(p) || 0]),
    ...[...pendM].filter(([k]) => !PENDIDIKAN.includes(k))
  ];
  const kerja = [...count(responden, (r) => r.pekerjaan)].sort((a, b) => b[1] - a[1]).slice(0, 8);

  const saran = responden
    .filter((r) => r.saran && r.saran.trim())
    .slice(0, 8)
    .map((r) => ({ nama: r.nama, tanggal: r.tanggal, saran: r.saran }));

  return {
    ver,
    kategori: kat,
    total: responden.length,
    ikm,
    mutu: unsur.length ? mutuOf(ikm) : '-',
    hariIni,
    minggu,
    mutuDist,
    unsur,
    tren,
    jk,
    usia,
    pend,
    kerja,
    saran
  };
}
