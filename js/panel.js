/* EEMGYM — üye paneli: dersler ve rezervasyon, misafir, bilgi güncelleme, üyelik iptali.
   Ortak yardımcılar js/auth.js'ten gelir. Kullanıcı metinleri yalnızca textContent ile yazılır. */
(function () {
  'use strict';

  var E = window.EEMGYM;
  if (!E) return;
  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 12;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function option(sel, value, label) {
    var o = el('option', '', label);
    o.value = value;
    sel.appendChild(o);
  }
  function fmtTime(s) {
    return new Date(s + ':00').toLocaleString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }
  function button(label, cls, onClick) {
    var b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', function () { onClick(b); });
    return b;
  }
  function row(title, meta, action) {
    var li = el('li');
    li.appendChild(el('span', 'cl-title', title));
    li.appendChild(el('span', 'cl-meta', meta));
    var act = el('span', 'cl-act');
    if (typeof action === 'string') act.textContent = action; else if (action) act.appendChild(action);
    li.appendChild(act);
    return li;
  }
  /* İsteği gönderir, sonucu durum satırına yazar. */
  function send(btn, statusId, path, body, method, okText, done) {
    $(statusId).textContent = '';
    E.setBusy(btn, true);
    return E.api(path, body, method).then(function (r) {
      E.setBusy(btn, false);
      if (r.status === 401) { window.location.replace('giris.html?next=uye-paneli.html'); return; }
      var field = r.ok ? null : E.showFieldErrors(r.data.fields);
      if (field) { field.focus(); return; }
      $(statusId).textContent = r.ok ? (typeof okText === 'function' ? okText(r.data) : okText) : (r.data.error || 'Bir sorun oluştu.');
      done(r);
    });
  }

  /* ---------- Dersler ---------- */

  var classes = [];
  var shown = PAGE;

  function loadClasses() {
    return E.api('/classes').then(function (r) {
      if (!r.ok) { $('cl-status').textContent = r.data.error || 'Dersler yüklenemedi.'; return; }
      classes = r.data.classes;
      $('cl-pt').hidden = !r.data.rules.trainerPerMonth;
      var kind = $('cl-kind');
      if (kind.options.length === 1) {
        var seen = {};
        classes.forEach(function (c) { if (!seen[c.kind]) { seen[c.kind] = true; option(kind, c.kind, c.kindLabel); } });
      }
      renderClasses();
    });
  }

  function cancelButton(c) {
    if (!c.canCancel) return 'İptal süresi geçti';
    return button('İptal et', 'link-btn', function (b) {
      if (!window.confirm(c.title + ' rezervasyonun iptal edilsin mi?')) return;
      send(b, 'cl-status', '/reservations/' + c.reservationId, undefined, 'DELETE', 'Rezervasyonun iptal edildi.', loadClasses);
    });
  }

  function renderClasses() {
    var mine = classes.filter(function (c) { return c.reservationId; });
    $('cl-mine').innerHTML = '';
    $('cl-mine-empty').hidden = !!mine.length;
    mine.forEach(function (c) { $('cl-mine').appendChild(row(c.title, fmtTime(c.startsAt) + ' · ' + c.club, cancelButton(c))); });

    var club = $('cl-club').value;
    var kind = $('cl-kind').value;
    var list = classes.filter(function (c) { return (!club || c.clubId === club) && (!kind || c.kind === kind); });
    $('cl-all').innerHTML = '';
    $('cl-empty').hidden = !!list.length;
    list.slice(0, shown).forEach(function (c) {
      var action;
      if (c.reservationId) action = 'Yerin ayrıldı';
      else if (!c.left) action = 'Dolu';
      else if (c.opensAt) action = 'Açılış: ' + fmtTime(c.opensAt);
      else action = button('Yer ayırt', 'btn btn-red btn-sm', function (b) {
        send(b, 'cl-status', '/reservations', { classId: c.id }, 'POST', c.title + ' dersinde yerin ayrıldı.', loadClasses);
      });
      var meta = fmtTime(c.startsAt) + ' · ' + c.duration + ' dk · ' + c.club + (c.trainer ? ' · ' + c.trainer : '') + ' · ' + c.left + ' yer kaldı';
      $('cl-all').appendChild(row(c.title, meta, action));
    });
    $('cl-more').hidden = list.length <= shown;
  }

  ['cl-club', 'cl-kind'].forEach(function (id) { $(id).addEventListener('change', function () { shown = PAGE; renderClasses(); }); });
  $('cl-more').addEventListener('click', function () { shown += PAGE; renderClasses(); });

  /* ---------- Misafir ---------- */

  function loadGuests() {
    return E.api('/guests').then(function (r) {
      if (!r.ok) { $('g-status').textContent = r.data.error || 'Misafirler yüklenemedi.'; return; }
      $('g-rule').textContent = r.data.freePerMonth
        ? 'Her ay bir misafirin ücretsiz; sonraki misafirler günlük ₺' + r.data.fee + '. Misafirin girişte kimliğini göstermeli.'
        : 'Günlük misafir girişi ₺' + r.data.fee + '; ücret resepsiyonda ödenir. Misafirin girişte kimliğini göstermeli.';
      $('g-list').innerHTML = '';
      $('g-empty').hidden = !!r.data.guests.length;
      r.data.guests.forEach(function (g) {
        $('g-list').appendChild(row(g.name, E.fmtDate(g.date) + ' · ' + g.club + ' · ' + (g.fee ? '₺' + g.fee : 'Ücretsiz'),
          button('Sil', 'link-btn', function (b) {
            if (!window.confirm(g.name + ' için misafir kaydı silinsin mi?')) return;
            send(b, 'g-status', '/guests/' + g.id, undefined, 'DELETE', 'Misafir kaydı silindi.', loadGuests);
          })));
      });
    });
  }

  function clearErrors(form) {
    Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function (n) { E.showError(n, ''); });
  }
  /* Boş alanları sunucuya gitmeden yakalar. */
  function required(form, messages) {
    clearErrors(form);
    var first = null;
    Object.keys(messages).forEach(function (id) {
      if ($(id).value.trim()) return;
      E.showError($(id), messages[id]);
      if (!first) first = $(id);
    });
    if (first) first.focus();
    return !first;
  }

  $('g-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = this;
    if (!required(form, { 'g-name': 'Misafirinin adını ve soyadını yaz.', 'g-club': 'Bir kulüp seç.', 'g-date': 'Geliş tarihini seç.' })) return;
    send(form.querySelector('[type=submit]'), 'g-status', '/guests', { name: $('g-name').value, clubId: $('g-club').value, date: $('g-date').value }, 'POST',
      function (d) { return 'Misafirin eklendi. ' + (d.fee ? 'Giriş ücreti ₺' + d.fee + '.' : 'Bu ayki ücretsiz hakkını kullandın.'); },
      function (r) { if (r.ok) { $('g-name').value = ''; loadGuests(); } });
  });

  /* ---------- Bilgi güncelleme ---------- */

  function fillProfile(m) {
    $('u-email').value = m.email;
    $('u-tel').value = E.formatPhone(m.tel);
    $('u-kampanya').checked = m.kampanya;
    $('u-pass').value = '';
  }

  $('u-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = this;
    if (!required(form, { 'u-email': 'E-posta adresini yaz.', 'u-tel': 'Cep telefonunu yaz.', 'u-pass': 'Değişiklik için mevcut şifreni yaz.' })) return;
    send(form.querySelector('[type=submit]'), 'u-status', '/me',
      { email: $('u-email').value, tel: $('u-tel').value, kampanya: $('u-kampanya').checked, sifre: $('u-pass').value }, 'PUT',
      'Bilgilerin güncellendi.', function (r) {
        if (!r.ok) return;
        fillProfile(r.data.member);
        $('u-box').open = false;
        E.loadMe();
      });
  });

  /* ---------- Üyelik iptali ---------- */

  var member;
  function renderCancel() {
    var date = E.fmtDate(member.cancelDate);
    $('c-text').textContent = member.cancelRequestedAt
      ? 'İptal bildirimin alındı. Üyeliğin ' + date + ' tarihinde sona erecek; o güne kadar kulüpleri kullanmaya devam edebilirsin.'
      : 'İptali en az 30 gün önceden bildirirsin ve üyelik, taahhüdün dolmadan sona ermez. Bugün bildirirsen üyeliğin ' + date + ' tarihinde biter.';
    $('c-btn').textContent = member.cancelRequestedAt ? 'İptalden vazgeç' : 'Üyeliğimi iptal et';
  }
  $('c-btn').addEventListener('click', function () {
    var undo = !!member.cancelRequestedAt;
    if (!undo && !window.confirm('Üyeliğin ' + E.fmtDate(member.cancelDate) + ' tarihinde sona erecek. İptal bildirimini gönderiyor musun?')) return;
    send(this, 'c-status', '/me/cancellation', undo ? undefined : {}, undo ? 'DELETE' : 'POST',
      undo ? 'İptal bildirimin geri alındı; üyeliğin devam ediyor.' : 'İptal bildirimin kaydedildi.',
      function (r) { if (r.ok) { member = r.data.member; renderCancel(); } });
  });

  /* ---------- Başlangıç ---------- */

  E.ready.then(function (m) {
    if (!m) return;
    member = m;
    option($('cl-club'), '', 'Tüm kulüplerim');
    m.access.forEach(function (a) {
      option($('cl-club'), a.id, a.city + ', ' + a.district);
      option($('g-club'), a.id, a.city + ', ' + a.district);
    });
    $('cl-club').value = $('g-club').value = m.club.id;
    fillProfile(m);
    renderCancel();
    loadClasses();
    loadGuests();
  });
})();
