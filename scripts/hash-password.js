// Membuat hash password untuk dimasukkan manual ke tabel admin.
// Pemakaian:  node scripts/hash-password.js "passwordBaru"
import { hashPassword } from '../lib/auth.js';
const p = process.argv[2];
if (!p) {
  console.error('Pemakaian: node scripts/hash-password.js "password"');
  process.exit(1);
}
console.log(hashPassword(p));
