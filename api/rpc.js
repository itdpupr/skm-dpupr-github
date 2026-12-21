import { PUBLIC_FNS, ADMIN_FNS, authenticate, ensureSchema } from '../lib/handlers.js';
import { AppError, SessionError } from '../lib/auth.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Satu endpoint RPC: POST /api/rpc  { fn: "namaFungsi", args: [...] }
 * Meniru google.script.run sehingga frontend hampir tidak perlu diubah.
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { fn, args = [] } = req.body || {};
    if (typeof fn !== 'string' || !Array.isArray(args)) throw new AppError('Permintaan tidak valid.');

    await ensureSchema();

    let result;
    // Di Vercel, header ini diisi platform (bukan oleh klien).
    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || 'unknown')
      .split(',')[0]
      .trim();
    if (has(PUBLIC_FNS, fn)) {
      result = await PUBLIC_FNS[fn](...(fn === 'submitSurvey' || fn === 'adminLogin' ? [ip, ...args] : args));
    } else if (has(ADMIN_FNS, fn)) {
      const [token, ...rest] = args;
      const admin = await authenticate(token);
      result = await ADMIN_FNS[fn](admin, ...rest);
    } else {
      throw new AppError('Fungsi tidak dikenal.');
    }
    return res.status(200).json({ result: result === undefined ? null : result });
  } catch (e) {
    if (e instanceof SessionError) return res.status(401).json({ error: 'SESSION' });
    if (e instanceof AppError) return res.status(400).json({ error: e.message });
    console.error(e);
    return res.status(500).json({ error: 'Terjadi kesalahan pada server. Silakan coba lagi.' });
  }
}
