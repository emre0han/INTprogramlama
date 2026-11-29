/* Admin hesabı oluşturur ya da var olanın şifresini yeniler.
     npm run admin -- <kullanici-adi>            → güçlü bir şifre üretir ve bir kez ekrana yazar
     npm run admin -- <kullanici-adi> <şifre>    → verilen şifreyi kullanır
   Sunucu çalışırken de çalıştırılabilir. */
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb } = require('./db');
const { hashPassword } = require('./security');
const { passwordError } = require('./validate');

const [username, given] = process.argv.slice(2);
if (!username || !/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
  console.error('Kullanım: npm run admin -- <kullanici-adi> [şifre]');
  console.error('Kullanıcı adı 3–32 karakter; harf, rakam, nokta, tire ve alt çizgi olabilir.');
  process.exit(1);
}

/* Karışabilecek karakterler (0/O, 1/l/I) olmadan; harf ve rakam garanti. */
function generatePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let p;
  do {
    p = Array.from(crypto.randomBytes(16), b => chars[b % chars.length]).join('');
  } while (passwordError(p));
  return p;
}

const password = given || generatePassword();
const pe = passwordError(password);
if (pe) { console.error(pe); process.exit(1); }

const db = openDb(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'eemgym.db'));
const existing = db.prepare('SELECT id FROM admins WHERE username = ?').get(username);
if (existing) {
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hashPassword(password), existing.id);
  db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(existing.id);
  console.log(`"${username}" adlı adminin şifresi yenilendi; açık oturumları kapatıldı.`);
} else {
  db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)')
    .run(username, hashPassword(password), new Date().toISOString());
  console.log(`"${username}" adlı admin oluşturuldu.`);
}
if (!given) console.log(`Şifre: ${password}\nBu şifre bir daha gösterilmeyecek; giriş yaptıktan sonra panelden değiştirebilirsin.`);
console.log('Admin paneli: http://localhost:' + (process.env.PORT || 3000) + '/admin.html');
