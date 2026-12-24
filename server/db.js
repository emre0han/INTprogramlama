/* SQLite bağlantısı, şema ve katalog verisinin yüklenmesi.
   Node'un yerleşik node:sqlite modülü kullanılır; ayrıca derleme gerektiren paket yok. */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { PLANS, CITIES } = require('./catalog');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS plans (
    id        TEXT PRIMARY KEY,
    name      TEXT NOT NULL,
    price     INTEGER NOT NULL,          -- kuruş cinsinden aylık ücret
    access    TEXT NOT NULL CHECK (access IN ('home', 'city', 'all')),
    types     TEXT NOT NULL,             -- JSON dizi: girilebilen kulüp türleri
    tagline   TEXT NOT NULL,
    features  TEXT NOT NULL,             -- JSON dizi
    rule      TEXT NOT NULL,
    img       TEXT NOT NULL,
    sort      INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cities (
    id    TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    sort  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS clubs (
    id       TEXT PRIMARY KEY,
    city_id  TEXT NOT NULL REFERENCES cities(id),
    district TEXT NOT NULL,
    type     TEXT NOT NULL CHECK (type IN ('kulup', 'studyo', 'demir', 'plus')),
    assumed  INTEGER NOT NULL DEFAULT 0,
    sort     INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS members (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ad            TEXT NOT NULL,
    soyad         TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    tel           TEXT NOT NULL UNIQUE,  -- 05XXXXXXXXX
    dogum         TEXT NOT NULL,         -- YYYY-MM-DD
    password_hash TEXT NOT NULL,
    plan_id       TEXT NOT NULL REFERENCES plans(id),
    club_id       TEXT NOT NULL REFERENCES clubs(id),
    kampanya      INTEGER NOT NULL DEFAULT 0,
    status        TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'dondurulmus', 'iptal')),
    note          TEXT NOT NULL DEFAULT '',        -- yalnızca adminin gördüğü not
    kvkk_at       TEXT NOT NULL,
    sozlesme_at   TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    cancel_requested_at TEXT                      -- üyelik iptal bildirimi; NULL: yok
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    member_id  INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,         -- epoch ms
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id);

  CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    member_id  INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    used_at    INTEGER
  );

  CREATE TABLE IF NOT EXISTS admins (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id   INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trainer_applications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    adsoyad    TEXT NOT NULL,
    tel        TEXT NOT NULL,
    email      TEXT NOT NULL,
    tercih     TEXT REFERENCES clubs(id) ON DELETE SET NULL,   -- NULL: fark etmez
    uzmanlik   TEXT NOT NULL,            -- JSON dizi
    deneyim    INTEGER NOT NULL,
    sertifika  TEXT NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'yeni' CHECK (status IN ('yeni', 'gorusulecek', 'olumsuz', 'arsiv')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS freeze_requests (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id  INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    odeme      TEXT NOT NULL CHECK (odeme IN ('aylik', 'pesin')),
    start      TEXT NOT NULL,            -- YYYY-MM-DD
    days       INTEGER NOT NULL,
    free_days  INTEGER NOT NULL,
    paid_days  INTEGER NOT NULL,
    cost       INTEGER NOT NULL,         -- kuruş
    sebep      TEXT NOT NULL,
    aciklama   TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL CHECK (status IN ('beklemede', 'onaylandi', 'reddedildi', 'iptal')),
    phase      TEXT NOT NULL CHECK (phase IN ('bekliyor', 'dondu', 'bitti')),   -- onaylı talebin uygulanma aşaması
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE INDEX IF NOT EXISTS freeze_member ON freeze_requests(member_id);

  CREATE TABLE IF NOT EXISTS classes (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    kind      TEXT NOT NULL CHECK (kind IN ('grup', 'acikhava', 'antrenor')),
    title     TEXT NOT NULL,
    trainer   TEXT NOT NULL DEFAULT '',
    club_id   TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    starts_at TEXT NOT NULL,             -- YYYY-MM-DDTHH:MM, Türkiye saati
    duration  INTEGER NOT NULL CHECK (duration > 0),   -- dakika
    capacity  INTEGER NOT NULL CHECK (capacity > 0)
  );
  CREATE INDEX IF NOT EXISTS classes_start ON classes(starts_at);

  CREATE TABLE IF NOT EXISTS reservations (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id   INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    member_id  INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    extra      INTEGER NOT NULL DEFAULT 0,          -- 1: satın alınan ek seanstan düşer
    UNIQUE (class_id, member_id)         -- aynı derse iki kez yer ayırtılamaz
  );
  CREATE INDEX IF NOT EXISTS reservations_member ON reservations(member_id);

  CREATE TABLE IF NOT EXISTS guests (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id  INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    club_id    TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    date       TEXT NOT NULL,            -- YYYY-MM-DD
    fee        INTEGER NOT NULL CHECK (fee >= 0),      -- kuruş; 0: ücretsiz hak
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS guests_member ON guests(member_id);

  CREATE TABLE IF NOT EXISTS trainer_orders (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id  INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    sessions   INTEGER NOT NULL CHECK (sessions > 0),
    price      INTEGER NOT NULL CHECK (price >= 0),    -- kuruş, %20 indirimli
    status     TEXT NOT NULL DEFAULT 'beklemede' CHECK (status IN ('beklemede', 'odendi', 'iptal')),
    created_at TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE INDEX IF NOT EXISTS trainer_orders_member ON trainer_orders(member_id);
`;

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

  db.exec(SCHEMA);

  migrate(db);
  seedCatalog(db);
  return db;
}

/* Katalog yalnızca ilk açılışta (plans tablosu boşken) catalog.js'ten yüklenir.
   Sonrasında paketler, şehirler ve kulüpler admin panelinden yönetilir;
   sunucu yeniden başlasa da yapılan değişikliklerin üstüne yazılmaz. */
function seedCatalog(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM plans').get().n > 0) return;
  const insPlan = db.prepare(`
    INSERT INTO plans (id, name, price, access, types, tagline, features, rule, img, sort)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insCity = db.prepare('INSERT OR IGNORE INTO cities (id, label, sort) VALUES (?, ?, ?)');
  const insClub = db.prepare('INSERT OR IGNORE INTO clubs (id, city_id, district, type, assumed, sort) VALUES (?, ?, ?, ?, ?, ?)');

  db.exec('BEGIN');
  try {
    PLANS.forEach((p, i) => insPlan.run(p.id, p.name, p.price, p.access, JSON.stringify(p.types),
      p.tagline, JSON.stringify(p.features), p.rule, p.img, i));
    CITIES.forEach((c, i) => {
      insCity.run(c.id, c.label, i);
      c.clubs.forEach((k, j) => insClub.run(k.id, c.id, k.district, k.type, k.assumed ? 1 : 0, j));
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/* Önceki sürümlerle oluşturulmuş veritabanlarına yeni sütunları ekler. */
function migrate(db) {
  const cols = db.prepare('PRAGMA table_info(members)').all().map(c => c.name);
  if (!cols.includes('status')) {
    db.exec("ALTER TABLE members ADD COLUMN status TEXT NOT NULL DEFAULT 'aktif'");
  }
  if (!cols.includes('note')) {
    db.exec("ALTER TABLE members ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('cancel_requested_at')) {
    db.exec('ALTER TABLE members ADD COLUMN cancel_requested_at TEXT');
  }
  if (!db.prepare('PRAGMA table_info(reservations)').all().some(c => c.name === 'extra')) {
    db.exec('ALTER TABLE reservations ADD COLUMN extra INTEGER NOT NULL DEFAULT 0');
  }
  addConstraints(db);
}

/* SQLite var olan tabloya CHECK / FOREIGN KEY ekleyemez. Kısıtsız eski tablolar yeni şemayla
   baştan oluşturulur ve satırlar kopyalanır; hata olursa hiçbir şey değişmez. */
function addConstraints(db) {
  const sqlOf = (d, table) => d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table).sql;
  const old = ['members', 'trainer_applications', 'freeze_requests'].filter(t => !sqlOf(db, t).includes('CHECK (status IN'));
  if (!old.length) return;

  const fresh = new DatabaseSync(':memory:');
  fresh.exec(SCHEMA);
  db.exec('PRAGMA foreign_keys = OFF');   // members silinip yeniden kurulurken bağlı satırlar silinmesin
  db.exec('BEGIN');
  try {
    for (const t of old) {
      const cols = fresh.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
      const values = cols.map(c => c === 'tercih' ? '(SELECT id FROM clubs WHERE id = tercih)' : c); // 'farketmez' → NULL
      db.exec(sqlOf(fresh, t).replace(`CREATE TABLE ${t}`, `CREATE TABLE new_${t}`));
      db.exec(`INSERT INTO new_${t} (${cols.join(', ')}) SELECT ${values.join(', ')} FROM ${t}`);
      db.exec(`DROP TABLE ${t}`);
      db.exec(`ALTER TABLE new_${t} RENAME TO ${t}`);
    }
    db.exec(SCHEMA); // tabloyla birlikte silinen indeksler
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
    fresh.close();
  }
}

module.exports = { openDb };
