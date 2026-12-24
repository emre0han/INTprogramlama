/* Ders rezervasyonu, misafir, bilgi güncelleme ve iptal testleri: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { hashPassword } = require('../server/security');
const { applyCancellations, trTime } = require('../server/bookings');
const { applyFreezes } = require('../server/forms');
const { seedClasses } = require('../server/seed-classes');

const HOUR = 3600000;
let server, base, db, admin, tek, sehir, plus;

async function req(path, { body, cookie, method } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + '/api' + path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  return { status: res.status, data: await res.json().catch(() => null), cookie: set ? set.split(';')[0] : null };
}
let n = 0;
async function join(paket, kulup) {
  n++;
  const r = await req('/auth/register', { body: { paket, kulup, ad: 'Ayşe', soyad: 'Yılmaz', email: 'uye' + n + '@example.com', tel: '0532123450' + n, dogum: '1998-03-15', sifre: 'Guclu1234', kvkk: true, sozlesme: true } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return { cookie: r.cookie, id: db.prepare('SELECT id FROM members WHERE email = ?').get('uye' + n + '@example.com').id };
}
/* Şu andan "hours" saat sonrasına ders ekler. */
function addClass(hours, { kind = 'grup', club = 'ist-kadikoy', capacity = 10 } = {}) {
  return Number(db.prepare("INSERT INTO classes (kind, title, club_id, starts_at, duration, capacity) VALUES (?, 'Ders', ?, ?, 50, ?)")
    .run(kind, club, trTime(Date.now() + hours * HOUR), capacity).lastInsertRowid);
}
const book = (m, classId) => req('/reservations', { cookie: m.cookie, body: { classId } });

test.before(async () => {
  db = openDb(':memory:');
  db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)').run('yonetici', hashPassword('AdminSifre1'), '');
  const app = createApp({ db, log: () => {} });
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
  admin = (await req('/admin/login', { body: { username: 'yonetici', password: 'AdminSifre1' } })).cookie;
  tek = await join('tek-kulup', 'ist-kadikoy');
  sehir = await join('tum-sehir', 'ist-kadikoy');
  plus = await join('plus', 'ist-kadikoy');
});
test.after(() => server.close());

test('rezervasyon: oturum gerekir, ayırtma, tekrar, kontenjan ve iptal', async () => {
  const id = addClass(24, { capacity: 1 });
  assert.equal((await req('/reservations', { body: { classId: id } })).status, 401);
  assert.equal((await book(tek, 999999)).status, 404);
  const r = await book(tek, id);
  assert.equal(r.status, 201);
  assert.equal((await book(tek, id)).status, 409);          // aynı ders
  assert.equal((await book(sehir, id)).status, 409);        // dolu
  assert.equal((await req('/reservations/' + r.data.id, { cookie: sehir.cookie, method: 'DELETE' })).status, 404); // başkasınınki
  const mine = (await req('/classes', { cookie: tek.cookie })).data.classes.find(c => c.id === id);
  assert.equal(mine.reservationId, r.data.id);
  assert.equal(mine.left, 0);
  assert.equal((await req('/reservations/' + r.data.id, { cookie: tek.cookie, method: 'DELETE' })).status, 200);
  assert.equal((await book(sehir, id)).status, 201);
});

test('rezervasyon 48 saat, öncelikli Stüdyo dersinde 72 saat önce açılır; son 2 saatte iptal edilmez', async () => {
  assert.equal((await book(sehir, addClass(60))).status, 409);
  const studyo = db.prepare("SELECT id FROM clubs WHERE type = 'studyo' AND city_id = 'istanbul'").get().id;
  assert.equal((await book(sehir, addClass(60, { club: studyo }))).status, 201);
  assert.equal((await book(sehir, addClass(80, { club: studyo }))).status, 409);
  assert.equal((await book(sehir, addClass(-1))).status, 409);
  const r = await book(sehir, addClass(1));
  assert.equal(r.status, 201);
  assert.equal((await req('/reservations/' + r.data.id, { cookie: sehir.cookie, method: 'DELETE' })).status, 409);
});

test('paket kuralları: kulüp erişimi, açık hava ve ayda iki antrenör seansı', async () => {
  assert.equal((await book(tek, addClass(20, { club: 'ist-sisli' }))).status, 403);
  assert.equal((await book(tek, addClass(20, { kind: 'acikhava' }))).status, 403);
  assert.equal((await book(sehir, addClass(20, { kind: 'acikhava' }))).status, 201);
  assert.equal((await book(sehir, addClass(20, { kind: 'antrenor' }))).status, 403);
  for (const beklenen of [201, 201, 409]) assert.equal((await book(plus, addClass(3, { kind: 'antrenor' }))).status, beklenen);
});

test('dondurma başlayınca o dönemdeki rezervasyon silinir', async () => {
  const m = await join('tum-sehir', 'ist-kadikoy');
  const id = addClass(30);
  assert.equal((await book(m, id)).status, 201);
  const today = new Date();
  const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  const f = await req('/freeze-requests', { cookie: m.cookie, body: { odeme: 'aylik', baslangic: iso, sure: 10, sebep: 'seyahat' } });
  assert.equal(f.status, 201);
  db.prepare("UPDATE freeze_requests SET status = 'onaylandi' WHERE id = ?").run(f.data.request.id);
  applyFreezes(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reservations WHERE member_id = ?').get(m.id).n, 0);
  assert.equal((await book(m, id)).status, 409);
});

test('misafir: doğrulama, Plus ilk misafir ücretsiz, silme', async () => {
  const date = trTime(Date.now()).slice(0, 10);
  const g = { name: 'Can Demir', clubId: 'ist-kadikoy', date };
  const bad = await req('/guests', { cookie: tek.cookie, body: { name: 'Can', clubId: 'ist-sisli', date: '2020-01-01' } });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.data.fields).sort(), ['g-club', 'g-date', 'g-name']);
  assert.equal((await req('/guests', { cookie: tek.cookie, body: g })).data.fee, 300);
  const first = await req('/guests', { cookie: plus.cookie, body: g });
  assert.equal(first.data.fee, 0);
  assert.equal((await req('/guests', { cookie: plus.cookie, body: g })).data.fee, 300);
  assert.equal((await req('/admin/guests', { cookie: admin })).data.guests.length, 3);
  assert.equal((await req('/guests/' + first.data.id, { cookie: tek.cookie, method: 'DELETE' })).status, 404);
  assert.equal((await req('/guests/' + first.data.id, { cookie: plus.cookie, method: 'DELETE' })).status, 200);
});

test('üye bilgilerini şifresiyle günceller', async () => {
  const v = { email: 'yeni@example.com', tel: '0533 111 22 33', kampanya: true };
  const put = body => req('/me', { cookie: tek.cookie, method: 'PUT', body });
  assert.ok((await put({ ...v, sifre: 'yanlis123' })).data.fields['u-pass']);
  assert.equal((await put({ ...v, email: 'uye2@example.com', sifre: 'Guclu1234' })).status, 409);
  const ok = await put({ ...v, sifre: 'Guclu1234' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.member.tel, '05331112233');
  assert.equal((await req('/auth/login', { body: { id: 'yeni@example.com', password: 'Guclu1234' } })).status, 200);
});

test('üyelik iptali: taahhüt bitince ya da 30 gün sonra uygulanır, geri alınabilir', async () => {
  const m = await join('tum-sehir', 'ist-kadikoy');
  const c = (method) => req('/me/cancellation', { cookie: m.cookie, method, body: method === 'POST' ? {} : undefined });
  const r = await c('POST');
  assert.equal(r.status, 201);
  assert.ok(new Date(r.data.member.cancelDate) - Date.now() > 360 * 24 * HOUR); // taahhüt sonu
  assert.equal((await c('POST')).status, 409);
  assert.equal((await c('DELETE')).data.member.cancelRequestedAt, null);
  assert.equal((await c('DELETE')).status, 404);

  // taahhüdü dolmuş üye: 30 gün sonra
  db.prepare("UPDATE members SET created_at = '2024-01-01T10:00:00.000Z' WHERE id = ?").run(m.id);
  await c('POST');
  const status = () => db.prepare('SELECT status FROM members WHERE id = ?').get(m.id).status;
  applyCancellations(db, new Date(Date.now() + 28 * 24 * HOUR));
  assert.equal(status(), 'aktif');
  applyCancellations(db, new Date(Date.now() + 31 * 24 * HOUR));
  assert.equal(status(), 'iptal');
  assert.equal((await req('/me', { cookie: m.cookie })).status, 401);

  // admin yeniden açarsa eski bildirim silinir
  const d = (await req('/admin/members/' + m.id, { cookie: admin })).data.member;
  assert.equal((await req('/admin/members/' + m.id, { cookie: admin, method: 'PUT', body: { ...d, status: 'aktif' } })).status, 200);
  assert.equal(db.prepare('SELECT cancel_requested_at AS c FROM members WHERE id = ?').get(m.id).c, null);
});

test('paket yükseltme: yalnızca üst pakete, hemen geçerli', async () => {
  const m = await join('tek-kulup', 'ist-kadikoy');
  const up = paket => req('/me/plan', { cookie: m.cookie, method: 'PUT', body: { paket } });
  assert.equal((await req('/me/plan', { method: 'PUT', body: { paket: 'plus' } })).status, 401);
  assert.deepEqual((await req('/me', { cookie: m.cookie })).data.member.upgrades.map(p => p.id), ['tum-sehir', 'plus']);
  assert.equal((await up('yok')).status, 404);
  assert.equal((await up('tek-kulup')).status, 409);
  const r = await up('plus');
  assert.equal(r.status, 200);
  assert.equal(r.data.member.plan.id, 'plus');
  assert.equal(r.data.member.access.length, 15);
  assert.equal((await up('tum-sehir')).status, 409); // alt pakete inilmez
});

test('ek antrenör seansı: %20 indirim, ödeme sonrası açılır, iptalde geri gelir', async () => {
  const get = async m => (await req('/trainer-orders', { cookie: m.cookie })).data;
  const order = (m, sessions) => req('/trainer-orders', { cookie: m.cookie, body: { sessions } });
  const pay = (id, status = 'odendi') => req('/admin/trainer-orders/' + id, { cookie: admin, method: 'PUT', body: { status } });
  for (const p of (await get(sehir)).packs) assert.equal(p.price, p.listPrice * 0.8);
  assert.equal((await order(sehir, 7)).status, 400);
  const first = await order(sehir, 5);
  assert.equal(first.status, 201);
  assert.equal((await order(sehir, 5)).status, 409);
  assert.equal((await req('/trainer-orders/' + first.data.id, { cookie: plus.cookie, method: 'DELETE' })).status, 404);
  assert.equal((await req('/trainer-orders/' + first.data.id, { cookie: sehir.cookie, method: 'DELETE' })).status, 200);
  assert.equal((await pay(first.data.id)).status, 409); // iptal edilmiş talep ödenemez

  const second = (await order(sehir, 5)).data.id;
  assert.equal((await book(sehir, addClass(5, { kind: 'antrenor' }))).status, 403); // ödeme yapılmadı
  assert.equal((await req('/admin/trainer-orders/' + second, { cookie: sehir.cookie, method: 'PUT', body: { status: 'odendi' } })).status, 401);
  assert.equal((await pay(second)).status, 200);
  const r = await book(sehir, addClass(5, { kind: 'antrenor' }));
  assert.equal(r.status, 201);
  assert.equal((await get(sehir)).balance, 4);
  assert.equal((await req('/admin/clubs/ist-kadikoy', { cookie: admin, method: 'DELETE' })).status, 409);
  await req('/reservations/' + r.data.id, { cookie: sehir.cookie, method: 'DELETE' });
  assert.equal((await get(sehir)).balance, 5);

  // Plus: aylık 2 hak bitince ek seans kullanılır
  const p = await join('plus', 'ist-kadikoy');
  await pay((await order(p, 5)).data.id);
  for (const kalan of [5, 5, 4]) {
    assert.equal((await book(p, addClass(3, { kind: 'antrenor' }))).status, 201);
    assert.equal((await get(p)).balance, kalan);
  }
});

test('admin ders ekler, tekrarlar, düzenler, siler; dersi olan kulüp silinemez', async () => {
  const A = (path, opts = {}) => req('/admin' + path, { ...opts, cookie: admin });
  const v = { kind: 'grup', title: 'Yoga', trainer: 'Deniz', club_id: 'izm-alsancak', starts_at: trTime(Date.now() + 24 * HOUR), duration: '50', capacity: '2', weeks: '3' };
  if (!db.prepare("SELECT 1 FROM clubs WHERE id = 'izm-alsancak'").get()) v.club_id = db.prepare("SELECT id FROM clubs WHERE city_id = 'izmir'").get().id;
  assert.equal((await req('/admin/classes', { cookie: tek.cookie })).status, 401);
  const bad = await A('/classes', { body: { ...v, kind: 'toString', title: '', capacity: 0, starts_at: '2020-01-01T10:00' } });
  assert.deepEqual(Object.keys(bad.data.fields).sort(), ['capacity', 'kind', 'starts_at', 'title']);
  assert.equal((await A('/classes', { body: v })).data.created, 3);
  const list = (await A('/classes?club=' + v.club_id)).data.classes;
  assert.equal(list.length, 3);
  assert.equal(toDays(list[1].starts_at) - toDays(list[0].starts_at), 7);

  const id = list[0].id;
  for (const m of [plus, sehir]) db.prepare("INSERT INTO reservations (class_id, member_id, created_at) VALUES (?, ?, '')").run(id, m.id);
  assert.equal((await A('/classes/' + id)).data.participants.length, 2);
  assert.equal((await A('/classes/' + id, { method: 'PUT', body: { ...v, capacity: 1 } })).status, 409);
  assert.equal((await A('/classes/' + id, { method: 'PUT', body: { ...v, title: 'Pilates' } })).status, 200);
  assert.equal((await A('/clubs/' + v.club_id, { method: 'DELETE' })).status, 409);
  assert.equal((await A('/classes/' + id, { method: 'DELETE' })).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reservations WHERE class_id = ?').get(id).n, 0);
  assert.equal((await A('/classes/' + id)).status, 404);
});
function toDays(s) { return Date.parse(s + ':00Z') / 86400000; }

test('örnek takvim yalnızca boşken eklenir', () => {
  const d = openDb(':memory:');
  assert.ok(seedClasses(d) > 100);
  assert.equal(seedClasses(d), 0);
  d.close();
});
