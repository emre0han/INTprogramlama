/* API uçtan uca testleri: npm test
   Her çalıştırmada bellek içi (:memory:) temiz bir veritabanı kullanılır. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');

let server, base;
const logs = [];

test.before(async () => {
  const app = createApp({ db: openDb(':memory:'), log: m => logs.push(m) });
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

async function req(path, { body, cookie, method } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  const set = res.headers.get('set-cookie');
  return { status: res.status, data, cookie: set ? set.split(';')[0] : null, setCookie: set };
}

const member = {
  paket: 'tum-sehir', kulup: 'ist-kadikoy', ad: 'Ayşe', soyad: 'Yılmaz',
  email: 'Ayse@Example.com', tel: '0532 123 45 67', dogum: '1998-03-15',
  sifre: 'Guclu1234', kvkk: true, sozlesme: true, kampanya: false
};

test('katalog paketleri ve kulüpleri döner', async () => {
  const r = await req('/api/catalog');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.plans.map(p => p.id), ['tek-kulup', 'tum-sehir', 'plus']);
  assert.equal(r.data.plans[1].priceText, '₺1.790');
  assert.equal(r.data.cities.length, 4);
  assert.equal(r.data.cities[0].clubs[0].id, 'ist-kadikoy');
});

test('kayıt: hatalı alanlar alan bazında reddedilir', async () => {
  const r = await req('/api/auth/register', { body: { ...member, email: 'x', tel: '123', dogum: '2020-01-01', sifre: 'kisa', kvkk: false } });
  assert.equal(r.status, 400);
  assert.ok(r.data.fields.email && r.data.fields.tel && r.data.fields.bday && r.data.fields.pass && r.data.fields.kvkk);
});

test('kayıt: pakete dahil olmayan kulüp reddedilir', async () => {
  const r = await req('/api/auth/register', { body: { ...member, paket: 'tek-kulup', kulup: 'ist-besiktas' } });
  assert.equal(r.status, 400);
  assert.ok(r.data.fields.club);
});

let sessionCookie;
test('kayıt başarılı, oturum açılır, şifre yanıtta yok', async () => {
  const r = await req('/api/auth/register', { body: member });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.match(r.setCookie, /HttpOnly/i);
  assert.equal(r.data.member.email, 'ayse@example.com');
  assert.equal(r.data.member.tel, '05321234567');
  assert.equal(JSON.stringify(r.data).includes('Guclu1234'), false);
  assert.equal(JSON.stringify(r.data).includes('password'), false);
  sessionCookie = r.cookie;
});

test('aynı e-posta / telefonla ikinci kayıt 409', async () => {
  const r = await req('/api/auth/register', { body: { ...member, email: 'AYSE@example.com' } });
  assert.equal(r.status, 409);
  assert.ok(r.data.fields.email && r.data.fields.tel);
});

test('/me: oturumla üye bilgisi ve girilebilen salonlar', async () => {
  const r = await req('/api/me', { cookie: sessionCookie });
  assert.equal(r.status, 200);
  const m = r.data.member;
  assert.equal(m.plan.name, 'Tüm Şehir');
  assert.equal(m.club.city, 'İstanbul');
  // Tüm Şehir: İstanbul'daki Plus olmayan 6 salon
  assert.equal(m.access.length, 6);
  assert.ok(m.access.every(a => a.city === 'İstanbul' && a.type !== 'plus'));
  assert.equal(m.access.filter(a => a.home).length, 1);
});

test('/me: oturumsuz 401', async () => {
  assert.equal((await req('/api/me')).status, 401);
});

test('giriş: yanlış şifre 401, e-posta ve telefonla doğru şifre 200', async () => {
  assert.equal((await req('/api/auth/login', { body: { id: 'ayse@example.com', password: 'yanlis1234' } })).status, 401);
  assert.equal((await req('/api/auth/login', { body: { id: 'yok@example.com', password: 'Guclu1234' } })).status, 401);
  const byEmail = await req('/api/auth/login', { body: { id: 'AYSE@example.com', password: 'Guclu1234' } });
  assert.equal(byEmail.status, 200);
  assert.doesNotMatch(byEmail.setCookie, /Max-Age/i); // "beni hatırla" yok → tarayıcı oturumu
  const byTel = await req('/api/auth/login', { body: { id: '+90 532 123 45 67', password: 'Guclu1234', remember: true } });
  assert.equal(byTel.status, 200);
  assert.match(byTel.setCookie, /Max-Age/i);
});

test('çıkış oturumu sonlandırır', async () => {
  const login = await req('/api/auth/login', { body: { id: 'ayse@example.com', password: 'Guclu1234' } });
  assert.equal((await req('/api/me', { cookie: login.cookie })).status, 200);
  await req('/api/auth/logout', { body: {}, cookie: login.cookie });
  assert.equal((await req('/api/me', { cookie: login.cookie })).status, 401);
});

test('şifre sıfırlama: bağlantı konsola yazılır, yeni şifre çalışır, eski oturumlar kapanır', async () => {
  const unknown = await req('/api/auth/forgot', { body: { email: 'kimse@example.com' } });
  assert.equal(unknown.status, 200); // kayıtlı olmayan adres de aynı yanıtı alır
  assert.equal(logs.length, 0);

  const r = await req('/api/auth/forgot', { body: { email: 'ayse@example.com' } });
  assert.equal(r.status, 200);
  const token = /token=([\w-]+)/.exec(logs.at(-1))[1];

  assert.equal((await req('/api/auth/reset/check', { body: { token } })).data.valid, true);
  assert.equal((await req('/api/auth/reset', { body: { token, sifre: 'zayif' } })).status, 400);
  assert.equal((await req('/api/auth/reset', { body: { token, sifre: 'YeniSifre99' } })).status, 200);

  assert.equal((await req('/api/me', { cookie: sessionCookie })).status, 401);
  assert.equal((await req('/api/auth/reset', { body: { token, sifre: 'BaskaSifre99' } })).status, 400); // tek kullanımlık
  assert.equal((await req('/api/auth/login', { body: { id: 'ayse@example.com', password: 'Guclu1234' } })).status, 401);
  assert.equal((await req('/api/auth/login', { body: { id: 'ayse@example.com', password: 'YeniSifre99' } })).status, 200);
});

test('JSON olmayan POST ve yabancı kaynak reddedilir', async () => {
  const form = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'id=a&password=b' });
  assert.equal(form.status, 415);
  const cross = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://kotu.example' }, body: '{}' });
  assert.equal(cross.status, 403);
});

test('sayfalar sunulur, sunucu dosyaları sunulmaz', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/uye-paneli.html')).status, 200);
  assert.equal((await fetch(base + '/js/auth.js')).status, 200);
  for (const p of ['/package.json', '/server/api.js', '/data/eemgym.db', '/README.md']) {
    assert.equal((await fetch(base + p)).status, 404, p);
  }
});
