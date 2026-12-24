/* Sunucu tarafı doğrulama. Kurallar js/auth.js'teki tarayıcı kontrolleriyle aynıdır;
   tarayıcıya güvenilmez, her istek burada yeniden kontrol edilir. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_RE = /^[\p{L}\s'-]+$/u;
const MIN_AGE = 16;
const MAX_AGE = 100;

function str(v) { return typeof v === 'string' ? v.trim() : ''; }

/* "0532 123 45 67", "+90 532…", "532…" → "05321234567"; geçersizse null. */
function normalizePhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('90') && d.length === 12) d = '0' + d.slice(2);
  if (d.length === 10 && d.startsWith('5')) d = '0' + d;
  return /^05\d{9}$/.test(d) ? d : null;
}

function normalizeEmail(v) {
  const e = str(v).toLowerCase();
  return EMAIL_RE.test(e) && e.length <= 254 ? e : null;
}

function passwordError(p) {
  if (typeof p !== 'string' || p.length < 8) return 'Şifre en az 8 karakter olmalı.';
  if (p.length > 128) return 'Şifre en fazla 128 karakter olabilir.';
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(p) || !/\d/.test(p)) return 'Şifrede en az bir harf ve bir rakam olmalı.';
  return null;
}

function nameError(v, label) {
  if (!v) return label + ' yaz.';
  if (!NAME_RE.test(v)) return 'Yalnızca harf kullanabilirsin.';
  if (v.length < 2) return 'En az 2 harf yaz.';
  if (v.length > 20) return 'En fazla 20 karakter yazabilirsin.';
  return null;
}

/* YYYY-MM-DD; 16–100 yaş aralığı. "today" testler için dışarıdan verilebilir. */
function birthError(iso, today = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(iso));
  if (!m) return 'Doğum tarihini yaz ya da takvimden seç.';
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return 'Bu tarih takvimde yok; gün ve ayı kontrol et.';
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (dt > t) return 'Doğum tarihi bugünden sonra olamaz.';
  if (dt > new Date(t.getFullYear() - MIN_AGE, t.getMonth(), t.getDate())) return MIN_AGE + ' yaşını doldurmadan üyelik başlatılamıyor.';
  if (dt < new Date(t.getFullYear() - MAX_AGE, 0, 1)) return 'Geçerli bir doğum tarihi yaz.';
  return null;
}

/* Kayıt formu. Dönen değer: { errors } ya da { value }. Hata anahtarları formdaki input id'leriyle aynıdır. */
function validateSignup(body, db) {
  body = body || {};
  const errors = {};
  const ad = str(body.ad), soyad = str(body.soyad);
  const e1 = nameError(ad, 'Adını'); if (e1) errors.ad = e1;
  const e2 = nameError(soyad, 'Soyadını'); if (e2) errors.soyad = e2;

  const email = normalizeEmail(body.email);
  if (!email) errors.email = str(body.email) ? 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com' : 'E-posta adresini yaz.';

  const tel = normalizePhone(body.tel);
  if (!tel) errors.tel = str(body.tel) ? 'Numara 05 ile başlamalı ve 11 hane olmalı.' : 'Cep telefonunu yaz.';

  const dogum = str(body.dogum);
  const e3 = birthError(dogum); if (e3) errors.bday = e3;

  const e4 = passwordError(body.sifre); if (e4) errors.pass = e4;

  if (body.kvkk !== true) errors.kvkk = 'Devam etmek için KVKK aydınlatma metnini okuduğunu onayla.';
  if (body.sozlesme !== true) errors.sozlesme = 'Devam etmek için üyelik sözleşmesini kabul et.';

  const plan = db.prepare('SELECT id, types FROM plans WHERE id = ?').get(str(body.paket));
  const club = db.prepare('SELECT id, type FROM clubs WHERE id = ?').get(str(body.kulup));
  if (!plan) errors.paket = 'Bir paket seç.';
  if (!club) errors.club = 'Bir kulüp seç.';
  else if (plan && !JSON.parse(plan.types).includes(club.type)) {
    errors.club = 'Bu kulüp seçtiğin pakete dahil değil; başka bir kulüp ya da Plus paketini seç.';
  }

  if (Object.keys(errors).length) return { errors };
  return { value: { ad, soyad, email, tel, dogum, sifre: body.sifre, paket: plan.id, kulup: club.id, kampanya: body.kampanya === true } };
}

/* ---------- Admin formları ---------- */

const STATUSES = ['aktif', 'dondurulmus', 'iptal'];
const CLUB_TYPES = ['kulup', 'studyo', 'demir', 'plus'];
const ACCESS = ['home', 'city', 'all'];

function lenError(v, label, min, max) {
  if (v.length < min) return min === 1 ? label + ' boş olamaz.' : label + ' en az ' + min + ' karakter olmalı.';
  if (v.length > max) return label + ' en fazla ' + max + ' karakter olabilir.';
  return null;
}

/* Admin üye düzenleme: şifre ve onaylar hariç tüm alanlar. */
function validateMemberEdit(body, db) {
  body = body || {};
  const errors = {};
  const ad = str(body.ad), soyad = str(body.soyad);
  const e1 = nameError(ad, 'Ad'); if (e1) errors.ad = e1;
  const e2 = nameError(soyad, 'Soyad'); if (e2) errors.soyad = e2;
  const email = normalizeEmail(body.email);
  if (!email) errors.email = 'Geçerli bir e-posta adresi yaz.';
  const tel = normalizePhone(body.tel);
  if (!tel) errors.tel = 'Numara 05 ile başlamalı ve 11 hane olmalı.';
  const dogum = str(body.dogum);
  const e3 = birthError(dogum); if (e3) errors.dogum = e3;
  const status = str(body.status);
  if (!STATUSES.includes(status)) errors.status = 'Geçerli bir durum seç.';
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > 500) errors.note = 'Not en fazla 500 karakter olabilir.';

  const plan = db.prepare('SELECT id, types FROM plans WHERE id = ?').get(str(body.paket));
  const club = db.prepare('SELECT id, type FROM clubs WHERE id = ?').get(str(body.kulup));
  if (!plan) errors.paket = 'Bir paket seç.';
  if (!club) errors.kulup = 'Bir kulüp seç.';
  else if (plan && !JSON.parse(plan.types).includes(club.type)) errors.kulup = 'Bu kulüp seçilen pakete dahil değil.';

  if (Object.keys(errors).length) return { errors };
  return { value: { ad, soyad, email, tel, dogum, status, note, paket: plan.id, kulup: club.id, kampanya: body.kampanya === true } };
}

/* Paket düzenleme. Fiyat TL olarak gelir, kuruş olarak döner. */
function validatePlan(body) {
  body = body || {};
  const errors = {};
  const name = str(body.name);
  const e1 = lenError(name, 'Paket adı', 1, 40); if (e1) errors.name = e1;

  const priceTl = Number(body.price);
  if (!Number.isFinite(priceTl) || priceTl < 0 || priceTl > 1000000) errors.price = 'Fiyatı 0 ile 1.000.000 TL arasında bir sayı olarak yaz.';
  else if (Math.abs(Math.round(priceTl * 100) - priceTl * 100) > 1e-6) // 19.99 * 100 = 1998.9999… olduğu için birebir eşitlik aranmaz
    errors.price = 'Fiyatta en fazla iki ondalık basamak olabilir.';

  const tagline = str(body.tagline);
  const e2 = lenError(tagline, 'Kısa açıklama', 1, 120); if (e2) errors.tagline = e2;
  const rule = str(body.rule);
  const e3 = lenError(rule, 'Kulüp kuralı', 1, 400); if (e3) errors.rule = e3;

  const features = Array.isArray(body.features) ? body.features.map(str).filter(Boolean) : [];
  if (!features.length) errors.features = 'En az bir özellik yaz.';
  else if (features.length > 8) errors.features = 'En fazla 8 özellik olabilir.';
  else if (features.some(f => f.length > 120)) errors.features = 'Her özellik en fazla 120 karakter olabilir.';

  const img = str(body.img);
  if (!/^https:\/\/[^\s"'<>]+$/.test(img) || img.length > 500) errors.img = 'Görsel adresi https:// ile başlamalı.';

  const types = Array.isArray(body.types) ? CLUB_TYPES.filter(t => body.types.includes(t)) : [];
  if (!types.length) errors.types = 'En az bir kulüp türü seç.';
  const access = str(body.access);
  if (!ACCESS.includes(access)) errors.access = 'Geçerli bir erişim kuralı seç.';

  if (Object.keys(errors).length) return { errors };
  return { value: { name, price: Math.round(priceTl * 100), tagline, rule, features, img, types, access } };
}

function validateCity(body) {
  const label = str(body && body.label);
  const e = lenError(label, 'Şehir adı', 2, 40) || (!NAME_RE.test(label) ? 'Şehir adında yalnızca harf olabilir.' : null);
  return e ? { errors: { label: e } } : { value: { label } };
}

function validateClub(body, db) {
  body = body || {};
  const errors = {};
  const district = str(body.district);
  const e = lenError(district, 'Semt / salon adı', 2, 60); if (e) errors.district = e;
  const type = str(body.type);
  if (!CLUB_TYPES.includes(type)) errors.type = 'Geçerli bir kulüp türü seç.';
  const city = db.prepare('SELECT id FROM cities WHERE id = ?').get(str(body.city_id));
  if (!city) errors.city_id = 'Bir şehir seç.';
  if (Object.keys(errors).length) return { errors };
  return { value: { district, type, city_id: city.id, assumed: body.assumed === true } };
}

/* "İstasyon Caddesi" → "istasyon-caddesi" */
function slugify(v) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u' };
  return String(v).toLocaleLowerCase('tr-TR')
    .replace(/[çğıiöşü]/g, ch => map[ch])
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x';
}

module.exports = {
  normalizePhone, normalizeEmail, passwordError, birthError, validateSignup, EMAIL_RE,
  validateMemberEdit, validatePlan, validateCity, validateClub, slugify, STATUSES, CLUB_TYPES
};
