/* Sunucuyu başlatır: npm start → http://localhost:3000 */
const path = require('node:path');
const { openDb } = require('./db');
const { createApp } = require('./app');
const { applyFreezes } = require('./forms');
const { applyCancellations } = require('./bookings');

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'eemgym.db');

const db = openDb(DB_FILE);
applyFreezes(db); // onaylı dondurmaların başlangıç ve dönüş günleri
applyCancellations(db); // günü gelen üyelik iptalleri
setInterval(() => {
  applyFreezes(db);
  applyCancellations(db);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('DELETE FROM password_resets WHERE expires_at <= ?').run(Date.now());
}, 60 * 60 * 1000).unref();

const app = createApp({ db, secureCookies: process.env.NODE_ENV === 'production' });
app.listen(PORT, () => {
  console.log(`EEMGYM çalışıyor: http://localhost:${PORT}`);
  console.log(`Veritabanı: ${DB_FILE}`);
  if (db.prepare('SELECT COUNT(*) AS n FROM admins').get().n === 0) {
    console.log('Henüz admin hesabı yok. Oluşturmak için: npm run admin -- <kullanici-adi>');
  } else {
    console.log(`Admin paneli: http://localhost:${PORT}/admin.html`);
  }
});
