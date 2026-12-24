/* Önümüzdeki 14 gün için örnek ders takvimi ekler: npm run ornek-dersler
   İleri tarihli ders varsa hiçbir şey yapmaz. Dersler admin panelinden düzenlenip silinebilir. */
const path = require('node:path');
const { openDb } = require('./db');
const { trTime } = require('./bookings');

const TITLES = {
  kulup: ['Fonksiyonel Antrenman', 'Pilates', 'HIIT', 'Yoga'],
  studyo: ['Indoor Cycling', 'Pilates', 'Boks', 'HIIT'],
  demir: ['Temel Kuvvet', 'Powerlifting Tekniği'],
  plus: ['Aqua Fitness', 'Yoga', 'Pilates', 'Indoor Cycling']
};

function seedClasses(db, now = Date.now()) {
  if (db.prepare('SELECT COUNT(*) AS n FROM classes WHERE starts_at > ?').get(trTime(now)).n) return 0;
  const ins = db.prepare('INSERT INTO classes (kind, title, club_id, starts_at, duration, capacity) VALUES (?, ?, ?, ?, ?, ?)');
  let n = 0;
  const add = (...v) => { ins.run(...v); n++; };
  db.exec('BEGIN');
  try {
    db.prepare('SELECT id, type FROM clubs ORDER BY city_id, sort').all().forEach((k, i) => {
      for (let d = 1; d <= 14; d++) {
        const day = trTime(now + d * 86400000).slice(0, 10);
        const t = TITLES[k.type];
        add('grup', t[(d + i) % t.length], k.id, day + 'T10:00', 50, 16);
        add('grup', t[(d + i + 1) % t.length], k.id, day + 'T19:00', 50, 20);
        if (d % 2) add('antrenor', 'Birebir Antrenman', k.id, day + 'T17:00', 60, 1);
        if (d % 7 === i % 7) add('acikhava', i % 2 ? 'Koşu Grubu' : 'Sahil ve Park Yogası', k.id, day + 'T08:00', 75, 25);
      }
    });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return n;
}

if (require.main === module) {
  const n = seedClasses(openDb(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'eemgym.db')));
  console.log(n ? n + ' örnek ders eklendi.' : 'İleri tarihli dersler zaten var; ekleme yapılmadı.');
}
module.exports = { seedClasses };
