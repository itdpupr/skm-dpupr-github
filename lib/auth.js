import crypto from 'node:crypto';
import { SESSION_TTL } from './config.js';

export class AppError extends Error {} // pesan aman ditampilkan ke pengguna
export class SessionError extends Error {
  // halaman menganggap pesan SESSION sebagai tanda harus login ulang
  constructor() {
    super('SESSION');
  }
}

/* ---------- Password ---------- */
// Format baru : scrypt$<salt hex>$<hash hex>
// Format lama : SHA-256 hex dari 'skm-pupr-batola:' + password (hasil Apps Script) - tetap diterima
//               dan otomatis diperbarui ke scrypt saat pemiliknya berhasil login.
export function hashPassword(pass) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pass), salt, 64);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
const legacyHash = (p) =>
  crypto
    .createHash('sha256')
    .update('skm-pupr-batola:' + p)
    .digest('hex');
const safeEq = (a, b) => {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
export function verifyPassword(pass, stored) {
  pass = String(pass);
  if (stored.startsWith('scrypt$')) {
    const [, salt, hash] = stored.split('$');
    const h = crypto.scryptSync(pass, Buffer.from(salt, 'hex'), 64).toString('hex');
    return { ok: safeEq(h, hash), legacy: false };
  }
  return { ok: safeEq(legacyHash(pass), stored), legacy: true };
}

/* ---------- Token sesi (ditandatangani HMAC, tidak disimpan di server) ---------- */
function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET belum diatur (minimal 16 karakter).');
  return s;
}
const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('base64url');

export function makeToken(username, ver) {
  const body = Buffer.from(
    JSON.stringify({ u: username, v: ver, exp: Math.floor(Date.now() / 1000) + SESSION_TTL })
  ).toString('base64url');
  return `${body}.${sign(body)}`;
}
/** Membaca isi token. Token rusak atau kedaluwarsa menghasilkan SessionError. */
export function readToken(token) {
  if (typeof token !== 'string') throw new SessionError();
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEq(sig, sign(body))) throw new SessionError();
  let p;
  try {
    p = JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch {
    throw new SessionError();
  }
  if (!p.u || !(p.exp > Date.now() / 1000)) throw new SessionError();
  return p;
}
