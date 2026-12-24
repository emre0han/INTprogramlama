/* Veritabanı kısıtları ve eski veritabanının yükseltilmesi: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('../server/db');

const addMember = db => db.prepare(`
  INSERT INTO members (ad, soyad, email, tel, dogum, password_hash, plan_id, club_id, kvkk_at, sozlesme_at, created_at)
  VALUES ('Ayşe', 'Yılmaz', 'a@example.com', '05321234567', '1998-03-15', 'x', 'tum-sehir', 'ist-kadikoy', '', '', '')`).run();
const addApp = (db, tercih) => db.prepare(`
  INSERT INTO trainer_applications (adsoyad, tel, email, tercih, uzmanlik, deneyim, sertifika, created_at)
  VALUES ('Can Demir', '05327654321', 'c@example.com', ?, '[]', 1, 'x', '')`).run(tercih);

function checkConstraints(db) {
  assert.throws(() => db.exec("UPDATE members SET status = 'gecersiz'"), /CHECK/);
  assert.throws(() => db.exec("UPDATE trainer_applications SET status = 'gecersiz'"), /CHECK/);
  assert.throws(() => addApp(db, 'olmayan-kulup'), /FOREIGN KEY/);
}

test('geçersiz durum ve olmayan kulüp veritabanında reddedilir', () => {
  const db = openDb(':memory:');
  addMember(db);
  addApp(db, 'ist-besiktas');
  checkConstraints(db);
  db.exec("DELETE FROM clubs WHERE id = 'ist-besiktas'");
  assert.equal(db.prepare('SELECT tercih FROM trainer_applications').get().tercih, null);
  db.close();
});

test('kısıtsız eski veritabanı veri kaybetmeden yükseltilir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eemgym-'));
  const file = path.join(dir, 'eski.db');
  try {
    openDb(file).close();
    // Tabloları önceki sürümdeki kısıtsız hallerine çevir
    const old = new DatabaseSync(file);
    old.exec('PRAGMA foreign_keys = OFF');
    for (const t of ['members', 'trainer_applications', 'freeze_requests']) {
      const sql = old.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(t).sql
        .replace(/ CHECK \(\w+ IN \([^)]*\)\)/g, '')
        .replace('TEXT REFERENCES clubs(id) ON DELETE SET NULL', 'TEXT NOT NULL');
      old.exec('DROP TABLE ' + t);
      old.exec(sql);
    }
    addMember(old);
    addApp(old, 'farketmez');
    addApp(old, 'ist-besiktas');
    old.exec("INSERT INTO sessions VALUES ('t', 1, 1, 1)");
    old.exec("INSERT INTO freeze_requests (member_id, odeme, start, days, free_days, paid_days, cost, sebep, status, phase, created_at) VALUES (1, 'aylik', '2026-01-01', 7, 7, 0, 0, 'seyahat', 'onaylandi', 'bitti', '')");
    old.close();

    const db = openDb(file);
    assert.equal(db.prepare('SELECT email FROM members').get().email, 'a@example.com');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM freeze_requests').get().n, 1);
    assert.deepEqual(db.prepare('SELECT tercih FROM trainer_applications ORDER BY id').all().map(r => r.tercih), [null, 'ist-besiktas']);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'freeze_member'").get());
    checkConstraints(db);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
