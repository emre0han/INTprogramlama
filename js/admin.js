/* EEMGYM — admin panel. Talks to /api/admin (server/admin.js).
   All user-supplied text is written with textContent, never innerHTML. */
(function () {
  'use strict';

  /* ---------- Helpers ---------- */

  function api(method, path, body) {
    var opts = { method: method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch('/api/admin' + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && path !== '/login' && path !== '/me') showLogin('Oturumun sona erdi. Tekrar giriş yap.');
        return { ok: res.ok, status: res.status, data: data };
      });
    }, function () {
      return { ok: false, status: 0, data: { error: 'Sunucuya ulaşılamadı.' } };
    });
  }

  /* h('td', {className: 'num'}, 'text', childNode, ...) */
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'dataset') Object.assign(el.dataset, props[k]);
      else if (k.indexOf('on') === 0 && typeof props[k] === 'function') el.addEventListener(k.slice(2), props[k]);
      else if (k in el && k !== 'list') el[k] = props[k];
      else el.setAttribute(k, props[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }

  var toastEl = document.getElementById('toast');
  var toastTimer;
  function toast(msg, isError) {
    toastEl.textContent = msg;
    toastEl.classList.toggle('is-error', !!isError);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, isError ? 6000 : 3000);
  }

  function busy(btn, on) { if (btn) { btn.disabled = on; btn.setAttribute('aria-busy', String(on)); } }

  /* Shows {field: message} under matching fields; returns true if any was shown. */
  function formErrors(form, fields) {
    Array.prototype.forEach.call(form.querySelectorAll('.f-err'), function (p) { p.hidden = true; p.textContent = ''; });
    Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function (el) { el.removeAttribute('aria-invalid'); });
    var first = null;
    Object.keys(fields || {}).forEach(function (key) {
      var box = form.querySelector('[data-field="' + key + '"]');
      var input = form.elements[key];
      if (input && input.length && !input.tagName) input = input[0];
      if (!box && input && input.closest) box = input.closest('.f');
      if (!box) return;
      var err = box.querySelector('.f-err');
      if (!err) return;
      err.textContent = fields[key];
      err.hidden = false;
      if (input && input.setAttribute) input.setAttribute('aria-invalid', 'true');
      if (!first) first = input && input.focus ? input : null;
    });
    if (first) first.focus();
    return !!Object.keys(fields || {}).length;
  }

  function handleError(r, form) {
    if (form && r.data.fields && formErrors(form, r.data.fields)) return;
    toast(r.data.error || 'Bir sorun oluştu.', true);
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T00:00:00') : new Date(iso);
    return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function fmtPhone(t) { return /^05\d{9}$/.test(t) ? t.slice(0, 4) + ' ' + t.slice(4, 7) + ' ' + t.slice(7, 9) + ' ' + t.slice(9) : t; }
  var STATUS_LABEL = { aktif: 'Aktif', dondurulmus: 'Dondurulmuş', iptal: 'İptal' };
  var ACCESS_LABEL = { home: 'Yalnızca ana kulüp', city: 'Ana kulübün şehrindeki salonlar', all: 'Tüm şehirlerdeki salonlar' };
  function badge(status) { return h('span', { className: 'badge badge-' + status }, STATUS_LABEL[status] || status); }

  /* ---------- Login / boot ---------- */

  var loginView = document.getElementById('login-view');
  var appView = document.getElementById('app');
  var loginForm = document.getElementById('login-form');
  var loginMsg = document.getElementById('login-msg');

  function showLogin(msg) {
    appView.hidden = true;
    loginView.hidden = false;
    loginMsg.textContent = msg || '';
    var dlg = document.getElementById('member-dialog');
    if (dlg.open) dlg.close();
    document.getElementById('login-user').focus();
  }

  function showApp(admin) {
    document.getElementById('admin-name').textContent = admin.username;
    loginView.hidden = true;
    appView.hidden = false;
    route();
  }

  loginForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var user = loginForm.elements.username.value.trim();
    var pass = loginForm.elements.password.value;
    if (!user || !pass) { loginMsg.textContent = 'Kullanıcı adı ve şifreni yaz.'; return; }
    var btn = loginForm.querySelector('[type=submit]');
    busy(btn, true);
    api('POST', '/login', { username: user, password: pass }).then(function (r) {
      busy(btn, false);
      loginForm.elements.password.value = '';
      if (!r.ok) { loginMsg.textContent = r.data.error || 'Giriş yapılamadı.'; return; }
      showApp(r.data.admin);
    });
  });

  document.getElementById('logout').addEventListener('click', function () {
    api('POST', '/logout', {}).then(function () { catalog = null; showLogin(); });
  });

  /* ---------- Catalog cache (plans, cities, clubs) ---------- */

  var catalog = null;
  function loadCatalog(force) {
    if (catalog && !force) return Promise.resolve(catalog);
    return api('GET', '/catalog').then(function (r) {
      if (!r.ok) throw new Error(r.data.error);
      catalog = r.data;
      fillFilterOptions();
      return catalog;
    });
  }
  function allClubs() {
    var out = [];
    catalog.cities.forEach(function (c) { c.clubs.forEach(function (k) { out.push(Object.assign({ city: c.label }, k)); }); });
    return out;
  }
  function planById(id) { return catalog.plans.filter(function (p) { return p.id === id; })[0]; }

  function fillSelect(sel, items, keepFirst) {
    var keep = keepFirst ? sel.options[0] : null;
    var val = sel.value;
    sel.innerHTML = '';
    if (keep) sel.appendChild(keep);
    items.forEach(function (it) { sel.appendChild(h('option', { value: it.value }, it.label)); });
    sel.value = val;
  }
  function fillFilterOptions() {
    fillSelect(document.getElementById('fl-plan'), catalog.plans.map(function (p) { return { value: p.id, label: p.name }; }), true);
    fillSelect(document.getElementById('fl-city'), catalog.cities.map(function (c) { return { value: c.id, label: c.label }; }), true);
  }

  /* ---------- Router ---------- */

  var VIEWS = { ozet: renderStats, uyeler: loadMembers, talepler: renderRequests, dersler: renderClasses, paketler: renderPlans, kulupler: renderClubs, hesap: function () {} };
  function route() {
    var name = location.hash.slice(1);
    if (!VIEWS[name]) name = 'ozet';
    Object.keys(VIEWS).forEach(function (v) { document.getElementById('view-' + v).hidden = v !== name; });
    Array.prototype.forEach.call(document.querySelectorAll('.adm-nav a'), function (a) {
      if (a.dataset.view === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    loadCatalog().then(function () { VIEWS[name](); }, function (err) { toast(err.message || 'Veriler yüklenemedi.', true); });
  }
  window.addEventListener('hashchange', function () { if (!appView.hidden) { route(); document.getElementById('main').focus({ preventScroll: true }); } });

  /* ---------- Özet ---------- */

  function renderStats() {
    api('GET', '/stats').then(function (r) {
      if (!r.ok) return handleError(r);
      var s = r.data;
      var tiles = document.getElementById('tiles');
      tiles.innerHTML = '';
      [
        [s.total, 'Toplam üye'], [s.byStatus.aktif, 'Aktif'], [s.byStatus.dondurulmus, 'Dondurulmuş'],
        [s.byStatus.iptal, 'İptal'], [s.last30, 'Son 30 günde kayıt'],
        [s.pendingFreezes, 'Onay bekleyen dondurma'], [s.newApplications, 'Yeni eğitmen başvurusu'],
        [s.pendingCancellations, 'İptal bildirimi'],
        [s.pendingOrders, 'Ödeme bekleyen seans paketi'],
        [s.monthlyRevenueText, 'Aylık gelir (aktif)', true]
      ].forEach(function (t) {
        tiles.appendChild(h('div', { className: 'tile' + (t[2] ? ' tile-accent' : '') }, h('p', { className: 'tile-v' }, t[0]), h('p', { className: 'tile-l' }, t[1])));
      });
      setNavCount(s.pendingFreezes + s.newApplications + s.pendingOrders);
      var tb = document.getElementById('stat-plans');
      tb.innerHTML = '';
      s.plans.forEach(function (p) {
        tb.appendChild(h('tr', null, h('td', null, p.name), h('td', { className: 'num' }, p.active), h('td', { className: 'num' }, p.total), h('td', { className: 'num' }, p.revenueText)));
      });
      var ul = document.getElementById('stat-recent');
      ul.innerHTML = '';
      if (!s.recent.length) ul.appendChild(h('li', { className: 'muted' }, 'Henüz kayıtlı üye yok.'));
      s.recent.forEach(function (m) {
        ul.appendChild(h('li', null,
          h('span', null, h('button', { type: 'button', onclick: function () { openMember(m.id); } }, m.ad + ' ' + m.soyad),
            h('small', { className: 'muted' }, ' · ' + m.plan + ', ' + m.city + ' ' + m.district)),
          h('span', { className: 'muted nowrap' }, fmtDate(m.created_at))));
      });
    });
  }

  function setNavCount(n) {
    var el = document.getElementById('nav-count');
    el.textContent = n;
    el.hidden = !n;
  }

  /* ---------- Talepler: dondurma + eğitmen başvuruları (server/forms.js) ---------- */

  var FR_LABEL = { beklemede: 'Onay bekliyor', onaylandi: 'Onaylandı', reddedildi: 'Reddedildi', iptal: 'Üye iptal etti' };
  var PHASE_LABEL = { bekliyor: 'başlamadı', dondu: 'şu an dondurulmuş', bitti: 'tamamlandı' };
  var APP_LABEL = { yeni: 'Yeni', gorusulecek: 'Görüşülecek', olumsuz: 'Olumsuz', arsiv: 'Arşiv' };

  document.getElementById('fr-status').addEventListener('change', loadFreezes);
  document.getElementById('app-status').addEventListener('change', loadApplications);

  function renderRequests() { loadFreezes(); loadOrders(); loadApplications(); refreshNavCount(); }
  function refreshNavCount() {
    api('GET', '/stats').then(function (r) { if (r.ok) setNavCount(r.data.pendingFreezes + r.data.newApplications + r.data.pendingOrders); });
  }

  function loadFreezes() {
    var st = document.getElementById('fr-status').value;
    api('GET', '/freeze-requests' + (st ? '?status=' + st : '')).then(function (r) {
      if (!r.ok) return handleError(r);
      var tb = document.getElementById('freeze-rows');
      tb.innerHTML = '';
      if (!r.data.requests.length) tb.appendChild(h('tr', null, h('td', { colSpan: 6, className: 'empty' }, 'Bu durumda talep yok.')));
      r.data.requests.forEach(function (q) {
        var actions = h('td', { className: 'nowrap' });
        if (q.status === 'beklemede') {
          actions.appendChild(h('button', { type: 'button', className: 'adm-btn adm-btn-sm', onclick: function () { decideFreeze(q, 'approve', this); } }, 'Onayla'));
          actions.appendChild(document.createTextNode(' '));
          actions.appendChild(h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { decideFreeze(q, 'reject', this); } }, 'Reddet'));
        }
        var statusText = FR_LABEL[q.status] + (q.status === 'onaylandi' ? ', ' + PHASE_LABEL[q.phase] : '');
        tb.appendChild(h('tr', null,
          h('td', null,
            h('button', { type: 'button', className: 'link-btn-adm', onclick: function () { openMember(q.member.id); } }, q.member.name),
            h('small', { className: 'muted block' }, q.member.club + ' · ' + fmtPhone(q.member.tel))),
          h('td', { className: 'nowrap' }, fmtDate(q.start) + ' →', h('br'), fmtDate(q.end)),
          h('td', null, q.days + ' gün',
            h('small', { className: 'muted block' }, q.freeDays + ' ücretsiz' + (q.paidDays ? ', ' + q.paidDays + ' ücretli (' + q.costText + ')' : '') + ' · ' + q.odemeLabel)),
          h('td', null, q.sebepLabel, q.aciklama ? h('small', { className: 'muted block' }, q.aciklama) : null),
          h('td', null, h('span', { className: 'badge badge-fr-' + q.status }, statusText),
            q.adminNote ? h('small', { className: 'muted block' }, 'Not: ' + q.adminNote) : null),
          actions));
      });
    });
  }

  function decideFreeze(q, action, btn) {
    var note = '';
    if (action === 'reject') {
      note = window.prompt(q.member.name + ' için red sebebi (üye panelinde görünür):', '');
      if (note === null) return;
    } else if (!window.confirm(q.member.name + ' için ' + fmtDate(q.start) + ' – ' + fmtDate(q.end) + ' dondurması onaylansın mı?')) {
      return;
    }
    busy(btn, true);
    api('POST', '/freeze-requests/' + q.id + '/' + action, { note: note }).then(function (r) {
      busy(btn, false);
      if (!r.ok) return handleError(r);
      toast(action === 'approve' ? 'Dondurma onaylandı.' : 'Talep reddedildi.');
      loadFreezes();
      refreshNavCount();
    });
  }

  var ORDER_LABEL = { beklemede: 'Ödeme bekliyor', odendi: 'Ödendi', iptal: 'İptal' };
  var ORDER_BADGE = { beklemede: 'fr-beklemede', odendi: 'fr-onaylandi', iptal: 'fr-iptal' };
  function loadOrders() {
    api('GET', '/trainer-orders').then(function (r) {
      if (!r.ok) return handleError(r);
      var tb = document.getElementById('order-rows');
      tb.innerHTML = '';
      if (!r.data.orders.length) tb.appendChild(h('tr', null, h('td', { colSpan: 6, className: 'empty' }, 'Henüz seans paketi talebi yok.')));
      r.data.orders.forEach(function (o) {
        var actions = h('div', { className: 'actions' });
        if (o.status === 'beklemede') {
          actions.appendChild(h('button', { type: 'button', className: 'adm-btn adm-btn-sm', onclick: function () { decideOrder(o, 'odendi', this); } }, 'Ödendi'));
          actions.appendChild(h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { decideOrder(o, 'iptal', this); } }, 'İptal et'));
        }
        tb.appendChild(h('tr', null,
          h('td', null, h('button', { type: 'button', className: 'link-btn-adm', onclick: function () { openMember(o.member.id); } }, o.member.name), h('small', { className: 'muted block' }, fmtPhone(o.member.tel))),
          h('td', { className: 'nowrap' }, fmtDate(o.createdAt)), h('td', null, o.sessions + ' seans'),
          h('td', { className: 'num' }, '₺' + o.price.toLocaleString('tr-TR')),
          h('td', null, h('span', { className: 'badge badge-' + ORDER_BADGE[o.status] }, ORDER_LABEL[o.status])), h('td', null, actions)));
      });
    });
  }
  function decideOrder(o, status, btn) {
    if (!window.confirm(o.member.name + ', ' + o.sessions + ' seans: ' + (status === 'odendi' ? 'ödeme alındı mı?' : 'talep iptal edilsin mi?'))) return;
    busy(btn, true);
    api('PUT', '/trainer-orders/' + o.id, { status: status }).then(function (r) {
      busy(btn, false);
      if (!r.ok) return handleError(r);
      toast(status === 'odendi' ? 'Ödeme işlendi, seanslar açıldı.' : 'Talep iptal edildi.');
      loadOrders();
      refreshNavCount();
    });
  }

  function loadApplications() {
    var st = document.getElementById('app-status').value;
    api('GET', '/trainer-applications' + (st ? '?status=' + st : '')).then(function (r) {
      if (!r.ok) return handleError(r);
      var list = document.getElementById('app-list');
      list.innerHTML = '';
      if (!r.data.applications.length) list.appendChild(h('p', { className: 'muted' }, 'Bu durumda başvuru yok.'));
      r.data.applications.forEach(function (a) {
        var sel = h('select', { 'aria-label': a.adsoyad + ' başvurusunun durumu', onchange: function () {
          var s = this;
          api('PUT', '/trainer-applications/' + a.id, { status: s.value }).then(function (res) {
            if (!res.ok) return handleError(res);
            toast('Başvuru durumu: ' + APP_LABEL[s.value]);
            refreshNavCount();
          });
        } });
        Object.keys(APP_LABEL).forEach(function (k) { sel.appendChild(h('option', { value: k, selected: k === a.status }, APP_LABEL[k])); });
        var specs = a.uzmanlik.slice(0, 2).join(', ') + (a.uzmanlik.length > 2 ? ' +' + (a.uzmanlik.length - 2) : '');
        list.appendChild(h('details', { className: 'app' },
          h('summary', null,
            h('span', { className: 'app-name' }, a.adsoyad),
            h('span', { className: 'muted app-meta' }, specs + ' · ' + (a.deneyim ? a.deneyim + ' yıl' : 'Yeni mezun')),
            h('span', { className: 'badge badge-app-' + a.status }, APP_LABEL[a.status]),
            h('span', { className: 'muted nowrap' }, fmtDate(a.createdAt))),
          h('div', { className: 'app-body' },
            h('dl', { className: 'app-dl' },
              h('div', null, h('dt', null, 'Telefon'), h('dd', null, h('a', { href: 'tel:' + a.tel }, fmtPhone(a.tel)))),
              h('div', null, h('dt', null, 'E-posta'), h('dd', null, h('a', { href: 'mailto:' + a.email }, a.email))),
              h('div', null, h('dt', null, 'Kulüp tercihi'), h('dd', null, a.tercih)),
              h('div', null, h('dt', null, 'Uzmanlık'), h('dd', null, a.uzmanlik.join(', '))),
              h('div', null, h('dt', null, 'Sertifikalar'), h('dd', { className: 'pre' }, a.sertifika)),
              a.note ? h('div', null, h('dt', null, 'Not'), h('dd', { className: 'pre' }, a.note)) : null),
            h('div', { className: 'app-actions' },
              h('label', null, 'Durum ', sel),
              h('button', { type: 'button', className: 'adm-btn adm-btn-danger adm-btn-sm', onclick: function () {
                if (!window.confirm(a.adsoyad + ' başvurusu kalıcı olarak silinsin mi?')) return;
                api('DELETE', '/trainer-applications/' + a.id).then(function (res) {
                  if (!res.ok) return handleError(res);
                  toast('Başvuru silindi.');
                  loadApplications();
                  refreshNavCount();
                });
              } }, 'Sil')))));
      });
    });
  }


  /* ---------- Üyeler ---------- */

  var filters = document.getElementById('filters');
  var memberPage = 1;
  var searchTimer;

  filters.addEventListener('submit', function (e) { e.preventDefault(); memberPage = 1; loadMembers(); });
  filters.addEventListener('change', function () { memberPage = 1; loadMembers(); });
  document.getElementById('q').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { memberPage = 1; loadMembers(); }, 250);
  });

  function loadMembers() {
    var p = new URLSearchParams();
    ['q', 'status', 'plan', 'city'].forEach(function (k) { var v = filters.elements[k].value.trim(); if (v) p.set(k, v); });
    p.set('page', memberPage);
    api('GET', '/members?' + p.toString()).then(function (r) {
      if (!r.ok) return handleError(r);
      var d = r.data;
      memberPage = d.page;
      document.getElementById('member-count').textContent = d.total + ' üye bulundu';
      var tb = document.getElementById('member-rows');
      tb.innerHTML = '';
      if (!d.members.length) tb.appendChild(h('tr', null, h('td', { className: 'empty', colSpan: 7 }, 'Bu filtrelere uyan üye yok.')));
      d.members.forEach(function (m) {
        tb.appendChild(h('tr', null,
          h('td', null, h('span', { className: 'who' }, m.ad + ' ' + m.soyad, h('small', null, m.email))),
          h('td', { className: 'nowrap' }, fmtPhone(m.tel)),
          h('td', null, m.plan),
          h('td', null, m.city + ', ' + m.district),
          h('td', null, badge(m.status)),
          h('td', { className: 'nowrap' }, fmtDate(m.created_at)),
          h('td', null, h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { openMember(m.id); } }, 'Düzenle'))));
      });
      var pager = document.getElementById('pager');
      pager.innerHTML = '';
      if (d.pages > 1) {
        pager.appendChild(h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', disabled: d.page <= 1, onclick: function () { memberPage--; loadMembers(); } }, '‹ Önceki'));
        pager.appendChild(h('span', { className: 'muted' }, d.page + ' / ' + d.pages));
        pager.appendChild(h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', disabled: d.page >= d.pages, onclick: function () { memberPage++; loadMembers(); } }, 'Sonraki ›'));
      }
    });
  }

  /* ---------- Üye düzenleme ---------- */

  var dlg = document.getElementById('member-dialog');
  var mForm = document.getElementById('member-form');
  var mMsg = document.getElementById('md-msg');
  var currentMemberId = null;

  function fillClubSelect(planId, keep) {
    var sel = mForm.elements.kulup;
    var plan = planById(planId);
    sel.innerHTML = '';
    sel.appendChild(h('option', { value: '' }, 'Kulüp seç'));
    catalog.cities.forEach(function (c) {
      var clubs = c.clubs.filter(function (k) { return !plan || plan.types.indexOf(k.type) > -1; });
      if (!clubs.length) return;
      var g = h('optgroup', { label: c.label });
      clubs.forEach(function (k) { g.appendChild(h('option', { value: k.id }, k.district + ' (' + k.typeLabel + ')')); });
      sel.appendChild(g);
    });
    sel.value = keep || '';
  }

  mForm.elements.paket.addEventListener('change', function () { fillClubSelect(this.value, mForm.elements.kulup.value); });

  function openMember(id) {
    loadCatalog().then(function () { return api('GET', '/members/' + id); }).then(function (r) {
      if (!r.ok) return handleError(r);
      var m = r.data.member;
      currentMemberId = m.id;
      formErrors(mForm, {});
      mMsg.textContent = '';
      document.getElementById('md-title').textContent = m.ad + ' ' + m.soyad;
      document.getElementById('md-meta').textContent = 'Üye no ' + m.id + ' · Kayıt ' + fmtDate(m.createdAt) +
        ' · Taahhüt bitişi ' + fmtDate(m.commitmentEnd) + ' · Açık oturum: ' + m.activeSessions +
        (m.cancelRequestedAt ? ' · İptal bildirimi var, son gün ' + fmtDate(m.cancelDate) : '');
      fillSelect(mForm.elements.paket, catalog.plans.map(function (p) { return { value: p.id, label: p.name + ' (' + p.priceText + ')' }; }));
      var f = mForm.elements;
      f.ad.value = m.ad; f.soyad.value = m.soyad; f.email.value = m.email; f.tel.value = fmtPhone(m.tel);
      f.dogum.value = m.dogum; f.paket.value = m.paket; f.status.value = m.status;
      f.kampanya.checked = m.kampanya; f.note.value = m.note || '';
      fillClubSelect(m.paket, m.kulup);
      document.getElementById('md-sessions').disabled = !m.activeSessions;
      if (!dlg.open) dlg.showModal();
      f.ad.focus();
    });
  }

  dlg.addEventListener('click', function (e) {
    if (e.target === dlg || e.target.hasAttribute('data-close')) dlg.close();
  });

  function refreshAfterMemberChange() {
    var view = location.hash.slice(1);
    if (view === 'uyeler') loadMembers(); else if (view === 'kulupler') loadCatalog(true).then(renderClubs);
    else if (view === '' || view === 'ozet') renderStats();
    catalog = null;
  }

  mForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = mForm.elements;
    var btn = mForm.querySelector('[type=submit]');
    busy(btn, true);
    api('PUT', '/members/' + currentMemberId, {
      ad: f.ad.value, soyad: f.soyad.value, email: f.email.value, tel: f.tel.value, dogum: f.dogum.value,
      paket: f.paket.value, kulup: f.kulup.value, status: f.status.value, kampanya: f.kampanya.checked, note: f.note.value
    }).then(function (r) {
      busy(btn, false);
      if (!r.ok) { if (!formErrors(mForm, r.data.fields)) mMsg.textContent = r.data.error || 'Kaydedilemedi.'; return; }
      dlg.close();
      toast('Üye bilgileri kaydedildi.');
      refreshAfterMemberChange();
    });
  });

  document.getElementById('md-sessions').addEventListener('click', function () {
    var btn = this;
    busy(btn, true);
    api('POST', '/members/' + currentMemberId + '/end-sessions', {}).then(function (r) {
      busy(btn, false);
      if (!r.ok) return handleError(r);
      btn.disabled = true;
      toast(r.data.ended + ' oturum kapatıldı.');
    });
  });

  document.getElementById('md-delete').addEventListener('click', function () {
    var name = document.getElementById('md-title').textContent;
    if (!window.confirm(name + ' adlı üye kalıcı olarak silinsin mi? Bu işlem geri alınamaz.\n\nÜyeliği yalnızca sonlandırmak istiyorsan durumunu "İptal" yap.')) return;
    api('DELETE', '/members/' + currentMemberId).then(function (r) {
      if (!r.ok) return handleError(r);
      dlg.close();
      toast('Üye silindi.');
      refreshAfterMemberChange();
    });
  });

  /* ---------- Dersler ve misafirler (server/bookings.js) ---------- */

  var classForm = document.getElementById('class-form');
  var classFilter = document.getElementById('cl-club');
  var editingClass = null;

  function fmtDateTime(s) { return new Date(s + ':00').toLocaleString('tr-TR', { day: 'numeric', month: 'short', weekday: 'short', hour: '2-digit', minute: '2-digit' }); }

  function renderClasses() {
    var clubs = allClubs().map(function (k) { return { value: k.id, label: k.city + ', ' + k.district }; });
    var chosen = classForm.elements.club_id.value;
    fillSelect(classForm.elements.club_id, clubs);
    if (!chosen && clubs.length) classForm.elements.club_id.value = clubs[0].value;
    fillSelect(classFilter, clubs, true);
    loadClasses();
    loadGuests();
  }

  function loadClasses() {
    api('GET', '/classes' + (classFilter.value ? '?club=' + encodeURIComponent(classFilter.value) : '')).then(function (r) {
      if (!r.ok) return handleError(r);
      var tb = document.getElementById('class-rows');
      tb.innerHTML = '';
      if (!r.data.classes.length) tb.appendChild(h('tr', null, h('td', { colSpan: 5, className: 'empty' }, 'Yaklaşan ders yok.')));
      r.data.classes.forEach(function (c) {
        tb.appendChild(h('tr', null,
          h('td', { className: 'nowrap' }, fmtDateTime(c.starts_at), h('small', { className: 'muted block' }, c.duration + ' dk')),
          h('td', null, h('strong', null, c.title), h('small', { className: 'muted block' }, c.kindLabel + (c.trainer ? ' · ' + c.trainer : ''))),
          h('td', null, c.club),
          h('td', { className: 'num' }, c.reserved + ' / ' + c.capacity),
          h('td', null, h('div', { className: 'actions' },
            c.reserved ? h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { toggleParticipants(c, this); } }, 'Katılımcılar') : null,
            h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { editClass(c); } }, 'Düzenle'),
            h('button', { type: 'button', className: 'adm-btn adm-btn-danger adm-btn-sm', onclick: function () { deleteClass(c); } }, 'Sil')))));
      });
    });
  }
  classFilter.addEventListener('change', loadClasses);

  function toggleParticipants(c, btn) {
    var row = btn.closest('tr');
    if (row.nextSibling && row.nextSibling.className === 'participants') { row.nextSibling.remove(); return; }
    busy(btn, true);
    api('GET', '/classes/' + c.id).then(function (r) {
      busy(btn, false);
      if (!r.ok) return handleError(r);
      var names = r.data.participants.map(function (m) { return m.ad + ' ' + m.soyad + ' (' + fmtPhone(m.tel) + ')'; }).join(', ');
      row.after(h('tr', { className: 'participants' }, h('td', { colSpan: 5 }, names || 'Rezervasyon yok.')));
    });
  }

  function editClass(c) {
    editingClass = c ? c.id : null;
    formErrors(classForm, {});
    if (c) ['kind', 'title', 'club_id', 'trainer', 'starts_at', 'duration', 'capacity'].forEach(function (k) { classForm.elements[k].value = c[k]; });
    else { classForm.elements.title.value = ''; classForm.elements.weeks.value = 1; }
    document.getElementById('cf-title-h').textContent = c ? 'Dersi düzenle' : 'Yeni ders';
    document.getElementById('cf-submit').textContent = c ? 'Kaydet' : 'Dersi ekle';
    document.getElementById('cf-cancel').hidden = !c;
    document.getElementById('cf-weeks-box').hidden = !!c;
    if (c) classForm.elements.title.focus();
  }
  document.getElementById('cf-cancel').addEventListener('click', function () { editClass(null); });

  classForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var body = {};
    ['kind', 'title', 'club_id', 'trainer', 'starts_at', 'duration', 'capacity', 'weeks'].forEach(function (k) { body[k] = classForm.elements[k].value; });
    var btn = document.getElementById('cf-submit');
    busy(btn, true);
    api(editingClass ? 'PUT' : 'POST', '/classes' + (editingClass ? '/' + editingClass : ''), body).then(function (r) {
      busy(btn, false);
      if (!r.ok) return handleError(r, classForm);
      toast(editingClass ? 'Ders kaydedildi.' : r.data.created + ' ders eklendi.');
      editClass(null);
      loadClasses();
    });
  });

  function deleteClass(c) {
    if (!window.confirm(c.title + ' (' + fmtDateTime(c.starts_at) + ') silinsin mi?' + (c.reserved ? ' ' + c.reserved + ' üyenin rezervasyonu da silinir.' : ''))) return;
    api('DELETE', '/classes/' + c.id).then(function (r) {
      if (!r.ok) return handleError(r);
      if (editingClass === c.id) editClass(null);
      toast('Ders silindi.');
      loadClasses();
    });
  }

  function loadGuests() {
    api('GET', '/guests').then(function (r) {
      if (!r.ok) return handleError(r);
      var tb = document.getElementById('guest-rows');
      tb.innerHTML = '';
      if (!r.data.guests.length) tb.appendChild(h('tr', null, h('td', { colSpan: 5, className: 'empty' }, 'Beklenen misafir yok.')));
      r.data.guests.forEach(function (g) {
        tb.appendChild(h('tr', null, h('td', { className: 'nowrap' }, fmtDate(g.date)), h('td', null, g.name),
          h('td', null, h('button', { type: 'button', className: 'link-btn-adm', onclick: function () { openMember(g.member.id); } }, g.member.name)),
          h('td', null, g.club), h('td', { className: 'num' }, g.fee ? '₺' + g.fee : 'Ücretsiz')));
      });
    });
  }

  /* ---------- Paketler ---------- */

  function field(label, input, hint) {
    return h('div', { className: 'f' }, h('label', { htmlFor: input.id }, label), input, hint ? h('p', { className: 'f-hint' }, hint) : null, h('p', { className: 'f-err', hidden: true }));
  }

  function renderPlans() {
    var wrap = document.getElementById('plan-forms');
    wrap.innerHTML = '';
    catalog.plans.forEach(function (p) {
      var id = function (n) { return 'pl-' + p.id + '-' + n; };
      var typeBoxes = h('fieldset', { className: 'chk-group' }, h('legend', null, 'Girilebilen kulüp türleri'));
      Object.keys(catalog.typeLabels).forEach(function (t) {
        typeBoxes.appendChild(h('label', { className: 'chk' }, h('input', { type: 'checkbox', name: 'types', value: t, checked: p.types.indexOf(t) > -1 }), catalog.typeLabels[t]));
      });
      var access = h('select', { id: id('access'), name: 'access' });
      Object.keys(ACCESS_LABEL).forEach(function (a) { access.appendChild(h('option', { value: a, selected: p.access === a }, ACCESS_LABEL[a])); });

      var form = h('form', { className: 'card', noValidate: true },
        h('div', { className: 'plan-form-head' }, h('h2', null, p.name), h('span', { className: 'muted small' }, p.members + ' üye')),
        field('Paket adı', h('input', { id: id('name'), name: 'name', value: p.name, maxLength: 40, required: true })),
        field('Aylık fiyat (TL)', h('input', { id: id('price'), name: 'price', type: 'number', min: 0, step: '0.01', value: p.price, required: true }), 'Şu an ' + p.priceText),
        field('Kısa açıklama', h('input', { id: id('tagline'), name: 'tagline', value: p.tagline, maxLength: 120 })),
        field('Özellikler', h('textarea', { id: id('features'), name: 'features', rows: 4, value: p.features.join('\n') }), 'Her satıra bir özellik (en fazla 8).'),
        field('Kulüp kuralı', h('textarea', { id: id('rule'), name: 'rule', rows: 3, value: p.rule }), 'Üyelik formunun 2. adımında görünür.'),
        field('Görsel adresi', h('input', { id: id('img'), name: 'img', type: 'url', value: p.img })),
        h('div', { className: 'f', dataset: { field: 'types' } }, typeBoxes, h('p', { className: 'f-err', hidden: true })),
        field('Salon erişimi', access),
        h('div', null, h('button', { type: 'submit', className: 'adm-btn' }, 'Kaydet'))
      );
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var el = form.elements;
        var btn = form.querySelector('[type=submit]');
        busy(btn, true);
        api('PUT', '/plans/' + p.id, {
          name: el.name.value, price: el.price.value === '' ? NaN : Number(el.price.value), tagline: el.tagline.value,
          features: el.features.value.split('\n'), rule: el.rule.value, img: el.img.value, access: el.access.value,
          types: Array.prototype.filter.call(form.querySelectorAll('input[name=types]'), function (c) { return c.checked; }).map(function (c) { return c.value; })
        }).then(function (r) {
          busy(btn, false);
          if (!r.ok) return handleError(r, form);
          formErrors(form, {});
          toast(el.name.value.trim() + ' paketi kaydedildi.');
          loadCatalog(true).then(renderPlans);
        });
      });
      wrap.appendChild(form);
    });
  }

  /* ---------- Şehir ve kulüpler ---------- */

  var clubAdd = document.getElementById('club-add');
  var cityAdd = document.getElementById('city-add');

  function typeOptions(sel, current) {
    sel.innerHTML = '';
    Object.keys(catalog.typeLabels).forEach(function (t) { sel.appendChild(h('option', { value: t, selected: t === current }, catalog.typeLabels[t])); });
  }
  function cityOptions(sel, current) {
    sel.innerHTML = '';
    catalog.cities.forEach(function (c) { sel.appendChild(h('option', { value: c.id, selected: c.id === current }, c.label)); });
  }

  function renderClubs() {
    cityOptions(clubAdd.elements.city_id, clubAdd.elements.city_id.value);
    if (!clubAdd.elements.type.options.length) typeOptions(clubAdd.elements.type, 'kulup');

    var list = document.getElementById('city-list');
    list.innerHTML = '';
    catalog.cities.forEach(function (c) {
      var members = c.clubs.reduce(function (n, k) { return n + k.members; }, 0);
      var tbody = h('tbody');
      var sec = h('section', { className: 'city' },
        h('div', { className: 'city-head' },
          h('h2', null, c.label + ' ', h('span', { className: 'muted small' }, c.clubs.length + ' kulüp · ' + members + ' üye')),
          h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { renameCity(c); } }, 'Adını değiştir'),
          h('button', { type: 'button', className: 'adm-btn adm-btn-danger adm-btn-sm', onclick: function () { deleteCity(c); } }, 'Şehri sil')),
        h('div', { className: 'tbl-wrap' }, h('table', { className: 'tbl' },
          h('thead', null, h('tr', null, h('th', null, 'Kulüp'), h('th', null, 'Tür'), h('th', { className: 'num' }, 'Üye'), h('th', null, h('span', { className: 'sr-only' }, 'İşlem')))),
          tbody)));
      if (!c.clubs.length) tbody.appendChild(h('tr', null, h('td', { className: 'empty', colSpan: 4 }, 'Bu şehirde henüz kulüp yok.')));
      c.clubs.forEach(function (k) { tbody.appendChild(clubRow(k)); });
      list.appendChild(sec);
    });
  }

  function clubRow(k) {
    var row = h('tr', null,
      h('td', null, h('strong', null, k.district), ' ', k.assumed ? h('span', { className: 'badge badge-assumed', title: 'Henüz onaylanmamış örnek veri' }, 'örnek') : null),
      h('td', null, h('span', { className: 'badge badge-type' }, k.typeLabel)),
      h('td', { className: 'num' }, k.members),
      h('td', null, h('div', { className: 'actions' },
        h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { row.replaceWith(clubEditRow(k, row)); } }, 'Düzenle'),
        h('button', { type: 'button', className: 'adm-btn adm-btn-danger adm-btn-sm', onclick: function () { deleteClub(k); } }, 'Sil'))));
    return row;
  }

  function clubEditRow(k, original) {
    var uid = 'ce-' + k.id;
    var type = h('select', { id: uid + '-type', name: 'type' }); typeOptions(type, k.type);
    var city = h('select', { id: uid + '-city', name: 'city_id' }); cityOptions(city, k.city_id);
    var form = h('form', { noValidate: true, className: 'club-edit-row' },
      field('Semt / salon adı', h('input', { id: uid + '-district', name: 'district', value: k.district, maxLength: 60 })),
      field('Tür', type),
      field('Şehir', city),
      h('label', { className: 'chk' }, h('input', { type: 'checkbox', name: 'assumed', checked: k.assumed }), 'Örnek veri'),
      h('div', { className: 'actions' },
        h('button', { type: 'submit', className: 'adm-btn adm-btn-sm' }, 'Kaydet'),
        h('button', { type: 'button', className: 'adm-btn adm-btn-ghost adm-btn-sm', onclick: function () { row.replaceWith(original); } }, 'Vazgeç')));
    var row = h('tr', { className: 'club-edit' }, h('td', { colSpan: 4 }, form));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var el = form.elements;
      api('PUT', '/clubs/' + k.id, { district: el.district.value, type: el.type.value, city_id: el.city_id.value, assumed: el.assumed.checked }).then(function (r) {
        if (!r.ok) return handleError(r, form);
        toast('Kulüp kaydedildi.');
        loadCatalog(true).then(renderClubs);
      });
    });
    setTimeout(function () { form.elements.district.focus(); });
    return row;
  }

  function deleteClub(k) {
    if (!window.confirm(k.district + ' kulübü silinsin mi?')) return;
    api('DELETE', '/clubs/' + k.id).then(function (r) {
      if (!r.ok) return handleError(r);
      toast('Kulüp silindi.');
      loadCatalog(true).then(renderClubs);
    });
  }

  function renameCity(c) {
    var label = window.prompt('Şehrin yeni adı:', c.label);
    if (label == null || label.trim() === c.label) return;
    api('PUT', '/cities/' + c.id, { label: label }).then(function (r) {
      if (!r.ok) return handleError(r);
      toast('Şehir adı güncellendi.');
      loadCatalog(true).then(renderClubs);
    });
  }

  function deleteCity(c) {
    if (!window.confirm(c.label + ' şehri silinsin mi?')) return;
    api('DELETE', '/cities/' + c.id).then(function (r) {
      if (!r.ok) return handleError(r);
      toast('Şehir silindi.');
      loadCatalog(true).then(renderClubs);
    });
  }

  clubAdd.addEventListener('submit', function (e) {
    e.preventDefault();
    var el = clubAdd.elements;
    api('POST', '/clubs', { city_id: el.city_id.value, district: el.district.value, type: el.type.value, assumed: el.assumed.checked }).then(function (r) {
      if (!r.ok) return handleError(r, clubAdd);
      formErrors(clubAdd, {});
      el.district.value = '';
      el.assumed.checked = false;
      toast('Kulüp eklendi.');
      loadCatalog(true).then(renderClubs);
    });
  });

  cityAdd.addEventListener('submit', function (e) {
    e.preventDefault();
    api('POST', '/cities', { label: cityAdd.elements.label.value }).then(function (r) {
      if (!r.ok) return handleError(r, cityAdd);
      formErrors(cityAdd, {});
      cityAdd.elements.label.value = '';
      toast('Şehir eklendi. Şimdi bu şehre kulüp ekleyebilirsin.');
      loadCatalog(true).then(function () { clubAdd.elements.city_id.value = r.data.id; renderClubs(); clubAdd.elements.city_id.value = r.data.id; });
    });
  });

  /* ---------- Hesabım ---------- */

  var pwForm = document.getElementById('pw-form');
  pwForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = pwForm.querySelector('[type=submit]');
    busy(btn, true);
    api('POST', '/password', { current: pwForm.elements.current.value, next: pwForm.elements.next.value }).then(function (r) {
      busy(btn, false);
      if (!r.ok) return handleError(r, pwForm);
      formErrors(pwForm, {});
      pwForm.reset();
      toast('Şifren değiştirildi.');
    });
  });

  /* ---------- Start ---------- */

  api('GET', '/me').then(function (r) { if (r.ok) showApp(r.data.admin); else showLogin(); });
})();
