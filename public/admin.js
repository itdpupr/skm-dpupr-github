// Menu admin: periode & target di Dashboard, Tindak Lanjut, dan Pengaturan.
const menu = (t) => document.querySelector(`#tabs [data-t="${t}"]`);
for (const [t, n] of [
  ['tiket', 'Tindak Lanjut'],
  ['qr', 'QR Code'],
  ['set', 'Pengaturan']
])
  $('tabs').insertAdjacentHTML('beforeend', `<button data-t="${t}">${n}</button>`);
for (const t of ['tiket', 'qr'])
  $('t-acc').insertAdjacentHTML('afterend', `<div id="t-${t}" class="pane hidden"></div>`);
$('tabs').append(menu('tiket'), menu('resp'), menu('set'));
$('tabs').insertAdjacentHTML('beforeend', '<div id="subnav" class="hidden"></div>');
$('subnav').append(...['quest', 'users', 'acc', 'qr', 'audit'].map(menu));
$('t-dash').insertAdjacentHTML('beforebegin', '<div id="periode"></div>');
const gagal = (e) => {
  if (/SESSION/.test(e.message || '')) logout(true);
  else toast(e.message);
};
const tabAsli = tab;
tab = (t) => {
  if (t === 'set') t = 'quest';
  tabAsli(t);
  const diSetelan = ['quest', 'users', 'acc', 'qr', 'audit'].includes(t);
  $('subnav').classList.toggle('hidden', !diSetelan);
  menu('set').classList.toggle('on', diSetelan);
  for (const x of ['tiket', 'qr']) $('t-' + x).classList.toggle('hidden', x !== t);
  $('periode').classList.toggle('hidden', t !== 'dash');
  if (t === 'dash') bukaLap();
  if (t === 'tiket') bukaTiket();
  else hitungBaru();
  if (t === 'qr') bukaQr();
};
const nama = (id) => KAT.find((k) => k.id === id)?.nama || id;
async function hitungBaru() {
  try {
    const n = (await api('adminGetTiket', token)).filter((x) => x.tl_status === 'baru').length;
    menu('tiket').textContent = 'Tindak Lanjut' + (n ? ` (${n})` : '');
  } catch {}
}
const wita = () => new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
const angka = (v) => (v == null ? '-' : v.toFixed(2));

function bukaLap() {
  const h = wita();
  const mulai = PERIODE.dari || h.slice(0, 4) + '-01-01',
    akhir = PERIODE.sampai || h;
  $('periode').innerHTML = `<div class="card"><h3>Periode</h3>
    <div class="row"><button class="s sm" data-d="${h}">Hari ini</button><button class="s sm" data-d="${h.slice(0, 8)}01">Bulan ini</button><button class="s sm" data-d="${h.slice(0, 4)}-01-01">Tahun ini</button></div>
    <label class="f">Dari</label><input type="date" id="lDari" value="${mulai}"><label class="f">Sampai</label><input type="date" id="lSampai" value="${akhir}">
    <div class="row"><button id="lGo">Terapkan</button></div><div id="lHasil" style="overflow:auto"></div></div>`;
  const terapkan = () => {
    PERIODE.dari = $('lDari').value;
    PERIODE.sampai = $('lSampai').value;
    muat();
    loadDash();
  };
  $('periode')
    .querySelectorAll('[data-d]')
    .forEach(
      (b) =>
        (b.onclick = () => {
          $('lDari').value = b.dataset.d;
          $('lSampai').value = h;
          terapkan();
        })
    );
  $('lGo').onclick = terapkan;
  muat();
}
function bukaQr() {
  $('t-qr').innerHTML =
    '<div class="card"><h3>QR Code Layanan</h3><div id="lQr" style="display:flex;flex-wrap:wrap;gap:16px"></div><p><a href="/ringkasan.html" target="_blank">Buka dashboard publik</a></p></div>';
  $('lQr').innerHTML = KAT.filter((k) => ADM.kat === 'ALL' || k.id === ADM.kat)
    .map((k) => {
      const url = location.origin + '/?kat=' + encodeURIComponent(k.id);
      let img = '';
      if (window.qrcode) {
        const c = qrcode(0, 'M');
        c.addData(url);
        c.make();
        img = `<img src="${c.createDataURL(6, 12)}" alt="QR">`;
      }
      return `<div style="max-width:220px">${img}<div>${esc(k.nama)}</div><small style="overflow-wrap:anywhere">${esc(url)}</small></div>`;
    })
    .join('');
}
async function muat() {
  try {
    const th = $('lSampai').value.slice(0, 4),
      r = await api('adminLaporan', token, $('lDari').value, $('lSampai').value);
    $('lHasil').innerHTML =
      '<table><tr><th>Layanan</th><th>Responden</th><th>IKM</th><th>Periode lalu</th><th>Perubahan</th><th>Target ' +
      esc(th) +
      '</th></tr>' +
      r
        .map((x, i) => {
          const d = x.ikm != null && x.lalu != null ? x.ikm - x.lalu : null;
          return `<tr><td>${esc(x.nama)}</td><td>${x.n}</td><td>${angka(x.ikm)}</td><td>${angka(x.lalu)}</td><td>${d == null ? '-' : (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '') + angka(Math.abs(d))}</td>
        <td><input type="number" min="1" max="100" id="tg${i}" value="${x.target ?? ''}" style="width:80px"><button class="s sm" data-i="${i}">Simpan</button>
        <div>${x.target == null || x.ikm == null ? '' : x.ikm >= x.target ? 'Tercapai' : 'Belum tercapai'}</div></td></tr>`;
        })
        .join('') +
      '</table>';
    $('lHasil')
      .querySelectorAll('[data-i]')
      .forEach(
        (b) =>
          (b.onclick = async () => {
            const i = b.dataset.i;
            try {
              await api('adminSaveTarget', token, r[i].id, th, $('tg' + i).value);
              muat();
            } catch (e) {
              gagal(e);
            }
          })
      );
  } catch (e) {
    gagal(e);
  }
}
async function bukaTiket() {
  const el = $('t-tiket');
  el.textContent = 'Memuat…';
  hitungBaru();
  try {
    const r = await api('adminGetTiket', token);
    el.innerHTML = r.length
      ? r
          .map(
            (
              x
            ) => `<div class="card" data-id="${esc(x.id)}" style="margin-bottom:12px"><small>${esc(x.tanggal)} · ${esc(nama(x.kategori))}</small><p>${esc(x.saran)}</p>
      <select>${['baru', 'ditindaklanjuti', 'selesai'].map((s) => `<option${s === x.tl_status ? ' selected' : ''}>${s}</option>`).join('')}</select>
      <input placeholder="Penanggung jawab" maxlength="100" value="${esc(x.tl_pj)}"><input placeholder="Catatan tindakan" maxlength="1000" value="${esc(x.tl_catatan)}">
      <button class="sm">Simpan</button></div>`
          )
          .join('')
      : 'Belum ada saran.';
    if (r.length) {
      el.insertAdjacentHTML(
        'afterbegin',
        '<select id="fStatus"><option value="">Semua status</option><option>baru</option><option>ditindaklanjuti</option><option>selesai</option></select>'
      );
      $('fStatus').onchange = (e) =>
        el
          .querySelectorAll('[data-id]')
          .forEach((c, i) =>
            c.classList.toggle('hidden', !!e.target.value && r[i].tl_status !== e.target.value)
          );
    }
    el.querySelectorAll('[data-id] button').forEach(
      (b) =>
        (b.onclick = async () => {
          const c = b.parentElement,
            [pj, cat] = c.querySelectorAll('input');
          try {
            await api('adminSaveTiket', token, {
              id: c.dataset.id,
              status: c.querySelector('select').value,
              pj: pj.value,
              catatan: cat.value
            });
            toast('Tindak lanjut tersimpan.');
          } catch (e) {
            gagal(e);
          }
        })
    );
  } catch (e) {
    gagal(e);
  }
}
// Tautan QR: /?kat=K1 langsung memilih layanan.
const kq = new URLSearchParams(location.search).get('kat');
if (/^K\d+$/.test(kq || '')) {
  let n = 0;
  const iv = setInterval(() => {
    const b = document.querySelector(`.kc[data-id="${kq}"]`);
    if (b) b.click();
    if (b || ++n > 60) clearInterval(iv);
  }, 250);
}
