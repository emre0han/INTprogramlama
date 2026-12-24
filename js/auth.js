/* EEMGYM — login, sign-up, password reset and member panel behaviour.
   Talks to the Express backend under /api (see server/). Passwords are only sent to the API,
   never stored in the browser. The in-progress plan / club choice is kept in sessionStorage. */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- API ---------- */

  /* Resolves to {ok, status, data}; network failures become status 0 with a Turkish message. */
  function api(path, body, method) {
    var opts = { method: method || (body !== undefined ? 'POST' : 'GET'), credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch('/api' + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data };
      });
    }, function () {
      return { ok: false, status: 0, data: { error: 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol et; site dosyadan açıldıysa "npm start" ile çalıştır.' } };
    });
  }

  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) { btn.setAttribute('data-label', btn.textContent); btn.textContent = label || 'Gönderiliyor…'; }
    else if (btn.hasAttribute('data-label')) btn.textContent = btn.getAttribute('data-label');
    btn.disabled = busy;
    btn.setAttribute('aria-busy', String(busy));
  }

  /* Shows server-side field errors next to the matching inputs; returns the first element. */
  function showFieldErrors(fields) {
    var first = null;
    Object.keys(fields || {}).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      showError(el, fields[id]);
      if (!first) first = el;
    });
    return first;
  }

  /* ---------- Data (loaded from /api/catalog) ---------- */

  var PLANS = {};
  var TYPE_LABEL = {};
  var CLUBS = {};
  var CITY_ORDER = [];

  function loadCatalog() {
    return api('/catalog').then(function (r) {
      if (!r.ok) throw new Error(r.data.error || 'Paket bilgileri yüklenemedi.');
      TYPE_LABEL = r.data.typeLabels;
      r.data.plans.forEach(function (p) {
        PLANS[p.id] = { name: p.name, price: p.priceText, types: p.types, rule: p.rule, img: p.img, tagline: p.tagline, features: p.features };
      });
      r.data.cities.forEach(function (c) {
        CLUBS[c.id] = { label: c.label, clubs: c.clubs };
        CITY_ORDER.push(c.id);
      });
      return r.data;
    });
  }

  function findClub(id) {
    for (var c in CLUBS) {
      for (var i = 0; i < CLUBS[c].clubs.length; i++) {
        if (CLUBS[c].clubs[i].id === id) return { city: c, club: CLUBS[c].clubs[i] };
      }
    }
    return null;
  }

  /* ---------- Storage (session only, never passwords) ---------- */

  var STORE_KEY = 'eemgym-signup';
  function loadDraft() {
    try { return JSON.parse(sessionStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveDraft(d) {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify({ paket: d.paket, sehir: d.sehir, kulup: d.kulup })); } catch (e) { /* storage blocked */ }
  }
  function clearDraft() {
    try { sessionStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
  }

  /* ---------- Validation ---------- */

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function phoneDigits(v) {
    var d = String(v).replace(/\D/g, '');
    if (d.indexOf('90') === 0 && d.length === 12) d = '0' + d.slice(2);
    if (d.length === 10 && d.charAt(0) === '5') d = '0' + d;
    return d;
  }
  function isTrMobile(v) { return /^05\d{9}$/.test(phoneDigits(v)); }
  function formatPhone(v) {
    var d = phoneDigits(v);
    if (!/^05\d{9}$/.test(d)) return v;
    return d.slice(0, 4) + ' ' + d.slice(4, 7) + ' ' + d.slice(7, 9) + ' ' + d.slice(9);
  }

  /* ---------- Birth date: parsing + limits (shared by validation and the picker) ---------- */

  var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  var WEEK_SHORT = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
  var WEEK_FULL = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
  var MIN_AGE = 16;   /* data-assumed: matches the hint on uye-ol.html */
  var MAX_AGE = 100;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }

  /* Latest allowed birth date = exactly MIN_AGE years ago; earliest = 1 January, MAX_AGE years ago. */
  function birthLimits() {
    var t = today();
    return {
      latest: new Date(t.getFullYear() - MIN_AGE, t.getMonth(), t.getDate()),
      earliest: new Date(t.getFullYear() - MAX_AGE, 0, 1)
    };
  }

  /* Accepts GG.AA.YYYY (or ISO from browser autofill). Returns {y,m,d,iso} or {error}. */
  function parseBday(v) {
    v = String(v).trim();
    var y, m, d, r;
    if ((r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v))) { y = +r[1]; m = +r[2]; d = +r[3]; }
    else if ((r = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v))) { d = +r[1]; m = +r[2]; y = +r[3]; }
    else return { error: 'format' };
    var dt = new Date(y, m - 1, d);
    if (m < 1 || m > 12 || dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return { error: 'invalid' };
    return { y: y, m: m, d: d, date: dt, iso: y + '-' + pad2(m) + '-' + pad2(d) };
  }
  function formatBday(y, m, d) { return pad2(d) + '.' + pad2(m) + '.' + y; }

  /* Validation message for the birth-date field; keeps the hidden ISO input in sync. */
  function bdayMessage(el) {
    var hidden = document.getElementById(el.id + '-iso');
    var v = el.value.trim();
    var msg = '';
    var p = null;
    if (!v) {
      msg = el.required ? 'Doğum tarihini yaz ya da takvimden seç.' : '';
    } else {
      p = parseBday(v);
      var L = birthLimits();
      if (p.error === 'format') msg = 'Tarihi GG.AA.YYYY biçiminde yaz; örnek: 15.03.1998.';
      else if (p.error === 'invalid') msg = 'Bu tarih takvimde yok; gün ve ayı kontrol et.';
      else if (p.date > today()) msg = 'Doğum tarihi bugünden sonra olamaz.';
      else if (p.date > L.latest) msg = MIN_AGE + ' yaşını doldurmadan üyelik başlatılamıyor.';
      else if (p.date < L.earliest) msg = 'Geçerli bir doğum tarihi yaz.';
    }
    if (hidden) hidden.value = (!msg && p && p.iso) ? p.iso : '';
    return msg;
  }

  function passwordChecks(v) {
    return {
      len: v.length >= 8,
      mix: /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(v) && /\d/.test(v),
      extra: /[A-ZÇĞİÖŞÜ]/.test(v) || /[^A-Za-z0-9ÇĞİÖŞÜçğıöşü]/.test(v)
    };
  }

  var LABELS = {
    'login-id': 'E-posta adresini veya telefon numaranı',
    'login-pass': 'Şifreni',
    'reset-email': 'E-posta adresini',
    city: 'Şehir',
    club: 'Kulüp',
    ad: 'Adını',
    soyad: 'Soyadını',
    email: 'E-posta adresini',
    tel: 'Cep telefonunu',
    bday: 'Doğum tarihini',
    pass: 'Bir şifre',
    pass2: 'Şifreni'
  };

  /* Returns '' when valid, otherwise a Turkish message. */
  function messageFor(el) {
    var v = el.type === 'checkbox' ? el.checked : el.value.trim();
    var kind = el.getAttribute('data-validate');

    if (el.type === 'checkbox') {
      if (el.required && !v) {
        return el.id === 'kvkk'
          ? 'Devam etmek için KVKK aydınlatma metnini okuduğunu onayla.'
          : 'Devam etmek için üyelik sözleşmesini kabul et.';
      }
      return '';
    }
    if (el.tagName === 'SELECT') {
      if (el.required && !v) return el.id === 'city' ? 'Bir şehir seç.' : 'Bir kulüp seç.';
      var opt = el.options[el.selectedIndex];
      if (opt && opt.disabled) return 'Bu kulüp seçtiğin pakete dahil değil; başka bir kulüp ya da Plus paketini seç.';
      return '';
    }
    if (kind === 'age') return bdayMessage(el);
    if (el.required && !v) {
      if (el.id === 'pass2') return 'Şifreni bir kez daha yaz.';
      return (LABELS[el.id] || 'Bu alanı') + ' yaz.';
    }
    if (!v) return '';

    if (kind === 'emailOrPhone') {
      if (v.indexOf('@') > -1) return EMAIL_RE.test(v) ? '' : 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com';
      return isTrMobile(v) ? '' : 'Geçerli bir e-posta ya da 05 ile başlayan 11 haneli telefon numarası yaz.';
    }
    if (el.type === 'email' && !EMAIL_RE.test(v)) return 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com';
    if (kind === 'phone' && !isTrMobile(v)) return 'Numara 05 ile başlamalı ve 11 hane olmalı.';
    if (kind === 'password') {
      var c = passwordChecks(el.value);
      if (!c.len) return 'Şifre en az 8 karakter olmalı.';
      if (!c.mix) return 'Şifrede en az bir harf ve bir rakam olmalı.';
    }
    if (el.id === 'login-pass' && el.value.length < 8) return 'Şifre en az 8 karakter olur.';
    if (kind === 'match') {
      var other = document.getElementById(el.getAttribute('data-match'));
      if (other && other.value !== el.value) return 'Şifreler aynı değil.';
    }
    if (el.getAttribute('data-filter') === 'name') {
      if (/[^\p{L}\s'-]/u.test(v)) return 'Yalnızca harf kullanabilirsin.';
      if (v.length > 20) return 'En fazla 20 karakter yazabilirsin.';
    }
    if ((el.id === 'ad' || el.id === 'soyad') && v.length < 2) return 'En az 2 harf yaz.';
    return '';
  }

  function showError(el, msg) {
    var err = document.getElementById(el.id + '-err');
    if (msg) {
      el.setAttribute('aria-invalid', 'true');
      if (err) { err.textContent = msg; err.hidden = false; }
    } else {
      el.removeAttribute('aria-invalid');
      if (err) { err.textContent = ''; err.hidden = true; }
    }
  }

  function validate(el) {
    var msg = messageFor(el);
    showError(el, msg);
    return !msg;
  }

  /* ---------- Input filters: block characters a field can never accept ---------- */
  // Phone: digits only, max 11 (0 + 10), grouped as "0532 123 45 67" while typing.
  // Name: letters (Turkish included), space, hyphen, apostrophe; max 20.
  function groupPhone(d) {
    var parts = [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)];
    return parts.filter(Boolean).join(' ');
  }
  function normalizePhoneDigits(raw) {
    var d = String(raw).replace(/\D/g, '');
    if (d.indexOf('90') === 0 && d.length >= 12) d = '0' + d.slice(2); // pasted +90 …
    else if (d.charAt(0) === '5') d = '0' + d;                          // typed without leading 0
    return d.slice(0, 11);
  }
  function initInputFilters(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('[data-filter]'), function (el) {
      var kind = el.getAttribute('data-filter');
      el.addEventListener('input', function () {
        var before = el.value;
        var caret = el.selectionStart == null ? before.length : el.selectionStart;
        var next, newCaret;
        if (kind === 'phone') {
          // keep the caret after the same number of digits it was after
          var digitsBeforeCaret = before.slice(0, caret).replace(/\D/g, '').length;
          var d = normalizePhoneDigits(before);
          if (d.length > String(before).replace(/\D/g, '').length) digitsBeforeCaret++; // auto-added 0
          next = groupPhone(d);
          newCaret = 0;
          for (var seen = 0; newCaret < next.length && seen < digitsBeforeCaret; newCaret++) {
            if (/\d/.test(next.charAt(newCaret))) seen++;
          }
        } else {
          var keptBeforeCaret = before.slice(0, caret).replace(/[^\p{L}\s'-]/gu, '');
          next = before.replace(/[^\p{L}\s'-]/gu, '').slice(0, 20);
          newCaret = Math.min(keptBeforeCaret.length, next.length);
          if (next !== before) {
            showError(el, (el.id === 'soyad' ? 'Soyadında' : 'Adında') + ' yalnızca harf kullanabilirsin.');
          } else if (el.getAttribute('aria-invalid') === 'true' && !messageFor(el)) {
            showError(el, '');
          }
        }
        if (next !== before) {
          el.value = next;
          try { el.setSelectionRange(newCaret, newCaret); } catch (e) {}
        }
      });
    });
  }

  /* Validate on blur; once a field has shown an error, re-check it as the user types. */
  function wireLiveValidation(scope) {
    var fields = scope.querySelectorAll('input, select');
    Array.prototype.forEach.call(fields, function (el) {
      if (!el.id || el.type === 'radio') return;
      var touched = false;
      el.addEventListener('blur', function () {
        if (el.type === 'checkbox') return;
        if (!el.value && !touched) return; // don't scold an untouched empty field on a passing tab
        touched = true;
        if (el.getAttribute('data-validate') === 'phone' && isTrMobile(el.value)) el.value = formatPhone(el.value);
        validate(el);
      });
      el.addEventListener('input', function () { touched = true; if (el.hasAttribute('aria-invalid')) validate(el); });
      el.addEventListener('change', function () {
        touched = true;
        if (el.type === 'checkbox' || el.tagName === 'SELECT') validate(el);
      });
    });
  }

  /* Validate every field in scope; focus the first invalid one. */
  function validateAll(scope) {
    var fields = scope.querySelectorAll('input[required], select[required], input[data-validate]');
    var first = null;
    Array.prototype.forEach.call(fields, function (el) {
      if (el.disabled && el.tagName !== 'SELECT') return;
      if (!validate(el) && !first) first = el;
    });
    if (first) first.focus();
    return !first;
  }

  /* ---------- Birth-date mask + picker (year → month → day) ---------- */

  function initBirthPicker(input) {
    if (!input) return;
    var wrap = input.closest('.date-wrap');
    var trigger = wrap.querySelector('.date-trigger');
    var dp = wrap.querySelector('.dp');
    var backdrop = wrap.querySelector('.dp-backdrop');
    var body = dp.querySelector('.dp-body');
    var crumbs = dp.querySelector('.dp-crumbs');
    var navPrev = dp.querySelector('.dp-nav[data-dir="-1"]');
    var navNext = dp.querySelector('.dp-nav[data-dir="1"]');
    var closeBtn = dp.querySelector('.dp-close');
    var PAGE = 20;

    var L, maxY, minY;
    var view = 'year', pageTop = 0, viewYear = 0, viewMonth = 0;
    var focusYear = 0, focusMonth = 0, focusDay = 1;

    /* --- typing mask: GG.AA.YYYY --- */
    input.addEventListener('input', function (e) {
      var raw = input.value;
      var iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
      if (iso) { input.value = iso[3] + '.' + iso[2] + '.' + iso[1]; return; }
      var caret = input.selectionStart == null ? raw.length : input.selectionStart;
      var digitsBefore = raw.slice(0, caret).replace(/\D/g, '').length;
      var d = raw.replace(/\D/g, '').slice(0, 8);
      var out = d.slice(0, 2) + (d.length > 2 ? '.' + d.slice(2, 4) : '') + (d.length > 4 ? '.' + d.slice(4) : '');
      var typingForward = e.inputType === 'insertText' && caret === raw.length;
      if (typingForward && (d.length === 2 || d.length === 4)) out += '.';
      if (out === raw) return;
      input.value = out;
      var pos = 0, seen = 0;
      while (pos < out.length && seen < digitsBefore) { if (/\d/.test(out[pos])) seen++; pos++; }
      if (typingForward) pos = out.length;
      try { input.setSelectionRange(pos, pos); } catch (err) { /* not focused */ }
    });

    function selected() {
      var p = parseBday(input.value);
      return p.error ? null : p;
    }
    function pageTopFor(y) { return maxY - Math.floor((maxY - y) / PAGE) * PAGE; }
    function inRange(dt) { return dt >= L.earliest && dt <= L.latest; }
    function monthEnabled(y, m) {
      return new Date(y, m + 1, 0) >= L.earliest && new Date(y, m, 1) <= L.latest;
    }

    function cell(label, opts) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dp-cell';
      b.textContent = label;
      b.tabIndex = -1;
      if (opts.aria) b.setAttribute('aria-label', opts.aria);
      if (opts.disabled) b.disabled = true;
      b.setAttribute('aria-pressed', opts.pressed ? 'true' : 'false');
      if (opts.key != null) b.setAttribute('data-key', opts.key);
      return b;
    }

    function crumbBtn(text, aria, go) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dp-crumb';
      b.textContent = text;
      b.setAttribute('aria-label', aria);
      b.addEventListener('click', go);
      return b;
    }
    function crumbText(text) {
      var s = document.createElement('span');
      s.className = 'dp-crumb';
      s.textContent = text;
      return s;
    }
    function sep() {
      var s = document.createElement('span');
      s.className = 'dp-sep';
      s.setAttribute('aria-hidden', 'true');
      s.textContent = '›';
      return s;
    }

    function render(moveFocus, animate) {
      var sel = selected();
      body.innerHTML = '';
      crumbs.innerHTML = '';
      var grid = document.createElement('div');
      var focusKey;

      if (view === 'year') {
        var bottom = Math.max(minY, pageTop - PAGE + 1);
        crumbs.appendChild(crumbText(pageTop + ' – ' + bottom));
        navPrev.setAttribute('aria-label', 'Daha eski yıllar');
        navNext.setAttribute('aria-label', 'Daha yeni yıllar');
        navPrev.disabled = pageTop - PAGE < minY;
        navNext.disabled = pageTop >= maxY;
        grid.className = 'dp-grid years';
        grid.setAttribute('role', 'group');
        grid.setAttribute('aria-label', 'Yıl seç');
        for (var i = 0; i < PAGE; i++) {
          var y = pageTop - i;
          if (y < minY) { var blank = cell('', { disabled: true }); blank.classList.add('is-blank'); blank.setAttribute('aria-hidden', 'true'); grid.appendChild(blank); continue; }
          grid.appendChild(cell(String(y), { key: y, pressed: sel && sel.y === y }));
        }
        focusKey = focusYear;
      } else if (view === 'month') {
        crumbs.appendChild(crumbBtn(String(viewYear), 'Yıl seçimine dön, seçili yıl ' + viewYear, function () { view = 'year'; pageTop = pageTopFor(viewYear); focusYear = viewYear; render(true, true); }));
        crumbs.appendChild(sep());
        crumbs.appendChild(crumbText('Ay'));
        navPrev.setAttribute('aria-label', 'Önceki yıl');
        navNext.setAttribute('aria-label', 'Sonraki yıl');
        navPrev.disabled = viewYear - 1 < minY;
        navNext.disabled = viewYear + 1 > maxY;
        grid.className = 'dp-grid months';
        grid.setAttribute('role', 'group');
        grid.setAttribute('aria-label', viewYear + ' için ay seç');
        for (var m = 0; m < 12; m++) {
          grid.appendChild(cell(MONTHS[m], { key: m, disabled: !monthEnabled(viewYear, m), pressed: sel && sel.y === viewYear && sel.m === m + 1 }));
        }
        if (!monthEnabled(viewYear, focusMonth)) {
          for (var k = 0; k < 12; k++) { if (monthEnabled(viewYear, k)) { focusMonth = k; break; } }
        }
        focusKey = focusMonth;
      } else {
        crumbs.appendChild(crumbBtn(String(viewYear), 'Yıl seçimine dön, seçili yıl ' + viewYear, function () { view = 'year'; pageTop = pageTopFor(viewYear); focusYear = viewYear; render(true, true); }));
        crumbs.appendChild(sep());
        crumbs.appendChild(crumbBtn(MONTHS[viewMonth], 'Ay seçimine dön, seçili ay ' + MONTHS[viewMonth], function () { view = 'month'; focusMonth = viewMonth; render(true, true); }));
        navPrev.setAttribute('aria-label', 'Önceki ay');
        navNext.setAttribute('aria-label', 'Sonraki ay');
        navPrev.disabled = !monthEnabled(viewMonth === 0 ? viewYear - 1 : viewYear, (viewMonth + 11) % 12);
        navNext.disabled = !monthEnabled(viewMonth === 11 ? viewYear + 1 : viewYear, (viewMonth + 1) % 12);

        var week = document.createElement('div');
        week.className = 'dp-week';
        week.setAttribute('aria-hidden', 'true');
        WEEK_SHORT.forEach(function (w) { var s = document.createElement('span'); s.textContent = w; week.appendChild(s); });
        body.appendChild(week);

        grid.className = 'dp-grid days';
        grid.setAttribute('role', 'group');
        grid.setAttribute('aria-label', MONTHS[viewMonth] + ' ' + viewYear + ' için gün seç');
        var first = new Date(viewYear, viewMonth, 1);
        var offset = (first.getDay() + 6) % 7;
        var days = new Date(viewYear, viewMonth + 1, 0).getDate();
        for (var b = 0; b < offset; b++) { var bl = cell('', { disabled: true }); bl.classList.add('is-blank'); bl.setAttribute('aria-hidden', 'true'); grid.appendChild(bl); }
        for (var d = 1; d <= days; d++) {
          var dt = new Date(viewYear, viewMonth, d);
          grid.appendChild(cell(String(d), {
            key: d,
            disabled: !inRange(dt),
            pressed: sel && sel.y === viewYear && sel.m === viewMonth + 1 && sel.d === d,
            aria: d + ' ' + MONTHS[viewMonth] + ' ' + viewYear + ', ' + WEEK_FULL[(dt.getDay() + 6) % 7]
          }));
        }
        if (focusDay > days) focusDay = days;
        if (!inRange(new Date(viewYear, viewMonth, focusDay))) {
          for (var q = 1; q <= days; q++) { if (inRange(new Date(viewYear, viewMonth, q))) { focusDay = q; break; } }
        }
        focusKey = focusDay;
      }

      body.appendChild(grid);
      var target = grid.querySelector('[data-key="' + focusKey + '"]:not(:disabled)') || grid.querySelector('.dp-cell:not(:disabled)');
      if (target) target.tabIndex = 0;
      if (animate && !reduceMotion.matches) {
        body.classList.remove('is-anim'); void body.offsetWidth; body.classList.add('is-anim');
      }
      if (moveFocus && target) target.focus();
    }

    function open() {
      L = birthLimits();
      maxY = L.latest.getFullYear();
      minY = L.earliest.getFullYear();
      var sel = selected();
      if (sel && inRange(sel.date)) {
        view = 'day'; viewYear = sel.y; viewMonth = sel.m - 1; focusDay = sel.d;
      } else {
        view = 'year';
        focusYear = Math.min(maxY, Math.max(minY, today().getFullYear() - 28));
        pageTop = pageTopFor(focusYear);
      }
      dp.hidden = false;
      backdrop.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      render(true, false);
    }

    function close(returnTo) {
      if (dp.hidden) return;
      dp.hidden = true;
      backdrop.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (returnTo) returnTo.focus();
    }

    function choose(cellEl) {
      var key = Number(cellEl.getAttribute('data-key'));
      if (view === 'year') {
        viewYear = key; focusYear = key; view = 'month';
        var sel = selected();
        focusMonth = sel && sel.y === key ? sel.m - 1 : 0;
        render(true, true);
      } else if (view === 'month') {
        viewMonth = key; focusMonth = key; view = 'day';
        var s2 = selected();
        focusDay = s2 && s2.y === viewYear && s2.m === key + 1 ? s2.d : 1;
        render(true, true);
      } else {
        input.value = formatBday(viewYear, viewMonth + 1, key);
        validate(input);
        close(input);
      }
    }

    function page(dir) {
      if (view === 'year') {
        pageTop = dir < 0 ? pageTop - PAGE : Math.min(maxY, pageTop + PAGE);
        focusYear = Math.min(maxY, Math.max(minY, focusYear + dir * PAGE));
        if (focusYear > pageTop || focusYear <= pageTop - PAGE) focusYear = pageTop;
      } else if (view === 'month') {
        viewYear += dir;
      } else {
        viewMonth += dir;
        if (viewMonth < 0) { viewMonth = 11; viewYear--; }
        if (viewMonth > 11) { viewMonth = 0; viewYear++; }
      }
      render(false, true);
    }

    /* Arrow-key movement in value space, crossing pages/months where needed. */
    function move(delta) {
      if (view === 'year') {
        var ny = focusYear - delta;            /* grid runs newest → oldest */
        if (ny < minY || ny > maxY) return;
        focusYear = ny;
        if (ny > pageTop || ny <= pageTop - PAGE) pageTop = pageTopFor(ny);
      } else if (view === 'month') {
        var nm = focusMonth + delta, yy = viewYear;
        if (nm < 0) { nm += 12; yy--; }
        if (nm > 11) { nm -= 12; yy++; }
        if (yy < minY || yy > maxY || !monthEnabled(yy, nm)) return;
        viewYear = yy; focusMonth = nm;
      } else {
        var nd = new Date(viewYear, viewMonth, focusDay + delta);
        if (!inRange(nd)) return;
        viewYear = nd.getFullYear(); viewMonth = nd.getMonth(); focusDay = nd.getDate();
      }
      render(true, false);
    }

    trigger.addEventListener('click', function () {
      if (dp.hidden) open(); else close(trigger);
    });
    navPrev.addEventListener('click', function () { page(-1); });
    navNext.addEventListener('click', function () { page(1); });
    closeBtn.addEventListener('click', function () { close(trigger); });
    backdrop.addEventListener('click', function () { close(trigger); });

    body.addEventListener('click', function (e) {
      var c = e.target.closest('.dp-cell');
      if (c && !c.disabled) choose(c);
    });
    body.addEventListener('focusin', function (e) {
      var c = e.target.closest('.dp-cell');
      if (!c) return;
      var key = Number(c.getAttribute('data-key'));
      if (view === 'year') focusYear = key; else if (view === 'month') focusMonth = key; else focusDay = key;
    });

    dp.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(trigger); return; }
      if (!e.target.classList.contains('dp-cell')) return;
      var cols = view === 'year' ? 4 : (view === 'month' ? 3 : 7);
      var map = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols };
      if (map[e.key] != null) { e.preventDefault(); move(map[e.key]); return; }
      if (e.key === 'PageUp') { e.preventDefault(); if (!navPrev.disabled) { page(-1); render(true, false); } }
      if (e.key === 'PageDown') { e.preventDefault(); if (!navNext.disabled) { page(1); render(true, false); } }
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); open(); }
    });

    /* Close when focus leaves the picker (not when it re-renders), or on an outside click. */
    dp.addEventListener('focusout', function (e) {
      var to = e.relatedTarget;
      if (to && !dp.contains(to) && to !== trigger) close(null);
    });
    document.addEventListener('pointerdown', function (e) {
      if (dp.hidden) return;
      if (dp.contains(e.target) || trigger.contains(e.target)) return;
      close(null);
    });
  }

  /* ---------- Password show / hide ---------- */

  Array.prototype.forEach.call(document.querySelectorAll('.pass-toggle'), function (btn) {
    var input = document.getElementById(btn.getAttribute('aria-controls'));
    if (!input) return;
    btn.addEventListener('click', function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Şifreyi gizle' : 'Şifreyi göster');
      btn.textContent = show ? 'Gizle' : 'Göster';
    });
  });

  function focusHeading(h) {
    if (!h) return;
    h.focus({ preventScroll: true });
    var top = h.getBoundingClientRect().top + window.pageYOffset - 120;
    window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  }

  /* ---------- Login page ---------- */

  if (document.body.getAttribute('data-page') === 'login') {
    var loginView = document.getElementById('login-view');
    var resetView = document.getElementById('reset-view');
    var loginForm = document.getElementById('login-form');
    var resetForm = document.getElementById('reset-form');
    var status = document.getElementById('login-status');
    var openBtn = document.getElementById('forgot-open');
    var closeBtn = document.getElementById('forgot-close');

    wireLiveValidation(loginForm);
    wireLiveValidation(resetForm);

    /* Only same-site relative targets are followed after login. */
    var nextUrl = 'uye-paneli.html';
    try {
      var n = new URLSearchParams(window.location.search).get('next');
      if (n && /^[a-z0-9-]+\.html$/.test(n)) nextUrl = n;
    } catch (e) { /* ignore */ }

    /* Already signed in → straight to the panel. */
    api('/me').then(function (r) { if (r.ok) window.location.replace(nextUrl); });

    loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      status.textContent = '';
      if (!validateAll(loginForm)) return;
      var btn = loginForm.querySelector('[type="submit"]');
      var passEl = document.getElementById('login-pass');
      setBusy(btn, true, 'Giriş yapılıyor…');
      api('/auth/login', {
        id: document.getElementById('login-id').value.trim(),
        password: passEl.value,
        remember: document.getElementById('remember').checked
      }).then(function (r) {
        if (r.ok) { window.location.assign(nextUrl); return; }
        setBusy(btn, false);
        status.textContent = r.data.error || 'Giriş yapılamadı. Tekrar dene.';
        if (r.status === 401) { passEl.value = ''; passEl.focus(); }
      });
    });

    openBtn.addEventListener('click', function () {
      var id = document.getElementById('login-id').value.trim();
      var resetEmail = document.getElementById('reset-email');
      if (id.indexOf('@') > -1 && !resetEmail.value) resetEmail.value = id;
      loginView.hidden = true;
      resetView.hidden = false;
      openBtn.setAttribute('aria-expanded', 'true');
      focusHeading(document.getElementById('reset-title'));
    });

    closeBtn.addEventListener('click', function () {
      resetView.hidden = true;
      loginView.hidden = false;
      resetForm.hidden = false;
      document.getElementById('reset-done').hidden = true;
      openBtn.setAttribute('aria-expanded', 'false');
      openBtn.focus();
    });

    resetForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!validateAll(resetForm)) return;
      var btn = resetForm.querySelector('[type="submit"]');
      var email = document.getElementById('reset-email').value.trim();
      var rStatus = document.getElementById('reset-status');
      rStatus.textContent = '';
      setBusy(btn, true);
      api('/auth/forgot', { email: email }).then(function (r) {
        setBusy(btn, false);
        if (!r.ok) {
          var f = showFieldErrors(r.data.fields);
          if (f) f.focus(); else rStatus.textContent = r.data.error || 'Bağlantı gönderilemedi. Tekrar dene.';
          return;
        }
        document.getElementById('reset-done-email').textContent = email;
        resetForm.hidden = true;
        document.getElementById('reset-done').hidden = false;
        document.getElementById('reset-done-title').focus();
      });
    });
  }

  /* ---------- New password page (link from the reset e-mail) ---------- */

  if (document.body.getAttribute('data-page') === 'new-password') {
    var npForm = document.getElementById('np-form');
    var npStatus = document.getElementById('np-status');
    var npToken = '';
    try { npToken = new URLSearchParams(window.location.search).get('token') || ''; } catch (e) { npToken = ''; }

    function npInvalid() {
      document.getElementById('np-view').hidden = true;
      document.getElementById('np-expired').hidden = false;
      focusHeading(document.getElementById('np-expired-title'));
    }

    wireLiveValidation(npForm);
    if (!npToken) npInvalid();
    else api('/auth/reset/check', { token: npToken }).then(function (r) { if (r.ok && !r.data.valid) npInvalid(); });

    npForm.addEventListener('submit', function (e) {
      e.preventDefault();
      npStatus.textContent = '';
      if (!validateAll(npForm)) return;
      var btn = npForm.querySelector('[type="submit"]');
      setBusy(btn, true, 'Kaydediliyor…');
      api('/auth/reset', { token: npToken, sifre: document.getElementById('pass').value }).then(function (r) {
        setBusy(btn, false);
        document.getElementById('pass').value = '';
        document.getElementById('pass2').value = '';
        if (r.ok) {
          document.getElementById('np-view').hidden = true;
          document.getElementById('np-done').hidden = false;
          focusHeading(document.getElementById('np-done-title'));
          return;
        }
        var f = showFieldErrors(r.data.fields);
        if (f) { f.focus(); return; }
        if (r.status === 400) { npInvalid(); return; }
        npStatus.textContent = r.data.error || 'Şifre kaydedilemedi. Tekrar dene.';
      });
    });
  }

  /* ---------- Member panel ---------- */

  if (document.body.getAttribute('data-page') === 'panel') {
    var DATE_FMT = { day: 'numeric', month: 'long', year: 'numeric' };
    function fmtDate(iso) {
      var d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T00:00:00') : new Date(iso);
      return d.toLocaleDateString('tr-TR', DATE_FMT);
    }
    function setText(id, v) { document.getElementById(id).textContent = v; }

    function loadMe() { return api('/me').then(function (r) {
      if (r.status === 401) { window.location.replace('giris.html?next=uye-paneli.html'); return; }
      if (!r.ok) {
        document.getElementById('panel-loading').textContent = r.data.error || 'Bilgilerin yüklenemedi.';
        return;
      }
      var m = r.data.member;
      setText('p-hello', 'Merhaba, ' + m.ad + '!');
      setText('p-plan', m.plan.name);
      setText('p-price', m.plan.priceText);
      setText('p-club', m.club.city + ', ' + m.club.district + ' (' + m.club.typeLabel + ')');
      setText('p-start', fmtDate(m.createdAt));
      setText('p-end', fmtDate(m.commitmentEnd));
      setText('p-rule', m.plan.rule);
      setText('p-name', m.ad + ' ' + m.soyad);
      setText('p-email', m.email);
      setText('p-tel', formatPhone(m.tel));
      setText('p-dogum', fmtDate(m.dogum));
      setText('p-kampanya', m.kampanya ? 'Açık' : 'Kapalı');
      document.getElementById('p-img').setAttribute('src', m.plan.img);

      setText('p-access-count', m.access.length === 1 ? '1 salon' : m.access.length + ' salon');
      var list = document.getElementById('p-access');
      list.innerHTML = '';
      m.access.forEach(function (a) {
        var li = document.createElement('li');
        var name = document.createElement('span');
        name.className = 'acc-name';
        name.textContent = a.district;
        var meta = document.createElement('span');
        meta.className = 'acc-meta';
        meta.textContent = a.city + ' · ' + a.typeLabel;
        li.appendChild(name);
        li.appendChild(meta);
        if (a.home) {
          var tag = document.createElement('span');
          tag.className = 'acc-tag';
          tag.textContent = 'Ana kulüp';
          li.appendChild(tag);
        }
        list.appendChild(li);
      });

      document.getElementById('panel-loading').hidden = true;
      document.getElementById('panel-body').hidden = false;
      return m;
    }); }

    /* js/panel.js (dersler, misafir, bilgi güncelleme, iptal) bunları kullanır. */
    window.EEMGYM = { api: api, setBusy: setBusy, showError: showError, showFieldErrors: showFieldErrors, formatPhone: formatPhone, fmtDate: fmtDate, loadMe: loadMe, ready: loadMe() };

    /* Freeze requests (uyelik-dondurma.html → /api/freeze-requests) */
    var FR_STATUS = { beklemede: 'Onay bekliyor', onaylandi: 'Onaylandı', reddedildi: 'Reddedildi', iptal: 'İptal ettin' };
    api('/freeze-requests').then(function (r) {
      if (!r.ok) return;
      var d = r.data;
      setText('p-fr-used', 'bu yıl ' + d.usedFreeDays + ' ücretsiz gün kullanıldı');
      if (d.open) setText('p-fr-link', 'Açık talebini gör');
      if (!d.requests.length) return;
      var dl = document.getElementById('p-fr-list');
      dl.innerHTML = '';
      d.requests.slice(0, 5).forEach(function (q) {
        var row = document.createElement('div');
        var dt = document.createElement('dt');
        var dd = document.createElement('dd');
        dt.textContent = fmtDate(q.start) + ' – ' + fmtDate(q.end) + ' (' + q.days + ' gün)';
        var label = FR_STATUS[q.status] || q.status;
        if (q.status === 'onaylandi' && q.phase === 'dondu') label = 'Şu an dondurulmuş';
        if (q.status === 'onaylandi' && q.phase === 'bitti') label = 'Tamamlandı';
        dd.textContent = label + (q.paidDays ? ' · ' + q.costText : '') + (q.adminNote ? ' · ' + q.adminNote : '');
        row.appendChild(dt);
        row.appendChild(dd);
        dl.appendChild(row);
      });
      dl.hidden = false;
      document.getElementById('p-fr-empty').hidden = true;
    });

    document.getElementById('logout').addEventListener('click', function () {
      var btn = this;
      setBusy(btn, true, 'Çıkış yapılıyor…');
      api('/auth/logout', {}).then(function () { window.location.replace('giris.html'); });
    });
  }

  /* ---------- Sign-up page ---------- */

  if (document.body.getAttribute('data-page') === 'signup') {
    loadCatalog().then(initSignup, function (err) {
      var box = document.getElementById('signup-load-error');
      box.querySelector('p:last-child').textContent = err.message + ' Sayfayı yenileyip tekrar dene.';
      box.hidden = false;
      document.getElementById('signup-form').hidden = true;
    });
  }

  /* Renders plan radios and city options from the catalog (replaces the static fallback markup). */
  function renderSignupOptions(form) {
    var fs = form.querySelector('.plan-options');
    Array.prototype.forEach.call(fs.querySelectorAll('.plan-option'), function (el) { el.remove(); });
    Object.keys(PLANS).forEach(function (id) {
      var p = PLANS[id];
      var label = document.createElement('label');
      label.className = 'plan-option';
      var input = document.createElement('input');
      input.type = 'radio'; input.name = 'paket'; input.value = id;
      var bodyEl = document.createElement('span'); bodyEl.className = 'po-body';
      var head = document.createElement('span'); head.className = 'po-head';
      var name = document.createElement('span'); name.className = 'po-name'; name.textContent = p.name;
      var price = document.createElement('span'); price.className = 'po-price'; price.textContent = p.price;
      var per = document.createElement('small'); per.textContent = ' / ay'; price.appendChild(per);
      head.appendChild(name); head.appendChild(price);
      var forEl = document.createElement('span'); forEl.className = 'po-for'; forEl.textContent = p.tagline;
      var list = document.createElement('span'); list.className = 'po-list';
      p.features.forEach(function (f) { var it = document.createElement('span'); it.className = 'po-item'; it.textContent = f; list.appendChild(it); });
      bodyEl.appendChild(head); bodyEl.appendChild(forEl); bodyEl.appendChild(list);
      label.appendChild(input); label.appendChild(bodyEl);
      fs.appendChild(label);
    });

    var city = document.getElementById('city');
    city.innerHTML = '';
    var ph = document.createElement('option'); ph.value = ''; ph.textContent = 'Şehir seç';
    city.appendChild(ph);
    CITY_ORDER.forEach(function (id) {
      var o = document.createElement('option'); o.value = id; o.textContent = CLUBS[id].label;
      city.appendChild(o);
    });
  }

  function initSignup() {
    var form = document.getElementById('signup-form');
    renderSignupOptions(form);
    var steps = Array.prototype.slice.call(form.querySelectorAll('.step'));
    var dots = Array.prototype.slice.call(form.querySelectorAll('.step-dot'));
    var btnBack = document.getElementById('btn-back');
    var btnNext = document.getElementById('btn-next');
    var btnSubmit = document.getElementById('btn-submit');
    var citySel = document.getElementById('city');
    var clubSel = document.getElementById('club');
    var clubHint = document.getElementById('club-hint');
    var clubRule = document.getElementById('club-rule');
    var current = 1;
    var reached = 1;
    var NEXT_LABEL = { 1: 'İleri: kulüp seçimi', 2: 'İleri: bilgilerin' };

    var draft = loadDraft();

    /* Plan: URL param wins, then the session draft, then Tüm Şehir. */
    var param = null;
    try { param = new URLSearchParams(window.location.search).get('paket'); } catch (e) { param = null; }
    var startPlan = PLANS[param] ? param : (PLANS[draft.paket] ? draft.paket : 'tum-sehir');
    var radios = Array.prototype.slice.call(form.querySelectorAll('input[name="paket"]'));
    radios.forEach(function (r) { r.checked = r.value === startPlan; });

    function selectedPlan() {
      var r = form.querySelector('input[name="paket"]:checked');
      return r ? r.value : 'tum-sehir';
    }

    function fillClubs(keep) {
      var city = citySel.value;
      var plan = PLANS[selectedPlan()];
      clubSel.innerHTML = '';
      var ph = document.createElement('option');
      ph.value = '';
      if (!city) {
        ph.textContent = 'Önce şehir seç';
        clubSel.appendChild(ph);
        clubSel.disabled = true;
        clubHint.textContent = '';
        return;
      }
      ph.textContent = 'Kulüp seç';
      clubSel.appendChild(ph);
      var unavailable = 0;
      CLUBS[city].clubs.forEach(function (c) {
        var o = document.createElement('option');
        o.value = c.id;
        var ok = plan.types.indexOf(c.type) > -1;
        o.textContent = c.district + ', EEMGYM ' + TYPE_LABEL[c.type] + (ok ? '' : ' (bu pakete dahil değil)');
        o.disabled = !ok;
        if (c.assumed) o.setAttribute('data-assumed', '');
        if (!ok) unavailable++;
        clubSel.appendChild(o);
      });
      clubSel.disabled = false;
      var keepOk = keep && CLUBS[city].clubs.some(function (c) { return c.id === keep && plan.types.indexOf(c.type) > -1; });
      clubSel.value = keepOk ? keep : '';
      clubHint.textContent = unavailable
        ? unavailable + ' salon seçtiğin pakete dahil değil. Plus ile tüm salonlar açılır.'
        : (CLUBS[city].clubs.length === 1 ? 'Bu şehirdeki salon paketine dahil.' : CLUBS[city].clubs.length + ' salonun hepsi paketine dahil.');
    }

    function updateSummary() {
      var key = selectedPlan();
      var plan = PLANS[key];
      document.getElementById('sum-plan').textContent = plan.name;
      document.getElementById('sum-price').textContent = plan.price;
      document.getElementById('sum-price-2').textContent = plan.price;
      var found = findClub(clubSel.value);
      document.getElementById('sum-club').textContent = found
        ? CLUBS[found.city].label + ', ' + found.club.district
        : 'Henüz seçilmedi';
      var img = document.getElementById('sum-img');
      if (img.getAttribute('src') !== plan.img) img.setAttribute('src', plan.img);
      clubRule.textContent = plan.rule;
      saveDraft({ paket: key, sehir: citySel.value, kulup: clubSel.value });
    }

    /* Restore city / club from the draft */
    if (draft.sehir && CLUBS[draft.sehir]) citySel.value = draft.sehir;
    fillClubs(draft.kulup);
    updateSummary();

    radios.forEach(function (r) {
      r.addEventListener('change', function () { fillClubs(clubSel.value); updateSummary(); });
    });
    citySel.addEventListener('change', function () { fillClubs(''); updateSummary(); });
    clubSel.addEventListener('change', updateSummary);

    /* Summary toggle (mobile) */
    var sumToggle = form.querySelector('.summary-toggle');
    var summary = form.querySelector('.summary');
    sumToggle.addEventListener('click', function () {
      var open = sumToggle.getAttribute('aria-expanded') !== 'true';
      sumToggle.setAttribute('aria-expanded', String(open));
      sumToggle.textContent = open ? 'Gizle' : 'Detaylar';
      summary.classList.toggle('is-open', open);
    });

    /* Password rules + meter */
    var pass = document.getElementById('pass');
    var meter = form.querySelector('.pass-meter');
    var strengthLabel = document.getElementById('pass-strength');
    pass.addEventListener('input', function () {
      var c = passwordChecks(pass.value);
      Array.prototype.forEach.call(form.querySelectorAll('.pass-rules li'), function (li) {
        li.classList.toggle('is-met', !!c[li.getAttribute('data-rule')]);
      });
      var level = !pass.value ? 0 : (c.len && c.mix ? (c.extra && pass.value.length >= 10 ? 3 : 2) : 1);
      meter.setAttribute('data-level', String(level));
      strengthLabel.textContent = 'Şifre gücü: ' + ['henüz yok', 'zayıf', 'orta', 'güçlü'][level];
      var p2 = document.getElementById('pass2');
      if (p2.hasAttribute('aria-invalid')) validate(p2);
    });

    initBirthPicker(document.getElementById('bday'));
    wireLiveValidation(form);
    initInputFilters(form); // after live validation, so its "letters only" notice isn't cleared on the same keystroke

    function goTo(n, focus) {
      current = n;
      reached = Math.max(reached, n);
      steps.forEach(function (s) {
        var on = Number(s.getAttribute('data-step')) === n;
        s.hidden = !on;
        s.classList.remove('is-entering');
        if (on && !reduceMotion.matches) { void s.offsetWidth; s.classList.add('is-entering'); }
      });
      dots.forEach(function (d) {
        var k = Number(d.getAttribute('data-goto'));
        if (k === n) d.setAttribute('aria-current', 'step'); else d.removeAttribute('aria-current');
        d.classList.toggle('is-done', k < n || (k <= reached && k !== n));
        d.disabled = k > reached;
      });
      btnBack.hidden = n === 1;
      btnNext.hidden = n === 3;
      btnSubmit.hidden = n !== 3;
      if (NEXT_LABEL[n]) btnNext.setAttribute('aria-label', NEXT_LABEL[n]);
      if (focus !== false) focusHeading(steps[n - 1].querySelector('.step-title'));
    }

    function stepValid(n) {
      if (n === 1) return !!form.querySelector('input[name="paket"]:checked');
      return validateAll(steps[n - 1]);
    }

    btnNext.addEventListener('click', function () {
      if (stepValid(current)) goTo(current + 1);
    });
    btnBack.addEventListener('click', function () { goTo(current - 1); });
    dots.forEach(function (d) {
      d.addEventListener('click', function () {
        var k = Number(d.getAttribute('data-goto'));
        if (k === current || k > reached) return;
        if (k > current && !stepValid(current)) return;
        goTo(k);
      });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (current < 3) { if (stepValid(current)) goTo(current + 1); return; }
      /* Re-check earlier steps too, in case they were changed. */
      if (!validateAll(steps[1])) { goTo(2, false); validateAll(steps[1]); return; }
      if (!validateAll(steps[2])) return;

      var signupStatus = document.getElementById('signup-status');
      signupStatus.textContent = '';
      setBusy(btnSubmit, true, 'Üyelik oluşturuluyor…');

      api('/auth/register', {
        paket: selectedPlan(),
        kulup: clubSel.value,
        ad: document.getElementById('ad').value.trim(),
        soyad: document.getElementById('soyad').value.trim(),
        email: document.getElementById('email').value.trim(),
        tel: document.getElementById('tel').value,
        dogum: document.getElementById('bday-iso').value,
        sifre: document.getElementById('pass').value,
        kvkk: document.getElementById('kvkk').checked,
        sozlesme: document.getElementById('sozlesme').checked,
        kampanya: document.getElementById('kampanya').checked
      }).then(function (r) {
        setBusy(btnSubmit, false);
        if (!r.ok) {
          var fields = r.data.fields || {};
          /* Plan / club problems live on step 2; everything else on step 3. */
          if (fields.club || fields.paket) { goTo(2, false); }
          var first = showFieldErrors(fields);
          if (first) first.focus();
          else signupStatus.textContent = r.data.error || 'Üyelik oluşturulamadı. Tekrar dene.';
          return;
        }

        var m = r.data.member;
        document.getElementById('success-title').textContent = 'Hoş geldin, ' + m.ad + '!';
        document.getElementById('success-lead').textContent =
          m.plan.name + ' üyeliğin hazır. Ana kulübün ' + m.club.city + ', ' + m.club.district +
          '. Aylık ücretin ' + m.plan.priceText + ', kayıt ücreti yok.';

        /* Clear the passwords from the page; the account is created and you're signed in. */
        document.getElementById('pass').value = '';
        document.getElementById('pass2').value = '';
        clearDraft();

        form.hidden = true;
        document.getElementById('signup-head').hidden = true;
        document.getElementById('success').hidden = false;
        focusHeading(document.getElementById('success-title'));
      });
    });

    goTo(1, false);
  }
})();
