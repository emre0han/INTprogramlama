/* /api altındaki tüm uç noktalar. */
const express = require('express');
const { TYPE_LABEL } = require('./catalog');
const { normalizePhone, normalizeEmail, passwordError, validateSignup, EMAIL_RE } = require('./validate');
const { registerPublicForms } = require('./forms');
const { registerMemberFeatures, membershipDates, upgradeOptions } = require('./bookings');
const { hashPassword, verifyPassword, DUMMY_HASH, newToken, tokenHash, rateLimiter, readCookie: readNamedCookie } = require('./security');

const COOKIE = 'eemgym_sid';
const SESSION_SHORT_MS = 12 * 60 * 60 * 1000;      // "Beni hatırla" yok: 12 saat, tarayıcı kapanınca biter
const SESSION_LONG_MS = 30 * 24 * 60 * 60 * 1000;  // "Beni hatırla": 30 gün
const RESET_TTL_MS = 5 * 60 * 1000;                // giris.html'deki "5 dakika" metniyle aynı

function createApi({ db, baseUrl, log = console.log, secureCookies = false }) {
  const router = express.Router();
  const loginLimit = rateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const forgotLimit = rateLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
  const signupLimit = rateLimiter({ windowMs: 60 * 60 * 1000, max: 20 });

  /* ---------- Yardımcılar ---------- */

  function tooMany(res, r) {
    res.set('Retry-After', String(r.retryAfter));
    return res.status(429).json({ error: 'Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.' });
  }

  function readCookie(req) { return readNamedCookie(req, COOKIE); }

  function startSession(res, memberId, remember) {
    const token = newToken();
    const now = Date.now();
    const ttl = remember ? SESSION_LONG_MS : SESSION_SHORT_MS;
    db.prepare('INSERT INTO sessions (token_hash, member_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash(token), memberId, now + ttl, now);
    res.cookie(COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/',
      ...(remember ? { maxAge: ttl } : {})
    });
  }

  function currentMemberId(req) {
    const token = readCookie(req);
    if (!token) return null;
    const row = db.prepare('SELECT member_id, expires_at FROM sessions WHERE token_hash = ?').get(tokenHash(token));
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
      return null;
    }
    const m = db.prepare('SELECT status FROM members WHERE id = ?').get(row.member_id);
    if (!m || m.status === 'iptal') return null;
    return row.member_id;
  }

  function requireAuth(req, res, next) {
    const id = currentMemberId(req);
    if (!id) return res.status(401).json({ error: 'Oturumun kapalı. Lütfen giriş yap.' });
    req.memberId = id;
    next();
  }

  function planRow(p) {
    return {
      id: p.id, name: p.name, price: p.price, priceText: formatTL(p.price), access: p.access,
      types: JSON.parse(p.types), tagline: p.tagline, features: JSON.parse(p.features), rule: p.rule, img: p.img
    };
  }

  /* ---------- Katalog ---------- */

  router.get('/catalog', (req, res) => {
    const plans = db.prepare('SELECT * FROM plans ORDER BY sort').all().map(planRow);
    const cities = db.prepare('SELECT id, label FROM cities ORDER BY sort').all();
    const clubs = db.prepare('SELECT id, city_id, district, type, assumed FROM clubs ORDER BY sort').all();
    res.set('Cache-Control', 'no-cache'); // admin değişiklikleri hemen görünsün
    res.json({
      plans,
      typeLabels: TYPE_LABEL,
      cities: cities.map(c => ({
        id: c.id, label: c.label,
        clubs: clubs.filter(k => k.city_id === c.id)
          .map(k => ({ id: k.id, district: k.district, type: k.type, assumed: !!k.assumed }))
      }))
    });
  });

  /* ---------- Kayıt ---------- */

  router.post('/auth/register', (req, res) => {
    const lim = signupLimit('signup:' + req.ip);
    if (!lim.allowed) return tooMany(res, lim);

    const { errors, value: v } = validateSignup(req.body, db);
    if (errors) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });

    const taken = {};
    if (db.prepare('SELECT 1 FROM members WHERE email = ?').get(v.email)) taken.email = 'Bu e-posta adresiyle zaten bir üyelik var. Giriş yapmayı dene.';
    if (db.prepare('SELECT 1 FROM members WHERE tel = ?').get(v.tel)) taken.tel = 'Bu telefon numarasıyla zaten bir üyelik var.';
    if (Object.keys(taken).length) return res.status(409).json({ error: 'Bu bilgilerle kayıtlı bir üye var.', fields: taken });

    const now = new Date().toISOString();
    const info = db.prepare(`
      INSERT INTO members (ad, soyad, email, tel, dogum, password_hash, plan_id, club_id, kampanya, kvkk_at, sozlesme_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(v.ad, v.soyad, v.email, v.tel, v.dogum, hashPassword(v.sifre), v.paket, v.kulup, v.kampanya ? 1 : 0, now, now, now);

    startSession(res, Number(info.lastInsertRowid), false);
    res.status(201).json({ member: memberView(db, Number(info.lastInsertRowid)) });
  });

  /* ---------- Giriş / çıkış ---------- */

  router.post('/auth/login', (req, res) => {
    const body = req.body || {};
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const lim = loginLimit('login:' + req.ip + ':' + id.toLowerCase());
    if (!lim.allowed) return tooMany(res, lim);

    if (!id || !password) return res.status(400).json({ error: 'E-posta/telefon ve şifreni yaz.' });

    let member;
    if (id.includes('@')) {
      const email = normalizeEmail(id);
      member = email && db.prepare('SELECT id, password_hash, status FROM members WHERE email = ?').get(email);
    } else {
      const tel = normalizePhone(id);
      member = tel && db.prepare('SELECT id, password_hash, status FROM members WHERE tel = ?').get(tel);
    }

    const ok = verifyPassword(password, member ? member.password_hash : DUMMY_HASH);
    if (!member || !ok) return res.status(401).json({ error: 'E-posta/telefon ya da şifre hatalı.' });
    if (member.status === 'iptal') return res.status(403).json({ error: 'Üyeliğin iptal edilmiş. Bilgi için merhaba@eemgym.example adresine yaz.' });

    startSession(res, member.id, body.remember === true);
    res.json({ member: memberView(db, member.id) });
  });

  router.post('/auth/logout', (req, res) => {
    const token = readCookie(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  /* ---------- Şifre sıfırlama ---------- */

  /* Adres kayıtlı olsun olmasın aynı yanıt döner; böylece kimin üye olduğu öğrenilemez.
     Gerçek e-posta servisi bağlanana kadar bağlantı sunucu konsoluna yazılır. */
  router.post('/auth/forgot', (req, res) => {
    const lim = forgotLimit('forgot:' + req.ip);
    if (!lim.allowed) return tooMany(res, lim);

    const raw = req.body && typeof req.body.email === 'string' ? req.body.email.trim() : '';
    if (!EMAIL_RE.test(raw)) return res.status(400).json({ error: 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com', fields: { 'reset-email': 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com' } });

    const member = db.prepare('SELECT id, email FROM members WHERE email = ?').get(normalizeEmail(raw));
    if (member) {
      db.prepare('DELETE FROM password_resets WHERE member_id = ?').run(member.id);
      const token = newToken();
      db.prepare('INSERT INTO password_resets (token_hash, member_id, expires_at) VALUES (?, ?, ?)')
        .run(tokenHash(token), member.id, Date.now() + RESET_TTL_MS);
      log(`[şifre sıfırlama] ${member.email} için bağlantı (5 dk geçerli): ${baseUrl(req)}/sifre-yenile.html?token=${token}`);
    }
    res.json({ ok: true });
  });

  function findReset(token) {
    if (typeof token !== 'string' || !token) return null;
    const row = db.prepare('SELECT token_hash, member_id, expires_at, used_at FROM password_resets WHERE token_hash = ?').get(tokenHash(token));
    if (!row || row.used_at || row.expires_at <= Date.now()) return null;
    return row;
  }

  router.post('/auth/reset/check', (req, res) => {
    res.json({ valid: !!findReset(req.body && req.body.token) });
  });

  router.post('/auth/reset', (req, res) => {
    const body = req.body || {};
    const row = findReset(body.token);
    if (!row) return res.status(400).json({ error: 'Bu bağlantının süresi dolmuş ya da daha önce kullanılmış. Yeni bir bağlantı iste.' });
    const pe = passwordError(body.sifre);
    if (pe) return res.status(400).json({ error: pe, fields: { pass: pe } });

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE members SET password_hash = ? WHERE id = ?').run(hashPassword(body.sifre), row.member_id);
      db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(Date.now(), row.token_hash);
      db.prepare('DELETE FROM sessions WHERE member_id = ?').run(row.member_id); // açık oturumların hepsi kapanır
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    res.json({ ok: true });
  });

  /* ---------- Eğitmen başvurusu, dondurma talepleri (server/forms.js) ---------- */

  registerPublicForms(router, { db, requireAuth, rateLimiter, tooMany });

  /* ---------- Rezervasyon, misafir, bilgi güncelleme, iptal (server/bookings.js) ---------- */

  registerMemberFeatures(router, { db, requireAuth, rateLimiter, tooMany, memberView });

  /* ---------- Üye paneli ---------- */

  router.get('/me', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ member: memberView(db, req.memberId) });
  });

  return router;
}

/* ---------- Üye görünümü: panelin ihtiyaç duyduğu her şey tek yanıtta ---------- */

function memberView(db, id) {
  const m = db.prepare(`
    SELECT m.*, c.district, c.type AS club_type, c.city_id, ci.label AS city_label
    FROM members m
    JOIN clubs c ON c.id = m.club_id
    JOIN cities ci ON ci.id = c.city_id
    WHERE m.id = ?`).get(id);
  if (!m) return null;
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(m.plan_id);
  const types = JSON.parse(plan.types);

  let access;
  if (plan.access === 'home') {
    access = db.prepare(`SELECT c.id, c.district, c.type, ci.label AS city FROM clubs c JOIN cities ci ON ci.id = c.city_id WHERE c.id = ?`).all(m.club_id);
  } else {
    const rows = db.prepare(`
      SELECT c.id, c.district, c.type, ci.label AS city, c.city_id
      FROM clubs c JOIN cities ci ON ci.id = c.city_id
      ORDER BY ci.sort, c.sort`).all();
    access = rows.filter(r => types.includes(r.type) && (plan.access === 'all' || r.city_id === m.city_id))
      .map(({ city_id, ...r }) => r);
  }

  const dates = membershipDates(db, m);

  return {
    ad: m.ad, soyad: m.soyad, email: m.email, tel: m.tel, dogum: m.dogum, kampanya: !!m.kampanya, status: m.status,
    createdAt: m.created_at, commitmentEnd: dates.commitmentEnd.toISOString(),
    cancelRequestedAt: m.cancel_requested_at, cancelDate: dates.cancelDate,
    upgrades: upgradeOptions(db, id),
    plan: { id: plan.id, name: plan.name, price: plan.price, priceText: formatTL(plan.price), rule: plan.rule, img: plan.img },
    club: { id: m.club_id, district: m.district, type: m.club_type, typeLabel: TYPE_LABEL[m.club_type], city: m.city_label },
    access: access.map(a => ({ ...a, typeLabel: TYPE_LABEL[a.type], home: a.id === m.club_id }))
  };
}

/* 179000 kuruş → "₺1.790" */
function formatTL(kurus) {
  const tl = Math.round(kurus / 100);
  return '₺' + String(tl).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

module.exports = { createApi, COOKIE, memberView, formatTL };
