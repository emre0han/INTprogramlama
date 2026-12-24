/* Ders ve antrenör seansı rezervasyonu, misafir girişi, üyenin bilgi güncellemesi ve üyelik iptali.
   Kurallar uyelik-sozlesmesi.html 8, 9, 10, 13 ve 15. maddeleriyle aynıdır. */
const { normalizePhone, normalizeEmail } = require('./validate');
const { isoOf, parseIso, startOfDay, addDays, str } = require('./forms');
const { verifyPassword } = require('./security');

const HOUR = 60 * 60 * 1000;
const RULES = {
  openHours: 48,            // rezervasyon dersten 48 saat önce açılır
  openHoursPriority: 72,    // Tüm Şehir ve Plus üyelerine Stüdyo salonlarında 72 saat
  cancelHours: 2,           // en geç 2 saat önce iptal
  trainerPerMonth: 2,       // Plus: ayda iki antrenör seansı
  listDays: 14,             // takvimde gösterilen gün sayısı
  guestFeeKurus: 30000,     // ₺300
  guestDaysAhead: 30,
  guestMaxOpen: 5,
  noticeDays: 30,           // üyelik iptali 30 gün önceden bildirilir
  trainerDiscount: 20       // ek seans paketlerinde üye indirimi (%)
};
/* Ek antrenör seansı paketleri; liste fiyatı kuruş, örnek amaçlıdır. */
const TRAINER_PACKS = [{ sessions: 5, list: 400000 }, { sessions: 10, list: 750000 }];
const packPrice = p => Math.round(p.list * (100 - RULES.trainerDiscount) / 100);
const COMMITMENT_MONTHS = 12;
const KIND_LABEL = { grup: 'Grup dersi', acikhava: 'Açık hava grubu', antrenor: 'Kişisel antrenör' };

/* Ders saatleri Türkiye saatiyle "YYYY-MM-DDTHH:MM" olarak saklanır; sunucu başka saat diliminde olsa da doğru çalışır. */
function trTime(ms) { return new Date(ms + 3 * HOUR).toISOString().slice(0, 16); }
function toMs(startsAt) { return Date.parse(startsAt + ':00+03:00'); }

/* ---------- Taahhüt bitişi ve iptal tarihi ---------- */

/* İptal, bildirimden 30 gün sonra ve taahhüt dolmadan geçerli olmaz; hangisi geçse o gün. */
function membershipDates(db, m) {
  const end = new Date(m.created_at);
  end.setMonth(end.getMonth() + COMMITMENT_MONTHS);
  /* Sözleşme madde 7: onaylanan dondurma süresi kadar taahhüt uzar. */
  const frozen = db.prepare("SELECT COALESCE(SUM(days), 0) AS n FROM freeze_requests WHERE member_id = ? AND status = 'onaylandi'").get(m.id).n;
  end.setDate(end.getDate() + frozen);
  const notice = addDays(m.cancel_requested_at ? new Date(m.cancel_requested_at) : new Date(), RULES.noticeDays);
  return { commitmentEnd: end, cancelDate: isoOf(end > notice ? end : notice) };
}

/* Üyenin geçebileceği üst paketler: daha pahalı, ana kulübünü kapsayan paketler. */
function upgradeOptions(db, memberId) {
  return db.prepare(`
    SELECT p.id, p.name, p.price, p.price - cur.price AS diff, p.tagline
    FROM members m JOIN plans cur ON cur.id = m.plan_id JOIN clubs k ON k.id = m.club_id JOIN plans p ON p.price > cur.price
    WHERE m.id = ? AND EXISTS (SELECT 1 FROM json_each(p.types) WHERE value = k.type) ORDER BY p.price`).all(memberId)
    .map(p => ({ id: p.id, name: p.name, price: p.price / 100, diff: p.diff / 100, tagline: p.tagline }));
}

/* Kullanılabilir ek seans: ödenen paketler eksi ek seansla ayrılan yerler. İptal edilen yer kendiliğinden geri gelir. */
function extraSessions(db, memberId) {
  return db.prepare(`
    SELECT (SELECT COALESCE(SUM(sessions), 0) FROM trainer_orders WHERE member_id = ? AND status = 'odendi')
         - (SELECT COUNT(*) FROM reservations WHERE member_id = ? AND extra = 1) AS n`).get(memberId, memberId).n;
}

function dropReservations(db, memberId) {
  db.prepare('DELETE FROM reservations WHERE member_id = ? AND class_id IN (SELECT id FROM classes WHERE starts_at > ?)').run(memberId, trTime(Date.now()));
}

/* Günü gelen iptalleri uygular. Sunucu açılışında ve her saat çalışır. */
function applyCancellations(db, now = new Date()) {
  const today = isoOf(startOfDay(now));
  db.prepare("SELECT id, created_at, cancel_requested_at FROM members WHERE cancel_requested_at IS NOT NULL AND status <> 'iptal'").all().forEach(m => {
    if (membershipDates(db, m).cancelDate > today) return;
    db.prepare("UPDATE members SET status = 'iptal' WHERE id = ?").run(m.id);
    db.prepare('DELETE FROM sessions WHERE member_id = ?').run(m.id);
    dropReservations(db, m.id);
  });
}

/* ---------- /api uç noktaları (üye) ---------- */

function registerMemberFeatures(router, { db, requireAuth, rateLimiter, tooMany, memberView }) {
  const writeLimit = rateLimiter({ windowMs: 60 * 60 * 1000, max: 60 });
  const profileLimit = rateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const planAccess = id => db.prepare('SELECT p.access FROM members m JOIN plans p ON p.id = m.plan_id WHERE m.id = ?').get(id).access;

  function limited(res, memberId) {
    const lim = writeLimit('write:' + memberId);
    if (!lim.allowed) { tooMany(res, lim); return true; }
    return false;
  }

  /* Üye bu dersi neden göremez? Boşsa görebilir. */
  function accessError(c, access, clubIds, extra) {
    if (c.kind === 'antrenor' && access !== 'all' && extra < 1) return 'Antrenör seansları Plus pakete dahildir; diğer paketlerde ek seans paketi alabilirsin.';
    if (c.kind === 'acikhava' && access === 'home') return 'Açık hava grupları Tüm Şehir ve Plus paketlerine dahildir.';
    if (!clubIds.has(c.club_id)) return 'Bu kulüp paketine dahil değil.';
    return null;
  }
  function opensAt(c, access) {
    if (c.kind === 'antrenor') return null;
    const hours = c.club_type === 'studyo' && access !== 'home' ? RULES.openHoursPriority : RULES.openHours;
    return toMs(c.starts_at) - hours * HOUR;
  }
  function trainerUsed(memberId, month) {
    return db.prepare(`
      SELECT COUNT(*) AS n FROM reservations r JOIN classes c ON c.id = r.class_id
      WHERE r.member_id = ? AND r.extra = 0 AND c.kind = 'antrenor' AND substr(c.starts_at, 1, 7) = ?`).get(memberId, month).n;
  }
  const CLASS_SQL = `
    SELECT c.*, k.district, k.type AS club_type, ci.label AS city,
      (SELECT COUNT(*) FROM reservations r WHERE r.class_id = c.id) AS reserved,
      (SELECT r.id FROM reservations r WHERE r.class_id = c.id AND r.member_id = ?) AS my_id
    FROM classes c JOIN clubs k ON k.id = c.club_id JOIN cities ci ON ci.id = k.city_id`;

  router.get('/classes', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const me = memberView(db, req.memberId);
    const access = planAccess(req.memberId);
    const clubIds = new Set(me.access.map(a => a.id));
    const extra = extraSessions(db, req.memberId);
    const now = Date.now();
    const rows = db.prepare(CLASS_SQL + ' WHERE c.starts_at > ? AND c.starts_at < ? ORDER BY c.starts_at, c.id')
      .all(req.memberId, trTime(now), trTime(now + RULES.listDays * 24 * HOUR));
    res.json({
      rules: { cancelHours: RULES.cancelHours, trainerPerMonth: access === 'all' ? RULES.trainerPerMonth : 0 },
      classes: rows.filter(c => c.my_id || !accessError(c, access, clubIds, extra)).map(c => {
        const open = opensAt(c, access);
        return {
          id: c.id, kind: c.kind, kindLabel: KIND_LABEL[c.kind], title: c.title, trainer: c.trainer,
          clubId: c.club_id, club: c.city + ', ' + c.district, startsAt: c.starts_at, duration: c.duration,
          capacity: c.capacity, left: Math.max(0, c.capacity - c.reserved), reservationId: c.my_id,
          opensAt: open && open > now ? trTime(open) : null,
          canCancel: !!c.my_id && toMs(c.starts_at) - now >= RULES.cancelHours * HOUR
        };
      })
    });
  });

  router.post('/reservations', requireAuth, (req, res) => {
    if (limited(res, req.memberId)) return;
    const c = db.prepare(CLASS_SQL + ' WHERE c.id = ?').get(req.memberId, Number(req.body && req.body.classId) || 0);
    if (!c) return res.status(404).json({ error: 'Ders bulunamadı.' });
    const access = planAccess(req.memberId);
    const me = memberView(db, req.memberId);
    const extra = extraSessions(db, req.memberId);
    const denied = accessError(c, access, new Set(me.access.map(a => a.id)), extra);
    if (denied) return res.status(403).json({ error: denied });

    const conflict = msg => res.status(409).json({ error: msg });
    const now = Date.now();
    if (me.status !== 'aktif') return conflict('Üyeliğin şu an aktif değil; dondurma bitince yer ayırtabilirsin.');
    if (c.my_id) return conflict('Bu derste zaten yerin var.');
    if (toMs(c.starts_at) <= now) return conflict('Bu ders başladı.');
    const open = opensAt(c, access);
    if (open && open > now) return conflict('Bu dersin rezervasyonu henüz açılmadı.');
    const day = c.starts_at.slice(0, 10);
    const frozen = db.prepare("SELECT start, days FROM freeze_requests WHERE member_id = ? AND status = 'onaylandi' AND phase <> 'bitti'").all(req.memberId)
      .some(f => day >= f.start && day < isoOf(addDays(parseIso(f.start), f.days)));
    if (frozen) return conflict('Ders, onaylı dondurma dönemine denk geliyor.');
    /* Önce Plus paketin aylık hakkı, o bitince satın alınan ek seans kullanılır. */
    const useExtra = c.kind === 'antrenor' && (access !== 'all' || trainerUsed(req.memberId, c.starts_at.slice(0, 7)) >= RULES.trainerPerMonth);
    if (useExtra && extra < 1) {
      return conflict('Bu ay için ' + RULES.trainerPerMonth + ' antrenör seansı hakkını kullandın. Ek seans paketi alabilirsin.');
    }
    if (c.reserved >= c.capacity) return conflict('Bu ders doldu.');

    const info = db.prepare('INSERT INTO reservations (class_id, member_id, created_at, extra) VALUES (?, ?, ?, ?)').run(c.id, req.memberId, new Date().toISOString(), useExtra ? 1 : 0);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  router.delete('/reservations/:id', requireAuth, (req, res) => {
    const r = db.prepare('SELECT r.id, c.starts_at FROM reservations r JOIN classes c ON c.id = r.class_id WHERE r.id = ? AND r.member_id = ?')
      .get(Number(req.params.id), req.memberId);
    if (!r) return res.status(404).json({ error: 'Rezervasyon bulunamadı.' });
    if (toMs(r.starts_at) - Date.now() < RULES.cancelHours * HOUR) {
      return res.status(409).json({ error: 'Rezervasyon dersten en geç ' + RULES.cancelHours + ' saat önce iptal edilebilir.' });
    }
    db.prepare('DELETE FROM reservations WHERE id = ?').run(r.id);
    res.json({ ok: true });
  });

  /* ---------- Misafir ---------- */

  function guestFee(memberId, date) {
    if (planAccess(memberId) !== 'all') return RULES.guestFeeKurus;
    const free = db.prepare('SELECT 1 FROM guests WHERE member_id = ? AND fee = 0 AND substr(date, 1, 7) = ?').get(memberId, date.slice(0, 7));
    return free ? RULES.guestFeeKurus : 0;
  }

  router.get('/guests', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const today = trTime(Date.now()).slice(0, 10);
    res.json({
      freePerMonth: planAccess(req.memberId) === 'all' ? 1 : 0, fee: RULES.guestFeeKurus / 100,
      guests: db.prepare(`
        SELECT g.*, k.district, ci.label AS city FROM guests g JOIN clubs k ON k.id = g.club_id JOIN cities ci ON ci.id = k.city_id
        WHERE g.member_id = ? AND g.date >= ? ORDER BY g.date, g.id`).all(req.memberId, today)
        .map(g => ({ id: g.id, name: g.name, date: g.date, club: g.city + ', ' + g.district, fee: g.fee / 100 }))
    });
  });

  router.post('/guests', requireAuth, (req, res) => {
    if (limited(res, req.memberId)) return;
    const body = req.body || {};
    const errors = {};
    const name = str(body.name).replace(/\s+/g, ' ');
    if (!/^[\p{L}'-]{2,}( [\p{L}'-]{2,})+$/u.test(name) || name.length > 40) errors['g-name'] = 'Misafirinin adını ve soyadını yaz.';
    const today = trTime(Date.now()).slice(0, 10);
    const date = parseIso(body.date) ? str(body.date) : '';
    if (!date) errors['g-date'] = 'Geliş tarihini seç.';
    else if (date < today || date > isoOf(addDays(parseIso(today), RULES.guestDaysAhead))) errors['g-date'] = 'Bugünden başlayarak ' + RULES.guestDaysAhead + ' gün içinde bir tarih seç.';
    const me = memberView(db, req.memberId);
    const club = me.access.find(a => a.id === str(body.clubId));
    if (!club) errors['g-club'] = 'Girebildiğin bir kulüp seç.';
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });

    if (me.status !== 'aktif') return res.status(409).json({ error: 'Üyeliğin şu an aktif değil; misafir ekleyemezsin.' });
    const open = db.prepare('SELECT COUNT(*) AS n FROM guests WHERE member_id = ? AND date >= ?').get(req.memberId, today).n;
    if (open >= RULES.guestMaxOpen) return res.status(409).json({ error: 'Aynı anda en fazla ' + RULES.guestMaxOpen + ' misafir kaydın olabilir.' });

    const fee = guestFee(req.memberId, date);
    const info = db.prepare('INSERT INTO guests (member_id, club_id, name, date, fee, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.memberId, club.id, name, date, fee, new Date().toISOString());
    res.status(201).json({ id: Number(info.lastInsertRowid), fee: fee / 100 });
  });

  router.delete('/guests/:id', requireAuth, (req, res) => {
    const r = db.prepare('DELETE FROM guests WHERE id = ? AND member_id = ? AND date >= ?')
      .run(Number(req.params.id), req.memberId, trTime(Date.now()).slice(0, 10));
    if (!r.changes) return res.status(404).json({ error: 'Misafir kaydı bulunamadı.' });
    res.json({ ok: true });
  });

  /* ---------- Bilgi güncelleme ---------- */

  /* E-posta ve telefon giriş bilgisi olduğu için değişiklik mevcut şifreyi ister. */
  router.put('/me', requireAuth, (req, res) => {
    const lim = profileLimit('profile:' + req.memberId);
    if (!lim.allowed) return tooMany(res, lim);
    const body = req.body || {};
    const errors = {};
    const email = normalizeEmail(body.email);
    if (!email) errors['u-email'] = 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com';
    const tel = normalizePhone(body.tel);
    if (!tel) errors['u-tel'] = 'Numara 05 ile başlamalı ve 11 hane olmalı.';
    const row = db.prepare('SELECT password_hash FROM members WHERE id = ?').get(req.memberId);
    if (typeof body.sifre !== 'string' || body.sifre.length > 128 || !verifyPassword(body.sifre, row.password_hash)) errors['u-pass'] = 'Mevcut şifren hatalı.';
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });

    if (db.prepare('SELECT 1 FROM members WHERE email = ? AND id <> ?').get(email, req.memberId)) errors['u-email'] = 'Bu e-posta başka bir üyelikte kayıtlı.';
    if (db.prepare('SELECT 1 FROM members WHERE tel = ? AND id <> ?').get(tel, req.memberId)) errors['u-tel'] = 'Bu telefon başka bir üyelikte kayıtlı.';
    if (Object.keys(errors).length) return res.status(409).json({ error: 'Bu bilgiler başka bir üyelikte kayıtlı.', fields: errors });

    db.prepare('UPDATE members SET email = ?, tel = ?, kampanya = ? WHERE id = ?').run(email, tel, body.kampanya === true ? 1 : 0, req.memberId);
    res.json({ member: memberView(db, req.memberId) });
  });

  /* ---------- Paket yükseltme ---------- */

  router.put('/me/plan', requireAuth, (req, res) => {
    if (limited(res, req.memberId)) return;
    if (memberView(db, req.memberId).status !== 'aktif') return res.status(409).json({ error: 'Üyeliğin şu an aktif değil; paketini yükseltemezsin.' });
    const plan = db.prepare('SELECT id FROM plans WHERE id = ?').get(str(req.body && req.body.paket));
    if (!plan) return res.status(404).json({ error: 'Paket bulunamadı.' });
    if (!upgradeOptions(db, req.memberId).some(p => p.id === plan.id)) return res.status(409).json({ error: 'Yalnızca bir üst pakete geçebilirsin.' });
    db.prepare('UPDATE members SET plan_id = ? WHERE id = ?').run(plan.id, req.memberId);
    res.json({ member: memberView(db, req.memberId) });
  });

  /* ---------- Ek antrenör seansı ---------- */

  /* Üye paketi panelden ister, ücreti resepsiyonda öder; admin ödemeyi işaretleyince seanslar açılır. */
  router.get('/trainer-orders', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const pending = db.prepare("SELECT id, sessions, price FROM trainer_orders WHERE member_id = ? AND status = 'beklemede'").get(req.memberId);
    res.json({
      discount: RULES.trainerDiscount, balance: extraSessions(db, req.memberId),
      packs: TRAINER_PACKS.map(p => ({ sessions: p.sessions, listPrice: p.list / 100, price: packPrice(p) / 100 })),
      pending: pending ? { id: pending.id, sessions: pending.sessions, price: pending.price / 100 } : null
    });
  });

  router.post('/trainer-orders', requireAuth, (req, res) => {
    if (limited(res, req.memberId)) return;
    const pack = TRAINER_PACKS.find(p => p.sessions === Number(req.body && req.body.sessions));
    if (!pack) return res.status(400).json({ error: 'Geçerli bir seans paketi seç.' });
    if (memberView(db, req.memberId).status !== 'aktif') return res.status(409).json({ error: 'Üyeliğin şu an aktif değil; ek seans alamazsın.' });
    if (db.prepare("SELECT 1 FROM trainer_orders WHERE member_id = ? AND status = 'beklemede'").get(req.memberId)) {
      return res.status(409).json({ error: 'Ödeme bekleyen bir seans paketin zaten var.' });
    }
    const info = db.prepare('INSERT INTO trainer_orders (member_id, sessions, price, created_at) VALUES (?, ?, ?, ?)')
      .run(req.memberId, pack.sessions, packPrice(pack), new Date().toISOString());
    res.status(201).json({ id: Number(info.lastInsertRowid), price: packPrice(pack) / 100 });
  });

  router.delete('/trainer-orders/:id', requireAuth, (req, res) => {
    const r = db.prepare("UPDATE trainer_orders SET status = 'iptal', decided_at = ? WHERE id = ? AND member_id = ? AND status = 'beklemede'")
      .run(new Date().toISOString(), Number(req.params.id), req.memberId);
    if (!r.changes) return res.status(404).json({ error: 'Ödeme bekleyen seans paketi bulunamadı.' });
    res.json({ ok: true });
  });

  /* ---------- Üyelik iptali ---------- */

  router.post('/me/cancellation', requireAuth, (req, res) => {
    const r = db.prepare('UPDATE members SET cancel_requested_at = ? WHERE id = ? AND cancel_requested_at IS NULL').run(new Date().toISOString(), req.memberId);
    if (!r.changes) return res.status(409).json({ error: 'İptal bildirimin zaten kayıtlı.' });
    res.status(201).json({ member: memberView(db, req.memberId) });
  });

  router.delete('/me/cancellation', requireAuth, (req, res) => {
    const r = db.prepare('UPDATE members SET cancel_requested_at = NULL WHERE id = ? AND cancel_requested_at IS NOT NULL').run(req.memberId);
    if (!r.changes) return res.status(404).json({ error: 'Kayıtlı bir iptal bildirimin yok.' });
    res.json({ member: memberView(db, req.memberId) });
  });
}

/* ---------- /api/admin uç noktaları ---------- */

function validateClass(body, db) {
  body = body || {};
  const errors = {};
  if (!Object.hasOwn(KIND_LABEL, str(body.kind))) errors.kind = 'Ders türünü seç.';
  const title = str(body.title);
  if (title.length < 2 || title.length > 60) errors.title = 'Ders adı 2–60 karakter olmalı.';
  const trainer = str(body.trainer);
  if (trainer.length > 60) errors.trainer = 'En fazla 60 karakter yazabilirsin.';
  const clubId = str(body.club_id);
  if (!db.prepare('SELECT 1 FROM clubs WHERE id = ?').get(clubId)) errors.club_id = 'Bir kulüp seç.';
  const startsAt = str(body.starts_at);
  if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(startsAt) || !parseIso(startsAt.slice(0, 10))) errors.starts_at = 'Tarih ve saati seç.';
  else if (toMs(startsAt) <= Date.now()) errors.starts_at = 'Ders zamanı geçmişte olamaz.';
  const int = (v, min, max) => { const n = Number(v); return v !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null; };
  const duration = int(body.duration, 15, 240);
  if (duration === null) errors.duration = 'Süre 15–240 dakika olmalı.';
  const capacity = int(body.capacity, 1, 200);
  if (capacity === null) errors.capacity = 'Kontenjan 1–200 olmalı.';
  const weeks = body.weeks === undefined ? 1 : int(body.weeks, 1, 12);
  if (weeks === null) errors.weeks = 'Tekrar 1–12 hafta olmalı.';
  if (Object.keys(errors).length) return { errors };
  return { value: { kind: str(body.kind), title, trainer, clubId, startsAt, duration, capacity, weeks } };
}

function registerAdminBookings(router, { db }) {
  const bad = (res, errors) => res.status(400).json({ error: 'Bazı bilgiler eksik ya da hatalı.', fields: errors });

  router.get('/classes', (req, res) => {
    const club = str(req.query.club);
    const rows = db.prepare(`
      SELECT c.*, k.district, ci.label AS city, (SELECT COUNT(*) FROM reservations r WHERE r.class_id = c.id) AS reserved
      FROM classes c JOIN clubs k ON k.id = c.club_id JOIN cities ci ON ci.id = k.city_id
      WHERE c.starts_at > ? ${club ? 'AND c.club_id = ?' : ''} ORDER BY c.starts_at, c.id LIMIT 200`)
      .all(trTime(Date.now()), ...(club ? [club] : []));
    res.json({ kindLabels: KIND_LABEL, classes: rows.map(c => ({ ...c, kindLabel: KIND_LABEL[c.kind], club: c.city + ', ' + c.district })) });
  });

  router.get('/classes/:id', (req, res) => {
    const c = db.prepare('SELECT * FROM classes WHERE id = ?').get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Ders bulunamadı.' });
    const participants = db.prepare('SELECT m.id, m.ad, m.soyad, m.tel FROM reservations r JOIN members m ON m.id = r.member_id WHERE r.class_id = ? ORDER BY r.id').all(c.id);
    res.json({ class: c, participants });
  });

  router.post('/classes', (req, res) => {
    const { errors, value: v } = validateClass(req.body, db);
    if (errors) return bad(res, errors);
    const ins = db.prepare('INSERT INTO classes (kind, title, trainer, club_id, starts_at, duration, capacity) VALUES (?, ?, ?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    try {
      for (let w = 0; w < v.weeks; w++) {
        ins.run(v.kind, v.title, v.trainer, v.clubId, trTime(toMs(v.startsAt) + w * 7 * 24 * HOUR), v.duration, v.capacity);
      }
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    res.status(201).json({ created: v.weeks });
  });

  router.put('/classes/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM classes WHERE id = ?').get(id)) return res.status(404).json({ error: 'Ders bulunamadı.' });
    const { errors, value: v } = validateClass({ ...req.body, weeks: 1 }, db);
    if (errors) return bad(res, errors);
    const n = db.prepare('SELECT COUNT(*) AS n FROM reservations WHERE class_id = ?').get(id).n;
    if (v.capacity < n) return res.status(409).json({ error: 'Kontenjan, yer ayırtan üye sayısından az olamaz.', fields: { capacity: 'Bu derste ' + n + ' rezervasyon var.' } });
    db.prepare('UPDATE classes SET kind = ?, title = ?, trainer = ?, club_id = ?, starts_at = ?, duration = ?, capacity = ? WHERE id = ?')
      .run(v.kind, v.title, v.trainer, v.clubId, v.startsAt, v.duration, v.capacity, id);
    res.json({ ok: true });
  });

  router.delete('/classes/:id', (req, res) => {
    const r = db.prepare('DELETE FROM classes WHERE id = ?').run(Number(req.params.id)); // rezervasyonları da silinir (ON DELETE CASCADE)
    if (!r.changes) return res.status(404).json({ error: 'Ders bulunamadı.' });
    res.json({ ok: true });
  });

  router.get('/trainer-orders', (req, res) => {
    const rows = db.prepare(`
      SELECT o.*, m.ad, m.soyad, m.tel FROM trainer_orders o JOIN members m ON m.id = o.member_id
      ORDER BY (o.status = 'beklemede') DESC, o.id DESC LIMIT 100`).all();
    res.json({ orders: rows.map(o => ({ id: o.id, sessions: o.sessions, price: o.price / 100, status: o.status, createdAt: o.created_at, member: { id: o.member_id, name: o.ad + ' ' + o.soyad, tel: o.tel } })) });
  });

  router.put('/trainer-orders/:id', (req, res) => {
    const status = str(req.body && req.body.status);
    if (!['odendi', 'iptal'].includes(status)) return res.status(400).json({ error: 'Geçersiz durum.' });
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM trainer_orders WHERE id = ?').get(id)) return res.status(404).json({ error: 'Seans paketi bulunamadı.' });
    const r = db.prepare("UPDATE trainer_orders SET status = ?, decided_at = ? WHERE id = ? AND status = 'beklemede'").run(status, new Date().toISOString(), id);
    if (!r.changes) return res.status(409).json({ error: 'Bu paket artık ödeme beklemiyor.' });
    res.json({ ok: true });
  });

  router.get('/guests', (req, res) => {
    const rows = db.prepare(`
      SELECT g.id, g.name, g.date, g.fee, g.member_id, m.ad, m.soyad, k.district, ci.label AS city
      FROM guests g JOIN members m ON m.id = g.member_id JOIN clubs k ON k.id = g.club_id JOIN cities ci ON ci.id = k.city_id
      WHERE g.date >= ? ORDER BY g.date, g.id LIMIT 200`).all(trTime(Date.now()).slice(0, 10));
    res.json({ guests: rows.map(g => ({ id: g.id, name: g.name, date: g.date, fee: g.fee / 100, club: g.city + ', ' + g.district, member: { id: g.member_id, name: g.ad + ' ' + g.soyad } })) });
  });
}

/* Kulüp silinmeden önce: ileri tarihli ders ya da misafir var mı? */
function clubInUse(db, clubId) {
  const now = trTime(Date.now());
  const c = db.prepare('SELECT COUNT(*) AS n FROM classes WHERE club_id = ? AND starts_at > ?').get(clubId, now).n;
  const g = db.prepare('SELECT COUNT(*) AS n FROM guests WHERE club_id = ? AND date >= ?').get(clubId, now.slice(0, 10)).n;
  /* Kulüple birlikte silinen rezervasyon, kullanılmış ek seansı geri yükler; buna izin verilmez. */
  if (db.prepare('SELECT 1 FROM reservations r JOIN classes c ON c.id = r.class_id WHERE c.club_id = ? AND r.extra = 1').get(clubId)) {
    return 'Bu kulüpte ücretli antrenör seansı kaydı var; kulüp silinemez.';
  }
  return c || g ? 'Bu kulüpte ileri tarihli ' + c + ' ders ve ' + g + ' misafir kaydı var. Önce bunları kaldır.' : null;
}

module.exports = { registerMemberFeatures, registerAdminBookings, applyCancellations, membershipDates, upgradeOptions, dropReservations, clubInUse, trTime, RULES };
