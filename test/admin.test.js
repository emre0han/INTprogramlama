/* Admin API testleri: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { hashPassword } = require('../server/security');

let server, base, db, admin, memberId;

test.before(async () => {
  db = openDb(':memory:');
  db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)').run('yonetici', hashPassword('AdminSifre1'), new Date().toISOString());
  const app = createApp({ db, log: () => {} });
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

async function req(path, { body, cookie, method } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  const set = res.headers.get('set-cookie');
  return { status: res.status, data, cookie: set ? set.split(';')[0] : null, setCookie: set };
}
const A = (path, opts = {}) => req('/api/admin' + path, { ...opts, cookie: admin });

const signup = {
  paket: 'tum-sehir', kulup: 'ist-kadikoy', ad: 'Ayşe', soyad: 'Yılmaz', email: 'ayse@example.com',
  tel: '05321234567', dogum: '1998-03-15', sifre: 'Guclu1234', kvkk: true, sozlesme: true
};

test('admin uç noktaları oturumsuz 401, üye oturumu da yetmez', async () => {
  assert.equal((await req('/api/admin/stats')).status, 401);
  const reg = await req('/api/auth/register', { body: signup });
  assert.equal(reg.status, 201);
  memberId = db.prepare('SELECT id FROM members WHERE email = ?').get('ayse@example.com').id;
  assert.equal((await req('/api/admin/members', { cookie: reg.cookie })).status, 401);
});

test('admin girişi: yanlış şifre 401, doğru şifre çerez verir', async () => {
  assert.equal((await req('/api/admin/login', { body: { username: 'yonetici', password: 'yanlis1234' } })).status, 401);
  const r = await req('/api/admin/login', { body: { username: 'YONETICI', password: 'AdminSifre1' } });
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /SameSite=Strict/i);
  admin = r.cookie;
  assert.equal((await A('/me')).data.admin.username, 'yonetici');
});

test('özet sayıları ve aylık gelir', async () => {
  const r = await A('/stats');
  assert.equal(r.status, 200);
  assert.equal(r.data.total, 1);
  assert.equal(r.data.byStatus.aktif, 1);
  assert.equal(r.data.monthlyRevenueText, '₺1.790');
});

test('üye arama ve filtre', async () => {
  assert.equal((await A('/members?q=ayşe')).data.total, 1);
  assert.equal((await A('/members?q=0532')).data.total, 1);
  assert.equal((await A('/members?q=yok')).data.total, 0);
  assert.equal((await A('/members?status=iptal')).data.total, 0);
  assert.equal((await A('/members?city=istanbul&plan=tum-sehir')).data.total, 1);
  assert.equal((await A('/members?q=%25')).data.total, 0); // LIKE joker karakteri kaçışlı
});

test('üye düzenleme: doğrulama, paket-kulüp uyumu, kaydetme', async () => {
  const cur = (await A('/members/' + memberId)).data.member;
  const base = { ad: cur.ad, soyad: cur.soyad, email: cur.email, tel: cur.tel, dogum: cur.dogum, paket: cur.paket, kulup: cur.kulup, status: 'aktif', kampanya: false, note: '' };

  const bad = await A('/members/' + memberId, { method: 'PUT', body: { ...base, paket: 'tek-kulup', kulup: 'ist-besiktas', email: 'x' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.data.fields.kulup && bad.data.fields.email);

  const ok = await A('/members/' + memberId, { method: 'PUT', body: { ...base, paket: 'plus', kulup: 'ist-besiktas', status: 'dondurulmus', note: 'Ameliyat' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.member.plan.name, 'Plus');
  assert.equal(ok.data.member.status, 'dondurulmus');
  assert.equal(ok.data.member.note, 'Ameliyat');
});

test('iptal edilen üye giriş yapamaz ve oturumu kapanır', async () => {
  const login = await req('/api/auth/login', { body: { id: 'ayse@example.com', password: 'Guclu1234' } });
  assert.equal(login.status, 200);
  const cur = (await A('/members/' + memberId)).data.member;
  const r = await A('/members/' + memberId, { method: 'PUT', body: { ad: cur.ad, soyad: cur.soyad, email: cur.email, tel: cur.tel, dogum: cur.dogum, paket: cur.paket, kulup: cur.kulup, status: 'iptal', kampanya: false, note: '' } });
  assert.equal(r.status, 200);
  assert.equal((await req('/api/me', { cookie: login.cookie })).status, 401);
  assert.equal((await req('/api/auth/login', { body: { id: 'ayse@example.com', password: 'Guclu1234' } })).status, 403);
});

test('paket fiyatı değişince herkese açık katalogda görünür', async () => {
  const p = (await A('/catalog')).data.plans.find(x => x.id === 'tum-sehir');
  const body = { name: p.name, price: 1899.5, tagline: p.tagline, features: [...p.features, ''], rule: p.rule, img: p.img, types: p.types, access: p.access };
  assert.equal((await A('/plans/tum-sehir', { method: 'PUT', body: { ...body, price: -5, img: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await A('/plans/tum-sehir', { method: 'PUT', body })).status, 200);
  const pub = (await req('/api/catalog')).data.plans.find(x => x.id === 'tum-sehir');
  assert.equal(pub.priceText, '₺1.900'); // 1899,50 TL yuvarlanarak gösterilir
  assert.equal(pub.price, 189950);
  assert.equal(pub.features.length, p.features.length); // boş satır atıldı
});

test('kuruşlu fiyat kabul edilir, üç ondalık reddedilir', async () => {
  const p = (await A('/catalog')).data.plans.find(x => x.id === 'tek-kulup');
  for (const price of [19.99, 8.2, 1149.99]) {
    assert.equal((await A('/plans/tek-kulup', { method: 'PUT', body: { ...p, price } })).status, 200, String(price));
    assert.equal(db.prepare("SELECT price FROM plans WHERE id = 'tek-kulup'").get().price, Math.round(price * 100));
  }
  assert.equal((await A('/plans/tek-kulup', { method: 'PUT', body: { ...p, price: 19.999 } })).status, 400);
  assert.equal((await A('/plans/tek-kulup', { method: 'PUT', body: p })).status, 200);
});

test('üyesi olan türü paketten çıkarmak engellenir', async () => {
  // Ayşe artık Plus paketinde ve ana kulübü Beşiktaş (plus türü)
  const p = (await A('/catalog')).data.plans.find(x => x.id === 'plus');
  const r = await A('/plans/plus', { method: 'PUT', body: { ...p, types: ['kulup', 'demir'] } });
  assert.equal(r.status, 409);
});

test('şehir ve kulüp ekle, düzenle, sil', async () => {
  const city = await A('/cities', { body: { label: 'Eskişehir' } });
  assert.equal(city.status, 201);
  assert.equal(city.data.id, 'eskisehir');
  assert.equal((await A('/cities', { body: { label: 'Eskişehir' } })).status, 409);

  assert.equal((await A('/cities/eskisehir', { method: 'PUT', body: { label: 'Ankara' } })).status, 409); // başka şehrin adı
  assert.equal((await A('/cities/eskisehir', { method: 'PUT', body: { label: 'Eskişehir' } })).status, 200); // kendi adı
  assert.equal((await A('/cities/yok', { method: 'PUT', body: { label: 'Bursa' } })).status, 404);

  const club = await A('/clubs', { body: { city_id: 'eskisehir', district: 'Odunpazarı', type: 'studyo' } });
  assert.equal(club.status, 201);
  assert.equal(club.data.id, 'esk-odunpazari');

  const pub = (await req('/api/catalog')).data.cities.find(c => c.id === 'eskisehir');
  assert.equal(pub.clubs[0].district, 'Odunpazarı');

  assert.equal((await A('/cities/eskisehir', { method: 'DELETE' })).status, 409); // içinde kulüp var
  assert.equal((await A('/clubs/esk-odunpazari', { method: 'PUT', body: { city_id: 'eskisehir', district: 'Odunpazarı Merkez', type: 'kulup' } })).status, 200);
  assert.equal((await A('/clubs/esk-odunpazari', { method: 'DELETE' })).status, 200);
  assert.equal((await A('/cities/eskisehir', { method: 'DELETE' })).status, 200);
});

test('üyesi olan kulüp silinemez, türü üyenin paketine aykırı değiştirilemez', async () => {
  assert.equal((await A('/clubs/ist-besiktas', { method: 'DELETE' })).status, 409);
  // Tek Kulüp paketli bir üye ekleyip kulübünü "plus" türüne çevirmeyi dene
  const reg = await req('/api/auth/register', { body: { ...signup, paket: 'tek-kulup', kulup: 'ist-sisli', email: 'b@example.com', tel: '05321234568' } });
  assert.equal(reg.status, 201);
  const r = await A('/clubs/ist-sisli', { method: 'PUT', body: { city_id: 'istanbul', district: 'Şişli', type: 'plus' } });
  assert.equal(r.status, 409);
});

test('üye silme', async () => {
  assert.equal((await A('/members/' + memberId, { method: 'DELETE' })).status, 200);
  assert.equal((await A('/members/' + memberId)).status, 404);
});

test('admin şifre değiştirme ve çıkış', async () => {
  assert.equal((await A('/password', { body: { current: 'yanlis', next: 'YeniAdmin22' } })).status, 400);
  assert.equal((await A('/password', { body: { current: 'AdminSifre1', next: 'kisa' } })).status, 400);
  assert.equal((await A('/password', { body: { current: 'AdminSifre1', next: 'YeniAdmin22' } })).status, 200);
  assert.equal((await A('/me')).status, 200); // mevcut oturum açık kalır
  await A('/logout', { body: {} });
  assert.equal((await A('/me')).status, 401);
  assert.equal((await req('/api/admin/login', { body: { username: 'yonetici', password: 'YeniAdmin22' } })).status, 200);
});

test('başka siteden gelen DELETE reddedilir', async () => {
  const r = await fetch(base + '/api/admin/clubs/ist-kadikoy', { method: 'DELETE', headers: { Origin: 'https://kotu.example', Cookie: admin } });
  assert.equal(r.status, 403);
});
