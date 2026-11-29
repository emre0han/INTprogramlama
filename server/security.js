/* Şifre hash'leme, oturum belirteçleri ve basit istek sınırlama.
   Yalnızca Node'un yerleşik crypto modülü kullanılır. */
const crypto = require('node:crypto');

/* ---------- Şifreler: scrypt ---------- */

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length, { N: +N, r: +r, p: +p });
  return crypto.timingSafeEqual(key, expected);
}

/* Kullanıcı bulunamadığında da aynı süreyi harcamak için (e-posta tahminini zorlaştırır). */
const DUMMY_HASH = hashPassword('dummy-password-1');

/* ---------- Belirteçler: istemciye ham hali, veritabanına SHA-256 özeti ---------- */

function newToken() { return crypto.randomBytes(32).toString('base64url'); }
function tokenHash(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }

/* ---------- Basit bellek içi istek sınırlayıcı ---------- */

function rateLimiter({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, windowMs).unref();

  return function hit(key) {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.resetAt <= now) { h = { count: 0, resetAt: now + windowMs }; hits.set(key, h); }
    h.count++;
    return { allowed: h.count <= max, retryAfter: Math.ceil((h.resetAt - now) / 1000) };
  };
}

/* ---------- Çerez okuma ---------- */

function readCookie(req, name) {
  const raw = req.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

module.exports = { hashPassword, verifyPassword, DUMMY_HASH, newToken, tokenHash, rateLimiter, readCookie };
