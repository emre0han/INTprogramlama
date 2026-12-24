/* Eğitmen başvurusu ve üyelik dondurma testleri: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { hashPassword } = require('../server/security');
const { applyFreezes, splitFreeze } = require('../server/forms');

let server, base, db, admin, member, memberId;

async function req(path, { body, cookie, method } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  const set = res.headers.get('set-cookie');
  return { status: res.status, data, cookie: set ? set.split(';')[0] : null };
}
const A = (path, opts = {}) => req('/api/admin' + path, { ...opts, cookie: admin });
const M = (path, opts = {}) => req('/api' + path, { ...opts, cookie: member });

function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function inDays(n) { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + n); }

test.before(async () => {
  db = openDb(':memory:');
  db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)').run('yonetici', hashPassword('AdminSifre1'), new Date().toISOString());
  const app = createApp({ db, log: () => {} });
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
  admin = (await req('/api/admin/login', { body: { username: 'yonetici', password: 'AdminSifre1' } })).cookie;
  const reg = await req('/api/auth/register', { body: {
    paket: 'tum-sehir', kulup: 'ist-kadikoy', ad: 'Ayşe', soyad: 'Yılmaz', email: 'ayse@example.com',
    tel: '05321234567', dogum: '1998-03-15', sifre: 'Guclu1234', kvkk: true, sozlesme: true } });
  member = reg.cookie;
  memberId = db.prepare('SELECT id FROM members').get().id;
});
test.after(() => server.close());

const trainer = {
  adsoyad: 'Can Demir', tel: '0532 765 43 21', email: 'can@example.com', tercih: 'ist-besiktas',
  uzmanlik: ['Pilates', 'Yoga'], deneyim: 4, sertifika: 'Pilates eğitmenliği, X Federasyonu', not: '', kvkk: true
};

test('yeni sayfalar yayınlanıyor', async () => {
  for (const p of ['hakkimizda', 'egitmen-ol', 'kalori-hesaplama', 'vki-hesaplama', 'uyelik-dondurma']) {
    const r = await fetch(base + '/' + p + '.html');
    assert.equal(r.status, 200, p);
  }
});

test('eğitmen başvurusu: doğrulama ve kayıt', async () => {
  const bad = await req('/api/trainer-applications', { body: { ...trainer, adsoyad: 'Can', tercih: 'yok', uzmanlik: ['Uçmak'], deneyim: 80, kvkk: false } });
  assert.equal(bad.status, 400);
  for (const k of ['adsoyad', 'tercih', 'uzmanlik', 'deneyim', 'kvkk']) assert.ok(bad.data.fields[k], k);

  assert.equal((await req('/api/trainer-applications', { body: trainer })).status, 201);
  assert.equal((await req('/api/trainer-applications', { body: { ...trainer, tercih: 'farketmez' } })).status, 201);

  const list = await A('/trainer-applications');
  assert.equal(list.data.applications.length, 2);
  const a = list.data.applications.find(x => x.tercih !== 'Fark etmez');
  assert.equal(a.tercih, 'İstanbul, Beşiktaş');
  assert.equal(a.tel, '05327654321');
  assert.equal((await A('/stats')).data.newApplications, 2);

  assert.equal((await A('/trainer-applications/' + a.id, { method: 'PUT', body: { status: 'gorusulecek' } })).status, 200);
  assert.equal((await A('/trainer-applications?status=gorusulecek')).data.applications.length, 1);
  assert.equal((await A('/trainer-applications/' + a.id, { method: 'DELETE' })).status, 200);
  assert.equal((await req('/api/admin/trainer-applications')).status, 401); // adminsiz okunamaz
});

test('dondurma: giriş gerekir, kurallar sunucuda kontrol edilir', async () => {
  assert.equal((await req('/api/freeze-requests')).status, 401);
  assert.equal((await req('/api/freeze-requests', { body: {} })).status, 401);

  const bad = await M('/freeze-requests', { body: { odeme: 'x', baslangic: iso(inDays(-1)), sure: 3, sebep: 'diger', aciklama: '' } });
  assert.equal(bad.status, 400);
  for (const k of ['odeme', 'baslangic', 'sure', 'aciklama']) assert.ok(bad.data.fields[k], k);

  // aylık: 15 ücretsiz + 90 ücretli = en fazla 105 gün
  const tooLong = await M('/freeze-requests', { body: { odeme: 'aylik', baslangic: iso(inDays(3)), sure: 106, sebep: 'seyahat' } });
  assert.equal(tooLong.status, 400);
  assert.ok(tooLong.data.fields.sure);
});

test('ücretsiz ve ücretli günlerin bölünmesi', () => {
  assert.deepEqual(splitFreeze(10, 15), { free: 10, paid: 0, months: 0, cost: 0 });
  assert.deepEqual(splitFreeze(46, 15), { free: 15, paid: 31, months: 2, cost: 50000 });
});

test('dondurma talebi, iptal, onay ve dönüş', async () => {
  const start = iso(inDays(5));
  const before = new Date((await M('/me')).data.member.commitmentEnd);
  const r = await M('/freeze-requests', { body: { odeme: 'aylik', baslangic: start, sure: 20, sebep: 'seyahat' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.request.freeDays, 15);
  assert.equal(r.data.request.paidDays, 5);
  assert.equal(r.data.request.costText, '₺250');

  // aynı anda ikinci talep olmaz
  assert.equal((await M('/freeze-requests', { body: { odeme: 'aylik', baslangic: start, sure: 7, sebep: 'seyahat' } })).status, 409);

  // üye bekleyen talebini iptal eder, sonra yeniden açar
  assert.equal((await M('/freeze-requests/' + r.data.request.id + '/cancel', { body: {} })).status, 200);
  assert.equal((await M('/freeze-requests')).data.open, null);
  const again = await M('/freeze-requests', { body: { odeme: 'aylik', baslangic: start, sure: 20, sebep: 'seyahat' } });
  assert.equal(again.status, 201);
  const id = again.data.request.id;
  assert.equal(again.data.request.freeDays, 15); // iptal edilen talep hakkı tüketmez

  assert.equal((await A('/stats')).data.pendingFreezes, 1);
  const list = await A('/freeze-requests');
  assert.equal(list.data.requests[0].member.name, 'Ayşe Yılmaz');

  assert.equal((await A('/freeze-requests/' + id + '/approve', { body: {} })).status, 200);
  assert.equal((await A('/freeze-requests/' + id + '/approve', { body: {} })).status, 409); // tekrar onaylanmaz
  assert.equal((await M('/freeze-requests/' + id + '/cancel', { body: {} })).status, 409); // onaylı talep iptal edilemez

  // sözleşme madde 7: taahhüt, onaylanan 20 gün kadar uzar (iptal edilen talep sayılmaz)
  before.setDate(before.getDate() + 20);
  assert.equal((await M('/me')).data.member.commitmentEnd, before.toISOString());

  const status = () => db.prepare('SELECT status FROM members WHERE id = ?').get(memberId).status;
  assert.equal(status(), 'aktif'); // başlangıç günü henüz gelmedi

  applyFreezes(db, inDays(5));
  assert.equal(status(), 'dondurulmus');
  assert.equal((await M('/freeze-requests')).data.open.phase, 'dondu');
  assert.equal((await M('/me')).status, 200); // dondurulmuş üye giriş yapabilir

  applyFreezes(db, inDays(25));
  assert.equal(status(), 'aktif');
  const after = await M('/freeze-requests');
  assert.equal(after.data.open, null);
  assert.equal(after.data.usedFreeDays, start.slice(0, 4) === String(new Date().getFullYear()) ? 15 : 0);
});

test('reddedilen talep ve admin notu', async () => {
  const r = await M('/freeze-requests', { body: { odeme: 'pesin', baslangic: iso(inDays(40)), sure: 7, sebep: 'diger', aciklama: 'Askerlik' } });
  assert.equal(r.status, 201);
  assert.equal((await A('/freeze-requests/' + r.data.request.id + '/reject', { body: { note: 'Belge getir' } })).status, 200);
  const mine = (await M('/freeze-requests')).data.requests[0];
  assert.equal(mine.status, 'reddedildi');
  assert.equal(mine.adminNote, 'Belge getir');
});
