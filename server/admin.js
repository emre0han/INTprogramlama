/* /api/admin altındaki uç noktalar: admin girişi, özet, üye yönetimi, paket/şehir/kulüp yönetimi.
   Admin hesapları üyelerden ayrıdır ve yalnızca komut satırından oluşturulur (npm run admin). */
const express = require('express');
const { TYPE_LABEL } = require('./catalog');
const { memberView, formatTL } = require('./api');
const {
  validateMemberEdit, validatePlan, validateCity, validateClub, slugify, passwordError, STATUSES
} = require('./validate');
const { registerAdminForms } = require('./forms');
const { registerAdminBookings, dropReservations, clubInUse } = require('./bookings');
const { hashPassword, verifyPassword, DUMMY_HASH, newToken, tokenHash, rateLimiter, readCookie } = require('./security');

const COOKIE = 'eemgym_admin';
const SESSION_MS = 8 * 60 * 60 * 1000;
const PAGE_SIZE = 25;
const STATUS_LABEL = { aktif: 'Aktif', dondurulmus: 'Dondurulmuş', iptal: 'İptal' };

function createAdminApi({ db, secureCookies = false }) {
  const router = express.Router();
  const loginLimit = rateLimiter({ windowMs: 15 * 60 * 1000, max: 8 });

  /* ---------- Oturum ---------- */

  function currentAdmin(req) {
    const token = readCookie(req, COOKIE);
    if (!token) return null;
    const row = db.prepare(`
      SELECT a.id, a.username, s.expires_at FROM admin_sessions s JOIN admins a ON a.id = s.admin_id
      WHERE s.token_hash = ?`).get(tokenHash(token));
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash(token));
      return null;
    }
    return { id: row.id, username: row.username };
  }

  router.post('/login', (req, res) => {
    const body = req.body || {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const lim = loginLimit('admin:' + req.ip);
    if (!lim.allowed) {
      res.set('Retry-After', String(lim.retryAfter));
      return res.status(429).json({ error: 'Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.' });
    }
    const admin = username && db.prepare('SELECT id, username, password_hash FROM admins WHERE username = ?').get(username);
    const ok = verifyPassword(password, admin ? admin.password_hash : DUMMY_HASH);
    if (!admin || !ok) return res.status(401).json({ error: 'Kullanıcı adı ya da şifre hatalı.' });

    const token = newToken();
    const now = Date.now();
    db.prepare('INSERT INTO admin_sessions (token_hash, admin_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash(token), admin.id, now + SESSION_MS, now);
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/api/admin', maxAge: SESSION_MS });
    res.json({ admin: { username: admin.username } });
  });

  /* Buradan sonraki her uç nokta admin oturumu ister. */
  router.use((req, res, next) => {
    const admin = currentAdmin(req);
    if (!admin) return res.status(401).json({ error: 'Admin oturumun kapalı. Lütfen giriş yap.' });
    req.admin = admin;
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/logout', (req, res) => {
    db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash(readCookie(req, COOKIE)));
    res.clearCookie(COOKIE, { path: '/api/admin' });
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => res.json({ admin: { username: req.admin.username } }));

  router.post('/password', (req, res) => {
    const body = req.body || {};
    const row = db.prepare('SELECT password_hash FROM admins WHERE id = ?').get(req.admin.id);
    if (!verifyPassword(String(body.current || ''), row.password_hash)) {
      return res.status(400).json({ error: 'Mevcut şifre hatalı.', fields: { 'pw-current': 'Mevcut şifre hatalı.' } });
    }
    const pe = passwordError(body.next);
    if (pe) return res.status(400).json({ error: pe, fields: { 'pw-next': pe } });
    const keep = tokenHash(readCookie(req, COOKIE));
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hashPassword(body.next), req.admin.id);
    db.prepare('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash <> ?').run(req.admin.id, keep);
    res.json({ ok: true });
  });

  /* ---------- Özet ---------- */

  router.get('/stats', (req, res) => {
    const byStatus = Object.fromEntries(STATUSES.map(s => [s, 0]));
    db.prepare('SELECT status, COUNT(*) AS n FROM members GROUP BY status').all().forEach(r => { byStatus[r.status] = r.n; });
    const plans = db.prepare(`
      SELECT p.id, p.name, p.price,
        SUM(CASE WHEN m.status = 'aktif' THEN 1 ELSE 0 END) AS active,
        COUNT(m.id) AS total
      FROM plans p LEFT JOIN members m ON m.plan_id = p.id
      GROUP BY p.id ORDER BY p.sort`).all();
    const monthly = plans.reduce((sum, p) => sum + p.price * p.active, 0);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const recent = db.prepare(`
      SELECT m.id, m.ad, m.soyad, m.created_at, p.name AS plan, c.district, ci.label AS city
      FROM members m JOIN plans p ON p.id = m.plan_id JOIN clubs c ON c.id = m.club_id JOIN cities ci ON ci.id = c.city_id
      ORDER BY m.created_at DESC LIMIT 6`).all();
    res.json({
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      last30: db.prepare('SELECT COUNT(*) AS n FROM members WHERE created_at >= ?').get(since).n,
      monthlyRevenue: monthly, monthlyRevenueText: formatTL(monthly),
      plans: plans.map(p => ({ id: p.id, name: p.name, active: p.active, total: p.total, revenueText: formatTL(p.price * p.active) })),
      recent,
      pendingFreezes: db.prepare("SELECT COUNT(*) AS n FROM freeze_requests WHERE status = 'beklemede'").get().n,
      pendingCancellations: db.prepare("SELECT COUNT(*) AS n FROM members WHERE cancel_requested_at IS NOT NULL AND status <> 'iptal'").get().n,
      pendingOrders: db.prepare("SELECT COUNT(*) AS n FROM trainer_orders WHERE status = 'beklemede'").get().n,
      newApplications: db.prepare("SELECT COUNT(*) AS n FROM trainer_applications WHERE status = 'yeni'").get().n
    });
  });

  /* ---------- Dondurma talepleri, eğitmen başvuruları (server/forms.js) ---------- */

  registerAdminForms(router, { db });

  /* ---------- Dersler, misafirler (server/bookings.js) ---------- */

  registerAdminBookings(router, { db });

  /* ---------- Üyeler ---------- */

  router.get('/members', (req, res) => {
    const where = [];
    const params = [];
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (q) {
      const like = '%' + q.replace(/[\\%_]/g, ch => '\\' + ch) + '%';
      const digits = q.replace(/\D/g, '');
      where.push("(m.ad || ' ' || m.soyad LIKE ? ESCAPE '\\' OR m.email LIKE ? ESCAPE '\\'" + (digits.length >= 3 ? ' OR m.tel LIKE ?' : '') + ')');
      params.push(like, like);
      if (digits.length >= 3) params.push('%' + digits + '%');
    }
    if (STATUSES.includes(req.query.status)) { where.push('m.status = ?'); params.push(req.query.status); }
    if (typeof req.query.plan === 'string' && req.query.plan) { where.push('m.plan_id = ?'); params.push(req.query.plan); }
    if (typeof req.query.city === 'string' && req.query.city) { where.push('c.city_id = ?'); params.push(req.query.city); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const from = 'FROM members m JOIN plans p ON p.id = m.plan_id JOIN clubs c ON c.id = m.club_id JOIN cities ci ON ci.id = c.city_id';

    const total = db.prepare(`SELECT COUNT(*) AS n ${from} ${w}`).get(...params).n;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
    const rows = db.prepare(`
      SELECT m.id, m.ad, m.soyad, m.email, m.tel, m.status, m.created_at, p.name AS plan, c.district, ci.label AS city
      ${from} ${w} ORDER BY m.created_at DESC, m.id DESC LIMIT ? OFFSET ?`).all(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE);

    res.json({ total, page, pages, members: rows.map(r => ({ ...r, statusLabel: STATUS_LABEL[r.status] })) });
  });

  function memberDetail(id) {
    const m = db.prepare('SELECT id, plan_id, club_id, note, kvkk_at, sozlesme_at FROM members WHERE id = ?').get(id);
    if (!m) return null;
    const v = memberView(db, id);
    const sessions = db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE member_id = ? AND expires_at > ?').get(id, Date.now()).n;
    return { id: m.id, ...v, paket: m.plan_id, kulup: m.club_id, note: m.note, kvkkAt: m.kvkk_at, sozlesmeAt: m.sozlesme_at, activeSessions: sessions };
  }

  router.get('/members/:id', (req, res) => {
    const m = memberDetail(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Üye bulunamadı.' });
    res.json({ member: m });
  });

  router.put('/members/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, status FROM members WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Üye bulunamadı.' });

    const { errors, value: v } = validateMemberEdit(req.body, db);
    if (errors) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });

    const taken = {};
    if (db.prepare('SELECT 1 FROM members WHERE email = ? AND id <> ?').get(v.email, id)) taken.email = 'Bu e-posta başka bir üyede kayıtlı.';
    if (db.prepare('SELECT 1 FROM members WHERE tel = ? AND id <> ?').get(v.tel, id)) taken.tel = 'Bu telefon başka bir üyede kayıtlı.';
    if (Object.keys(taken).length) return res.status(409).json({ error: 'Bu bilgiler başka bir üyede kayıtlı.', fields: taken });

    db.prepare(`
      UPDATE members SET ad = ?, soyad = ?, email = ?, tel = ?, dogum = ?, plan_id = ?, club_id = ?,
        kampanya = ?, status = ?, note = ? WHERE id = ?`)
      .run(v.ad, v.soyad, v.email, v.tel, v.dogum, v.paket, v.kulup, v.kampanya ? 1 : 0, v.status, v.note, id);
    if (v.status === 'iptal') {
      db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
      dropReservations(db, id);
    } else if (existing.status === 'iptal') {
      /* Yeniden açılan üyelikte eski iptal bildirimi geçersizdir. */
      db.prepare('UPDATE members SET cancel_requested_at = NULL WHERE id = ?').run(id);
    }
    res.json({ member: memberDetail(id) });
  });

  router.post('/members/:id/end-sessions', (req, res) => {
    const r = db.prepare('DELETE FROM sessions WHERE member_id = ?').run(Number(req.params.id));
    res.json({ ended: Number(r.changes) });
  });

  router.delete('/members/:id', (req, res) => {
    const r = db.prepare('DELETE FROM members WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Üye bulunamadı.' });
    res.json({ ok: true });
  });

  /* ---------- Katalog: paketler, şehirler, kulüpler ---------- */

  router.get('/catalog', (req, res) => {
    const memberCount = col => Object.fromEntries(db.prepare(`SELECT ${col} AS k, COUNT(*) AS n FROM members GROUP BY ${col}`).all().map(r => [r.k, r.n]));
    const byPlan = memberCount('plan_id');
    const byClub = memberCount('club_id');
    const plans = db.prepare('SELECT * FROM plans ORDER BY sort').all().map(p => ({
      id: p.id, name: p.name, price: p.price / 100, priceText: formatTL(p.price), access: p.access,
      types: JSON.parse(p.types), tagline: p.tagline, features: JSON.parse(p.features), rule: p.rule, img: p.img,
      members: byPlan[p.id] || 0
    }));
    const clubs = db.prepare('SELECT * FROM clubs ORDER BY sort').all();
    const cities = db.prepare('SELECT * FROM cities ORDER BY sort').all().map(c => ({
      id: c.id, label: c.label,
      clubs: clubs.filter(k => k.city_id === c.id).map(k => ({
        id: k.id, city_id: k.city_id, district: k.district, type: k.type, typeLabel: TYPE_LABEL[k.type],
        assumed: !!k.assumed, members: byClub[k.id] || 0
      }))
    }));
    res.json({ plans, cities, typeLabels: TYPE_LABEL });
  });

  router.put('/plans/:id', (req, res) => {
    const plan = db.prepare('SELECT id FROM plans WHERE id = ?').get(req.params.id);
    if (!plan) return res.status(404).json({ error: 'Paket bulunamadı.' });
    const { errors, value: v } = validatePlan(req.body);
    if (errors) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });

    /* Türlerden biri çıkarılırsa, ana kulübü o türde olan üyeler pakete uymaz hale gelir. */
    const marks = v.types.map(() => '?').join(',');
    const conflicts = db.prepare(`
      SELECT COUNT(*) AS n FROM members m JOIN clubs c ON c.id = m.club_id
      WHERE m.plan_id = ? AND c.type NOT IN (${marks})`).get(plan.id, ...v.types).n;
    if (conflicts) {
      const msg = conflicts + ' üyenin ana kulübü seçilen türlerin dışında kalıyor. Önce bu üyelerin kulübünü ya da paketini değiştir.';
      return res.status(409).json({ error: msg, fields: { types: msg } });
    }

    db.prepare(`UPDATE plans SET name = ?, price = ?, tagline = ?, rule = ?, features = ?, img = ?, types = ?, access = ? WHERE id = ?`)
      .run(v.name, v.price, v.tagline, v.rule, JSON.stringify(v.features), v.img, JSON.stringify(v.types), v.access, plan.id);
    res.json({ ok: true });
  });

  function uniqueId(table, base) {
    let id = base, i = 2;
    while (db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)) id = base + '-' + i++;
    return id;
  }
  const nextSort = (table, where = '', ...p) => db.prepare(`SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM ${table} ${where}`).get(...p).s;

  router.post('/cities', (req, res) => {
    const { errors, value: v } = validateCity(req.body);
    if (errors) return res.status(400).json({ error: errors.label, fields: errors });
    if (db.prepare('SELECT 1 FROM cities WHERE label = ?').get(v.label)) {
      return res.status(409).json({ error: 'Bu şehir zaten var.', fields: { label: 'Bu şehir zaten var.' } });
    }
    const id = uniqueId('cities', slugify(v.label));
    db.prepare('INSERT INTO cities (id, label, sort) VALUES (?, ?, ?)').run(id, v.label, nextSort('cities'));
    res.status(201).json({ id });
  });

  router.put('/cities/:id', (req, res) => {
    const { errors, value: v } = validateCity(req.body);
    if (errors) return res.status(400).json({ error: errors.label, fields: errors });
    if (!db.prepare('SELECT 1 FROM cities WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Şehir bulunamadı.' });
    if (db.prepare('SELECT 1 FROM cities WHERE label = ? AND id <> ?').get(v.label, req.params.id)) {
      return res.status(409).json({ error: 'Bu şehir zaten var.', fields: { label: 'Bu şehir zaten var.' } });
    }
    db.prepare('UPDATE cities SET label = ? WHERE id = ?').run(v.label, req.params.id);
    res.json({ ok: true });
  });

  router.delete('/cities/:id', (req, res) => {
    const n = db.prepare('SELECT COUNT(*) AS n FROM clubs WHERE city_id = ?').get(req.params.id).n;
    if (n) return res.status(409).json({ error: 'Bu şehirde ' + n + ' kulüp var. Önce kulüpleri sil ya da başka şehre taşı.' });
    const r = db.prepare('DELETE FROM cities WHERE id = ?').run(req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'Şehir bulunamadı.' });
    res.json({ ok: true });
  });

  router.post('/clubs', (req, res) => {
    const { errors, value: v } = validateClub(req.body, db);
    if (errors) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });
    const id = uniqueId('clubs', v.city_id.slice(0, 3) + '-' + slugify(v.district));
    db.prepare('INSERT INTO clubs (id, city_id, district, type, assumed, sort) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, v.city_id, v.district, v.type, v.assumed ? 1 : 0, nextSort('clubs', 'WHERE city_id = ?', v.city_id));
    res.status(201).json({ id });
  });

  router.put('/clubs/:id', (req, res) => {
    const club = db.prepare('SELECT id, city_id FROM clubs WHERE id = ?').get(req.params.id);
    if (!club) return res.status(404).json({ error: 'Kulüp bulunamadı.' });
    const { errors, value: v } = validateClub(req.body, db);
    if (errors) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });

    /* Tür değişirse, bu kulübü ana kulüp seçmiş üyelerin paketi yeni türü kapsamalı. */
    const bad = db.prepare(`
      SELECT COUNT(*) AS n FROM members m JOIN plans p ON p.id = m.plan_id
      WHERE m.club_id = ? AND NOT EXISTS (SELECT 1 FROM json_each(p.types) WHERE value = ?)`).get(club.id, v.type).n;
    if (bad) {
      const msg = bad + ' üyenin paketi bu kulüp türünü kapsamıyor. Önce bu üyelerin paketini ya da kulübünü değiştir.';
      return res.status(409).json({ error: msg, fields: { type: msg } });
    }
    const sort = v.city_id === club.city_id ? null : nextSort('clubs', 'WHERE city_id = ?', v.city_id);
    db.prepare('UPDATE clubs SET district = ?, type = ?, city_id = ?, assumed = ?, sort = COALESCE(?, sort) WHERE id = ?')
      .run(v.district, v.type, v.city_id, v.assumed ? 1 : 0, sort, club.id);
    res.json({ ok: true });
  });

  router.delete('/clubs/:id', (req, res) => {
    const n = db.prepare('SELECT COUNT(*) AS n FROM members WHERE club_id = ?').get(req.params.id).n;
    if (n) return res.status(409).json({ error: n + ' üyenin ana kulübü burası. Önce bu üyeleri başka bir kulübe taşı.' });
    const inUse = clubInUse(db, req.params.id);
    if (inUse) return res.status(409).json({ error: inUse });
    const r = db.prepare('DELETE FROM clubs WHERE id = ?').run(req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'Kulüp bulunamadı.' });
    res.json({ ok: true });
  });

  return router;
}

module.exports = { createAdminApi };
