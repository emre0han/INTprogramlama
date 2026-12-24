/* Eğitmen başvuruları (egitmen-ol.html) ve üyelik dondurma talepleri (uyelik-dondurma.html).
   Kurallar uyelik-sozlesmesi.html 7. maddeyle ve js/tools.js'teki tarayıcı kontrolleriyle aynıdır. */
const { normalizePhone, normalizeEmail } = require('./validate');

const FREEZE = {
  minDays: 7,
  paidMaxDays: 90,          // ücretli dondurma en fazla 3 ay
  paidMonthKurus: 25000,    // ₺250 / ay
  freeDays: { aylik: 15, pesin: 30 }
};
const ODEME_LABEL = { aylik: 'Aylık ödüyor', pesin: '12 ay peşin' };
const SEBEP_LABEL = {
  seyahat: 'Seyahat ya da tatil',
  yogunluk: 'İş ya da okul yoğunluğu',
  saglik: 'Sağlık sorunu ya da sakatlık',
  hamilelik: 'Hamilelik ya da doğum',
  tasinma: 'Geçici olarak başka şehirde olmak',
  diger: 'Diğer'
};
const UZMANLIK = [
  'Kişisel antrenörlük', 'Kuvvet ve powerlifting', 'Fonksiyonel antrenman', 'HIIT ve kondisyon',
  'Indoor cycling', 'Pilates', 'Yoga', 'Boks ve kickboks', 'Yüzme', 'Koşu ve açık hava grupları'
];
const FREEZE_STATUS = ['beklemede', 'onaylandi', 'reddedildi', 'iptal'];
const APP_STATUS = ['yeni', 'gorusulecek', 'olumsuz', 'arsiv'];

function str(v) { return typeof v === 'string' ? v.trim() : ''; }

/* Yerel tarih: "YYYY-MM-DD" ↔ Date (gece yarısı). */
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function parseIso(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(v));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}
function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }

/* ---------- Eğitmen başvurusu ---------- */

function validateTrainer(body, db) {
  body = body || {};
  const errors = {};
  const adsoyad = str(body.adsoyad).replace(/\s+/g, ' ');
  if (!adsoyad) errors.adsoyad = 'Adını ve soyadını yaz.';
  else if (/[^\p{L}\s'-]/u.test(adsoyad)) errors.adsoyad = 'Yalnızca harf kullanabilirsin.';
  else if (adsoyad.length > 40 || adsoyad.split(' ').length < 2 || adsoyad.split(' ').some(p => p.length < 2)) {
    errors.adsoyad = 'Adını ve soyadını, arada bir boşlukla yaz.';
  }

  const tel = normalizePhone(body.tel);
  if (!tel) errors.tel = 'Numara 05 ile başlamalı ve 11 hane olmalı.';
  const email = normalizeEmail(body.email);
  if (!email) errors.email = 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com';

  const tercih = str(body.tercih);
  if (tercih !== 'farketmez' && !db.prepare('SELECT 1 FROM clubs WHERE id = ?').get(tercih)) errors.tercih = 'Bir kulüp seç.';

  const uzmanlik = Array.isArray(body.uzmanlik) ? [...new Set(body.uzmanlik.filter(u => UZMANLIK.includes(u)))] : [];
  if (!uzmanlik.length) errors.uzmanlik = 'En az bir uzmanlık alanı seç.';

  const deneyim = typeof body.deneyim === 'number' ? body.deneyim : Number(str(body.deneyim));
  if (!Number.isInteger(deneyim) || deneyim < 0 || deneyim > 50) errors.deneyim = '0 ile 50 yıl arasında bir değer yaz.';

  const sertifika = str(body.sertifika);
  if (!sertifika) errors.sertifika = 'Sertifikalarını ya da diplomanı yaz.';
  else if (sertifika.length > 800) errors.sertifika = 'En fazla 800 karakter yazabilirsin.';
  const not = str(body.not);
  if (not.length > 500) errors.not = 'En fazla 500 karakter yazabilirsin.';
  if (body.kvkk !== true) errors.kvkk = 'Başvurunu gönderebilmek için KVKK aydınlatma metnini onayla.';

  if (Object.keys(errors).length) return { errors };
  return { value: { adsoyad, tel, email, tercih, uzmanlik, deneyim, sertifika, not } };
}

/* ---------- Dondurma ---------- */

/* Bu takvim yılında kullanılan ücretsiz günler. Hak hesabında bekleyen talepler de ayrılmış sayılır;
   panelde gösterilen "kullanılan" yalnızca onaylananlardır. */
function usedFreeDays(db, memberId, year, includePending = true) {
  return db.prepare(`
    SELECT COALESCE(SUM(free_days), 0) AS n FROM freeze_requests
    WHERE member_id = ? AND substr(start, 1, 4) = ? AND (status = 'onaylandi' OR (? AND status = 'beklemede'))`)
    .get(memberId, String(year), includePending ? 1 : 0).n;
}

/* Bekleyen ya da henüz bitmemiş onaylı talep. */
function openFreeze(db, memberId) {
  return db.prepare(`
    SELECT * FROM freeze_requests
    WHERE member_id = ? AND (status = 'beklemede' OR (status = 'onaylandi' AND phase <> 'bitti'))
    ORDER BY id DESC LIMIT 1`).get(memberId);
}

/* Talebi ücretsiz ve ücretli günlere böler. */
function splitFreeze(days, freeLeft) {
  const free = Math.min(days, freeLeft);
  const paid = days - free;
  const months = Math.ceil(paid / 30);
  return { free, paid, months, cost: months * FREEZE.paidMonthKurus };
}

function validateFreeze(body, db, memberId, today = new Date()) {
  body = body || {};
  const errors = {};
  const t = startOfDay(today);

  const odeme = str(body.odeme);
  if (!FREEZE.freeDays[odeme]) errors.odeme = 'Ödeme şeklini seç; ücretsiz gün hakkın buna göre hesaplanır.';

  const start = parseIso(body.baslangic);
  if (!start) errors.baslangic = 'Başlangıç tarihini seç.';
  else if (start < t) errors.baslangic = 'Başlangıç tarihi geçmişte olamaz; bugünü ya da sonraki bir günü seç.';
  else if (start > addDays(t, 365)) errors.baslangic = 'Başlangıç tarihi en fazla bir yıl sonrası olabilir.';

  const days = typeof body.sure === 'number' ? body.sure : Number(str(body.sure));
  let freeLeft = 0;
  if (!Number.isInteger(days)) errors.sure = 'Gün sayısını rakamla yaz; örnek: 14.';
  else if (days < FREEZE.minDays) errors.sure = 'Dondurma en az ' + FREEZE.minDays + ' gün olmalı.';
  else if (!errors.odeme && start) {
    freeLeft = Math.max(0, FREEZE.freeDays[odeme] - usedFreeDays(db, memberId, start.getFullYear()));
    if (days > freeLeft + FREEZE.paidMaxDays) {
      errors.sure = 'En fazla ' + (freeLeft + FREEZE.paidMaxDays) + ' gün dondurabilirsin: ' + freeLeft +
        ' gün ücretsiz hakkın kaldı, üstüne ' + FREEZE.paidMaxDays + ' gün ücretli dondurma.';
    }
  }

  const sebep = str(body.sebep);
  if (!SEBEP_LABEL[sebep]) errors.sebep = 'Dondurma sebebini seç.';
  const aciklama = str(body.aciklama);
  if (aciklama.length > 500) errors.aciklama = 'En fazla 500 karakter yazabilirsin.';
  else if (sebep === 'diger' && !aciklama) errors.aciklama = "Diğer'i seçtiğin için sebebini kısaca yaz.";

  if (Object.keys(errors).length) return { errors };
  return { value: { odeme, start: isoOf(start), days, sebep, aciklama, ...splitFreeze(days, freeLeft) } };
}

/* Onaylı talepleri uygular: başlangıç günü gelen üye dondurulur, dönüş günü gelen yeniden aktif olur.
   Sunucu açılışında, her saat ve admin onayında çalışır. */
function applyFreezes(db, now = new Date()) {
  const today = isoOf(startOfDay(now));
  const rows = db.prepare(`SELECT * FROM freeze_requests WHERE status = 'onaylandi' AND phase <> 'bitti'`).all();
  for (const r of rows) {
    const end = isoOf(addDays(parseIso(r.start), r.days));
    if (r.phase === 'bekliyor' && r.start <= today) {
      db.prepare(`UPDATE members SET status = 'dondurulmus' WHERE id = ? AND status = 'aktif'`).run(r.member_id);
      db.prepare(`UPDATE freeze_requests SET phase = 'dondu' WHERE id = ?`).run(r.id);
      /* Dondurma dönemindeki ders yerleri başka üyelere açılır. */
      db.prepare('DELETE FROM reservations WHERE member_id = ? AND class_id IN (SELECT id FROM classes WHERE starts_at >= ? AND starts_at < ?)')
        .run(r.member_id, r.start, end);
      r.phase = 'dondu';
    }
    if (r.phase === 'dondu' && end <= today) {
      db.prepare(`UPDATE members SET status = 'aktif' WHERE id = ? AND status = 'dondurulmus'`).run(r.member_id);
      db.prepare(`UPDATE freeze_requests SET phase = 'bitti' WHERE id = ?`).run(r.id);
    }
  }
}

function freezeView(r) {
  return {
    id: r.id, status: r.status, phase: r.phase,
    odeme: r.odeme, odemeLabel: ODEME_LABEL[r.odeme],
    start: r.start, end: isoOf(addDays(parseIso(r.start), r.days)), days: r.days,
    freeDays: r.free_days, paidDays: r.paid_days, cost: r.cost, costText: '₺' + String(Math.round(r.cost / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
    sebep: r.sebep, sebepLabel: SEBEP_LABEL[r.sebep], aciklama: r.aciklama,
    adminNote: r.admin_note, createdAt: r.created_at, decidedAt: r.decided_at
  };
}

/* ---------- /api uç noktaları (üye ve ziyaretçi) ---------- */

function registerPublicForms(router, { db, requireAuth, rateLimiter, tooMany }) {
  const appLimit = rateLimiter({ windowMs: 60 * 60 * 1000, max: 5 });
  const freezeLimit = rateLimiter({ windowMs: 60 * 60 * 1000, max: 20 });

  router.post('/trainer-applications', (req, res) => {
    const lim = appLimit('trainer:' + req.ip);
    if (!lim.allowed) return tooMany(res, lim);
    const { errors, value: v } = validateTrainer(req.body, db);
    if (errors) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });
    db.prepare(`
      INSERT INTO trainer_applications (adsoyad, tel, email, tercih, uzmanlik, deneyim, sertifika, note, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'yeni', ?)`)
      .run(v.adsoyad, v.tel, v.email, v.tercih === 'farketmez' ? null : v.tercih, JSON.stringify(v.uzmanlik), v.deneyim, v.sertifika, v.not, new Date().toISOString());
    res.status(201).json({ ok: true });
  });

  router.get('/freeze-requests', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const year = new Date().getFullYear();
    const open = openFreeze(db, req.memberId);
    res.json({
      rules: { minDays: FREEZE.minDays, paidMaxDays: FREEZE.paidMaxDays, paidMonth: FREEZE.paidMonthKurus / 100, freeDays: FREEZE.freeDays },
      usedFreeDays: usedFreeDays(db, req.memberId, year, false),
      open: open ? freezeView(open) : null,
      requests: db.prepare('SELECT * FROM freeze_requests WHERE member_id = ? ORDER BY id DESC LIMIT 20').all(req.memberId).map(freezeView)
    });
  });

  router.post('/freeze-requests', requireAuth, (req, res) => {
    const lim = freezeLimit('freeze:' + req.memberId);
    if (!lim.allowed) return tooMany(res, lim);
    const m = db.prepare('SELECT status FROM members WHERE id = ?').get(req.memberId);
    if (openFreeze(db, req.memberId)) return res.status(409).json({ error: 'Zaten açık bir dondurma talebin var. Yeni talep için önce onu iptal et ya da bitmesini bekle.' });
    if (m.status !== 'aktif') return res.status(409).json({ error: 'Üyeliğin şu an aktif değil; dondurma talebi için kulübünle görüş.' });

    const { errors, value: v } = validateFreeze(req.body, db, req.memberId);
    if (errors) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });
    const info = db.prepare(`
      INSERT INTO freeze_requests (member_id, odeme, start, days, free_days, paid_days, cost, sebep, aciklama, status, phase, admin_note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'beklemede', 'bekliyor', '', ?)`)
      .run(req.memberId, v.odeme, v.start, v.days, v.free, v.paid, v.cost, v.sebep, v.aciklama, new Date().toISOString());
    res.status(201).json({ request: freezeView(db.prepare('SELECT * FROM freeze_requests WHERE id = ?').get(Number(info.lastInsertRowid))) });
  });

  router.post('/freeze-requests/:id/cancel', requireAuth, (req, res) => {
    const r = db.prepare('UPDATE freeze_requests SET status = ? WHERE id = ? AND member_id = ? AND status = ?')
      .run('iptal', Number(req.params.id), req.memberId, 'beklemede');
    if (!r.changes) return res.status(409).json({ error: 'Yalnızca onay bekleyen bir talep iptal edilebilir.' });
    res.json({ ok: true });
  });
}

/* ---------- /api/admin uç noktaları ---------- */

function registerAdminForms(router, { db }) {
  router.get('/freeze-requests', (req, res) => {
    const status = FREEZE_STATUS.includes(req.query.status) ? req.query.status : null;
    const rows = db.prepare(`
      SELECT f.*, m.ad, m.soyad, m.tel, m.email, m.status AS member_status, c.district, ci.label AS city
      FROM freeze_requests f
      JOIN members m ON m.id = f.member_id
      JOIN clubs c ON c.id = m.club_id
      JOIN cities ci ON ci.id = c.city_id
      ${status ? 'WHERE f.status = ?' : ''}
      ORDER BY (f.status = 'beklemede') DESC, f.id DESC LIMIT 200`).all(...(status ? [status] : []));
    res.json({
      requests: rows.map(r => ({
        ...freezeView(r),
        member: { id: r.member_id, name: r.ad + ' ' + r.soyad, tel: r.tel, email: r.email, status: r.member_status, club: r.city + ', ' + r.district }
      }))
    });
  });

  function decide(status) {
    return (req, res) => {
      const note = str(req.body && req.body.note).slice(0, 300);
      const r = db.prepare(`UPDATE freeze_requests SET status = ?, admin_note = ?, decided_at = ? WHERE id = ? AND status = 'beklemede'`)
        .run(status, note, new Date().toISOString(), Number(req.params.id));
      if (!r.changes) return res.status(409).json({ error: 'Bu talep artık onay beklemiyor.' });
      applyFreezes(db);
      res.json({ ok: true });
    };
  }
  router.post('/freeze-requests/:id/approve', decide('onaylandi'));
  router.post('/freeze-requests/:id/reject', decide('reddedildi'));

  router.get('/trainer-applications', (req, res) => {
    const status = APP_STATUS.includes(req.query.status) ? req.query.status : null;
    const rows = db.prepare(`
      SELECT a.*, c.district, ci.label AS city
      FROM trainer_applications a
      LEFT JOIN clubs c ON c.id = a.tercih
      LEFT JOIN cities ci ON ci.id = c.city_id
      ${status ? 'WHERE a.status = ?' : ''}
      ORDER BY a.id DESC LIMIT 200`).all(...(status ? [status] : []));
    res.json({
      applications: rows.map(a => ({
        id: a.id, adsoyad: a.adsoyad, tel: a.tel, email: a.email,
        tercih: a.tercih === null ? 'Fark etmez' : a.city + ', ' + a.district,
        uzmanlik: JSON.parse(a.uzmanlik), deneyim: a.deneyim, sertifika: a.sertifika, note: a.note,
        status: a.status, createdAt: a.created_at
      }))
    });
  });

  router.put('/trainer-applications/:id', (req, res) => {
    const status = str(req.body && req.body.status);
    if (!APP_STATUS.includes(status)) return res.status(400).json({ error: 'Geçersiz durum.' });
    const r = db.prepare('UPDATE trainer_applications SET status = ? WHERE id = ?').run(status, Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Başvuru bulunamadı.' });
    res.json({ ok: true });
  });

  router.delete('/trainer-applications/:id', (req, res) => {
    const r = db.prepare('DELETE FROM trainer_applications WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Başvuru bulunamadı.' });
    res.json({ ok: true });
  });
}

module.exports = { registerPublicForms, registerAdminForms, applyFreezes, validateFreeze, splitFreeze, FREEZE,
  isoOf, parseIso, startOfDay, addDays, str };
