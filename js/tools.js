/* EEMGYM — inner pages: calorie + VKİ calculators, trainer application, membership freeze request.
   The calculators run in the browser. The trainer application posts to /api/trainer-applications and the
   freeze request to /api/freeze-requests (member session required); club lists come from /api/catalog.
   Phone and name rules mirror js/auth.js so every form on the site behaves the same. */
(function () {
  'use strict';

  var page = document.body.getAttribute('data-page');
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Formatting ---------- */

  var nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function kcal(n) { return nf0.format(Math.round(n / 10) * 10); }
  function lira(n) { return '₺' + nf0.format(n); }

  /* "68,5" and "68.5" both work; anything else is NaN. */
  function parseNum(v) {
    v = String(v).trim().replace(',', '.');
    return /^\d+(\.\d+)?$/.test(v) ? parseFloat(v) : NaN;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function longDate(d) { return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }); }

  /* Native date inputs give YYYY-MM-DD; a browser without one gets GG.AA.YYYY typed by hand. */
  function parseDate(v) {
    v = String(v).trim();
    var r, y, m, d;
    if ((r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v))) { y = +r[1]; m = +r[2]; d = +r[3]; }
    else if ((r = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v))) { d = +r[1]; m = +r[2]; y = +r[3]; }
    else return null;
    var dt = new Date(y, m - 1, d);
    return (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) ? dt : null;
  }

  /* ---------- Phone + name rules (same as js/auth.js) ---------- */

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var EMAIL_MSG = 'E-posta adresi eksik görünüyor; örnek: ad@alanadi.com';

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
  function groupPhone(d) {
    return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean).join(' ');
  }
  function normalizePhoneDigits(raw) {
    var d = String(raw).replace(/\D/g, '');
    if (d.indexOf('90') === 0 && d.length >= 12) d = '0' + d.slice(2);
    else if (d.charAt(0) === '5') d = '0' + d;
    return d.slice(0, 11);
  }

  /* ---------- Validation ---------- */

  var REQUIRED = {
    adsoyad: 'Adını ve soyadını yaz.',
    tel: 'Cep telefonunu yaz.',
    email: 'E-posta adresini yaz.',
    uye: 'Üye numaranı ya da e-posta adresini yaz.'
  };

  /* Page code registers extra rules here: custom[kind](el, value) returns a message or ''. */
  var custom = {};

  function groupMessage(fs) {
    var any = fs.querySelector('input:checked');
    return any ? '' : (fs.getAttribute('data-msg-required') || 'En az birini seç.');
  }

  /* Returns '' when valid, otherwise a Turkish message. */
  function messageFor(el) {
    if (el.tagName === 'FIELDSET') return groupMessage(el);
    var kind = el.getAttribute('data-validate');
    if (el.type === 'checkbox') {
      return el.required && !el.checked ? (el.getAttribute('data-msg-required') || 'Devam etmek için onayla.') : '';
    }
    var v = el.value.trim();
    if (el.tagName === 'SELECT') {
      return el.required && !v ? (el.getAttribute('data-msg-required') || 'Bir seçenek seç.') : '';
    }
    if (custom[kind]) return custom[kind](el, v);
    if (el.required && !v) {
      if (el.getAttribute('data-msg-required')) return el.getAttribute('data-msg-required');
      if (el.getAttribute('data-acc')) return el.getAttribute('data-acc') + ' yaz.';
      return REQUIRED[el.id] || 'Bu alanı doldur.';
    }
    if (!v) return '';

    if (el.type === 'email' && !EMAIL_RE.test(v)) return EMAIL_MSG;
    if (kind === 'phone' && !isTrMobile(v)) return 'Numara 05 ile başlamalı ve 11 hane olmalı.';
    if (kind === 'fullname') {
      if (/[^\p{L}\s'-]/u.test(v)) return 'Yalnızca harf kullanabilirsin.';
      var parts = v.split(/\s+/);
      if (parts.length < 2 || parts.some(function (p) { return p.length < 2; })) {
        return 'Adını ve soyadını, arada bir boşlukla yaz.';
      }
    }
    if (kind === 'memberOrEmail') {
      if (v.indexOf('@') > -1) return EMAIL_RE.test(v) ? '' : EMAIL_MSG;
      return /^\d{5,12}$/.test(v) ? '' : 'Üye numarası yalnızca rakamlardan oluşur; e-posta adresini de yazabilirsin.';
    }
    if (kind === 'range') {
      var n = parseNum(v);
      var min = Number(el.getAttribute('data-min'));
      var max = Number(el.getAttribute('data-max'));
      if (isNaN(n) || (el.hasAttribute('data-int') && n % 1 !== 0)) {
        return 'Rakamla yaz; örnek: ' + el.getAttribute('data-example') + '.';
      }
      if (n < min || n > max) {
        return el.getAttribute('data-msg-range') || (min + ' ile ' + max + ' ' + el.getAttribute('data-unit') + ' arasında bir değer yaz.');
      }
    }
    return '';
  }

  function showError(el, msg) {
    var err = document.getElementById(el.id + '-err');
    var targets = el.tagName === 'FIELDSET' ? el.querySelectorAll('input') : [el];
    Array.prototype.forEach.call(targets, function (t) {
      if (msg) t.setAttribute('aria-invalid', 'true'); else t.removeAttribute('aria-invalid');
    });
    if (err) { err.textContent = msg || ''; err.hidden = !msg; }
  }

  function validate(el) {
    var msg = messageFor(el);
    showError(el, msg);
    return !msg;
  }

  function fieldsOf(form) {
    return Array.prototype.filter.call(
      form.querySelectorAll('input[required], select[required], textarea[required], input[data-validate], fieldset[data-group]'),
      function (el) { return !el.disabled && !(el.tagName !== 'FIELDSET' && el.closest('fieldset[data-group]')); }
    );
  }

  /* Validate every field; focus the first invalid one. */
  function validateAll(form) {
    var first = null;
    fieldsOf(form).forEach(function (el) {
      if (!validate(el) && !first) first = el;
    });
    if (first) (first.tagName === 'FIELDSET' ? first.querySelector('input') : first).focus();
    return !first;
  }

  /* Same check without painting errors: used to refresh a result while the user types. */
  function quietlyValid(form) {
    return fieldsOf(form).every(function (el) { return !messageFor(el); });
  }

  /* Validate on blur; once a field has shown an error, re-check it as the user types. */
  function wireLiveValidation(form) {
    Array.prototype.forEach.call(form.querySelectorAll('input, select, textarea'), function (el) {
      var group = el.closest('fieldset[data-group]');
      if (group) {
        el.addEventListener('change', function () { validate(group); });
        return;
      }
      if (!el.id) return;
      var touched = false;
      el.addEventListener('blur', function () {
        if (el.type === 'checkbox') return;
        if (!el.value && !touched) return;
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

  /* ---------- Input filters: block characters a field can never accept ---------- */

  function setValueKeepCaret(el, next, caret) {
    el.value = next;
    try { el.setSelectionRange(caret, caret); } catch (e) { /* not focused */ }
  }

  function initInputFilters(form) {
    Array.prototype.forEach.call(form.querySelectorAll('[data-filter], [data-validate="range"], [data-validate="freezeDays"]'), function (el) {
      var filter = el.getAttribute('data-filter');
      var numeric = !filter;
      var max = Number(el.getAttribute('maxlength')) || 40;
      el.addEventListener('input', function () {
        var before = el.value;
        var caret = el.selectionStart == null ? before.length : el.selectionStart;
        var next, newCaret;
        if (filter === 'phone') {
          var digitsBeforeCaret = before.slice(0, caret).replace(/\D/g, '').length;
          var d = normalizePhoneDigits(before);
          if (d.length > before.replace(/\D/g, '').length) digitsBeforeCaret++;
          next = groupPhone(d);
          newCaret = 0;
          for (var seen = 0; newCaret < next.length && seen < digitsBeforeCaret; newCaret++) {
            if (/\d/.test(next.charAt(newCaret))) seen++;
          }
        } else if (filter === 'name') {
          var keep = /[^\p{L}\s'-]/gu;
          next = before.replace(keep, '').slice(0, max);
          newCaret = Math.min(before.slice(0, caret).replace(keep, '').length, next.length);
          if (next !== before) showError(el, 'Ad soyad alanında yalnızca harf kullanabilirsin.');
        } else if (numeric) {
          var decimal = !el.hasAttribute('data-int') && el.getAttribute('data-validate') === 'range';
          var clean = function (s) {
            if (!decimal) return s.replace(/\D/g, '');
            s = s.replace(/[^\d.,]/g, '');
            var i = s.search(/[.,]/);
            return i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/[.,]/g, '');
          };
          next = clean(before);
          newCaret = Math.min(clean(before.slice(0, caret)).length, next.length);
        }
        if (next !== before) setValueKeepCaret(el, next, newCaret);
      });
    });
  }

  /* Live "n / 500" counters under textareas */
  function initCounters(form) {
    Array.prototype.forEach.call(form.querySelectorAll('textarea[data-counter]'), function (ta) {
      var out = document.getElementById(ta.getAttribute('data-counter'));
      var max = ta.getAttribute('maxlength');
      var update = function () { if (out) out.textContent = ta.value.length + ' / ' + max; };
      ta.addEventListener('input', update);
      form.addEventListener('reset', function () { setTimeout(update, 0); });
      update();
    });
  }

  function initForm(form) {
    wireLiveValidation(form);
    initInputFilters(form); // after live validation, so the "letters only" notice isn't cleared on the same keystroke
    initCounters(form);
  }

  function focusHeading(h) {
    if (!h) return;
    h.focus({ preventScroll: true });
    var top = h.getBoundingClientRect().top + window.pageYOffset - 120;
    window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  }

  /* Fill a <dl class="result-rows"> from [label, value] pairs. */
  function fillRows(dl, rows) {
    dl.innerHTML = '';
    rows.forEach(function (r) {
      var div = document.createElement('div');
      var dt = document.createElement('dt');
      var dd = document.createElement('dd');
      dt.textContent = r[0];
      dd.textContent = r[1];
      div.appendChild(dt);
      div.appendChild(dd);
      dl.appendChild(div);
    });
  }

  function selectedText(sel) {
    var o = sel.options[sel.selectedIndex];
    if (!o) return '';
    var g = o.parentNode && o.parentNode.tagName === 'OPTGROUP' ? o.parentNode.label + ', ' : '';
    return g + o.textContent;
  }

  /* ---------- Calculator shell: result panel with empty / live / stale states ---------- */

  function initCalculator(form, panel, render) {
    var empty = panel.querySelector('.result-empty');
    var body = panel.querySelector('.result-body');
    var stale = panel.querySelector('.result-stale');
    var shown = false;

    function show() {
      render();
      empty.hidden = true;
      body.hidden = false;
      stale.hidden = true;
      panel.classList.remove('is-stale');
      shown = true;
    }
    function markStale() {
      panel.classList.add('is-stale');
      stale.hidden = false;
    }

    initForm(form);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!validateAll(form)) { if (shown) markStale(); return; }
      show();
      /* On a stacked (phone/tablet) layout the result sits below the form: bring it into view. */
      if (window.matchMedia('(max-width: 960px)').matches) {
        panel.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
      }
    });
    /* After the first result, keep it in step with the inputs. */
    var refresh = function () {
      if (!shown) return;
      if (quietlyValid(form)) show(); else markStale();
    };
    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);
  }

  /* ---------- Günlük kalori ihtiyacı (Mifflin-St Jeor) ---------- */

  if (page === 'kalori') {
    var cForm = document.getElementById('calorie-form');
    initCalculator(cForm, document.getElementById('calorie-result'), function () {
      var sex = cForm.querySelector('input[name="cinsiyet"]:checked').value;
      var age = parseNum(cForm.yas.value);
      var height = parseNum(cForm.boy.value);
      var weight = parseNum(cForm.kilo.value);
      var factor = parseFloat(cForm.aktivite.value);

      var bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'erkek' ? 5 : -161);
      var tdee = bmr * factor;
      var lose = tdee - 500;
      var floor = sex === 'erkek' ? 1500 : 1200;

      document.getElementById('kcal-tdee').textContent = kcal(tdee);
      document.getElementById('kcal-bmr').textContent = kcal(bmr) + ' kcal';
      document.getElementById('kcal-lose').textContent = kcal(lose) + ' kcal';
      document.getElementById('kcal-gain').textContent = kcal(tdee + 300) + ' – ' + kcal(tdee + 500) + ' kcal';

      var note = document.getElementById('kcal-floor');
      if (lose < floor) {
        note.textContent = 'Kilo verme hedefin günde ' + kcal(floor) + ' kcal’nin altında kalıyor. Bu kadar düşük bir alımı bir hekim ya da diyetisyenle konuşmadan uygulama.';
        note.hidden = false;
      } else {
        note.hidden = true;
      }

      document.getElementById('calorie-status').textContent =
        'Günlük kalori ihtiyacın yaklaşık ' + kcal(tdee) + ' kcal. Bazal metabolizman ' + kcal(bmr) + ' kcal.';
    });
  }

  /* ---------- Vücut kitle indeksi ---------- */

  if (page === 'vki') {
    var bForm = document.getElementById('bmi-form');
    var CATS = {
      zayif: 'Zayıf',
      normal: 'Normal',
      fazla: 'Fazla kilolu',
      obez: 'Obez'
    };
    var SCALE_MIN = 15, SCALE_MAX = 40; /* the bar's ends; matches the fr widths in auth.css */

    initCalculator(bForm, document.getElementById('bmi-result'), function () {
      var h = parseNum(bForm.boy.value) / 100;
      var w = parseNum(bForm.kilo.value);
      var bmi = Math.round((w / (h * h)) * 10) / 10; /* category follows the shown, rounded value */
      var cat = bmi < 18.5 ? 'zayif' : bmi < 25 ? 'normal' : bmi < 30 ? 'fazla' : 'obez';

      document.getElementById('bmi-value').textContent = nf1.format(bmi);
      var tag = document.getElementById('bmi-cat');
      tag.textContent = CATS[cat];
      tag.setAttribute('data-cat', cat);

      var pos = Math.min(100, Math.max(0, (bmi - SCALE_MIN) / (SCALE_MAX - SCALE_MIN) * 100));
      document.getElementById('bmi-marker').style.setProperty('--pos', pos + '%');

      Array.prototype.forEach.call(document.querySelectorAll('.bmi-track span, .bmi-legend li'), function (el) {
        var on = el.getAttribute('data-cat') === cat;
        el.classList.toggle('is-active', on);
        if (el.tagName === 'LI') { if (on) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current'); }
      });

      document.getElementById('bmi-range').textContent =
        nf1.format(18.5 * h * h) + ' – ' + nf1.format(24.9 * h * h) + ' kg';

      document.getElementById('bmi-status').textContent =
        'Vücut kitle indeksin ' + nf1.format(bmi) + '. Bu değer ' + CATS[cat] + ' aralığında.';
    });
  }

  /* ---------- Server ---------- */

  var online = !!window.fetch && location.protocol !== 'file:';
  var NET_ERROR = 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.';

  function api(path, body) {
    var opts = { headers: { Accept: 'application/json' }, credentials: 'same-origin' };
    if (body !== undefined) {
      opts.method = 'POST';
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch('/api' + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data || {} };
      });
    }, function () { return { ok: false, status: 0, data: { error: NET_ERROR } }; });
  }

  function setBusy(btn, busy, text) {
    if (busy) { btn.setAttribute('data-label', btn.textContent); btn.textContent = text; }
    else if (btn.hasAttribute('data-label')) btn.textContent = btn.getAttribute('data-label');
    btn.disabled = busy;
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  /* Server field errors use the input ids as keys. Returns true when at least one was shown. */
  function showServerErrors(fields) {
    var first = null;
    Object.keys(fields || {}).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      showError(el, fields[id]);
      if (!first) first = el;
    });
    if (first) (first.tagName === 'FIELDSET' ? first.querySelector('input') : first).focus();
    return !!first;
  }

  function clubLabel(club, labels) { return club.district + ', EEMGYM ' + (labels[club.type] || club.type); }

  /* Rebuild a club <select> from the catalog; options before the first <optgroup> stay. */
  function fillClubSelect(sel, catalog) {
    var keep = sel.value;
    Array.prototype.slice.call(sel.querySelectorAll('optgroup')).forEach(function (g) { g.remove(); });
    catalog.cities.forEach(function (city) {
      if (!city.clubs.length) return;
      var g = document.createElement('optgroup');
      g.label = city.label;
      city.clubs.forEach(function (club) {
        var o = document.createElement('option');
        o.value = club.id;
        o.textContent = clubLabel(club, catalog.typeLabels);
        g.appendChild(o);
      });
      sel.appendChild(g);
    });
    sel.value = keep;
    if (sel.value !== keep) sel.value = '';
  }

  var catalogReq = null;
  function loadCatalog() {
    if (!catalogReq) catalogReq = api('/catalog').then(function (r) { return r.ok ? r.data : null; });
    return catalogReq;
  }

  /* ---------- Hakkımızda: club list from the catalog ---------- */

  if (page === 'hakkimizda' && online) {
    var clubList = document.querySelector('.club-list');
    if (clubList) loadCatalog().then(function (cat) {
      if (!cat) return; // keep the static list
      clubList.innerHTML = '';
      cat.cities.forEach(function (city) {
        city.clubs.forEach(function (club) {
          var li = document.createElement('li');
          li.className = 'club-row';
          var c = document.createElement('span'); c.className = 'club-city'; c.textContent = city.label;
          var d = document.createElement('span'); d.className = 'club-district'; d.textContent = club.district;
          var t = document.createElement('span'); t.className = 'club-type'; t.textContent = 'EEMGYM ';
          var b = document.createElement('b'); b.textContent = cat.typeLabels[club.type] || club.type;
          t.appendChild(b);
          li.appendChild(c); li.appendChild(d); li.appendChild(t);
          clubList.appendChild(li);
        });
      });
    });
  }

  /* ---------- Eğitmen ol ---------- */

  if (page === 'egitmen') {
    var tForm = document.getElementById('trainer-form');
    var tStatus = document.getElementById('trainer-error');
    var tBtn = tForm.querySelector('button[type="submit"]');
    initForm(tForm);
    if (online) loadCatalog().then(function (cat) { if (cat) fillClubSelect(tForm.tercih, cat); });

    tForm.addEventListener('submit', function (e) {
      e.preventDefault();
      tStatus.textContent = '';
      if (!validateAll(tForm)) return;

      var name = tForm.adsoyad.value.trim().split(/\s+/)[0];
      var specs = Array.prototype.map.call(tForm.querySelectorAll('input[name="uzmanlik"]:checked'), function (c) { return c.value; });
      var years = parseNum(tForm.deneyim.value);
      var tercih = selectedText(tForm.tercih);

      setBusy(tBtn, true, 'Gönderiliyor…');
      api('/trainer-applications', {
        adsoyad: tForm.adsoyad.value, tel: tForm.tel.value, email: tForm.email.value, tercih: tForm.tercih.value,
        uzmanlik: specs, deneyim: years, sertifika: tForm.sertifika.value, not: tForm.not.value, kvkk: tForm.kvkk.checked
      }).then(function (r) {
        setBusy(tBtn, false);
        if (!r.ok) {
          if (!showServerErrors(r.data.fields)) tStatus.textContent = r.data.error || NET_ERROR;
          return;
        }
        document.getElementById('trainer-done-title').textContent = 'Başvurun alındı, ' + name;
        document.getElementById('trainer-done-text').textContent =
          'Başvurunu kulüp müdürü ve eğitmen ekibi okuyacak. Uygun bir pozisyon olduğunda ' +
          formatPhone(tForm.tel.value) + ' numarasından seni arayacağız.';
        fillRows(document.getElementById('trainer-done-rows'), [
          ['Kulüp tercihi', tercih],
          ['Uzmanlık', specs.join(', ')],
          ['Deneyim', years === 0 ? 'Yeni mezun' : years + ' yıl']
        ]);
        document.getElementById('trainer-form-wrap').hidden = true;
        document.getElementById('trainer-done').hidden = false;
        focusHeading(document.getElementById('trainer-done-title'));
      });
    });
  }

  /* ---------- Üyelik dondurma (uyelik-sozlesmesi.html 7. madde; sunucuda server/forms.js yeniden kontrol eder) ---------- */

  if (page === 'dondurma') {
    var fForm = document.getElementById('freeze-form');
    var MIN_DAYS = 7;     /* en az 7 günlük bloklar */
    var PAID_MAX = 90;    /* ücretli dondurma en fazla 3 ay */
    var PAID_MONTH = 250; /* ₺250 / ay */
    var usedFree = 0;     /* bu yıl kullanılan ücretsiz gün (sunucudan gelir) */
    var member = null;
    var start = fForm.baslangic;
    var days = fForm.sure;
    var reason = fForm.sebep;
    var note = fForm.aciklama;
    var noteLabel = document.getElementById('aciklama-label');
    var sum = document.getElementById('freeze-sum');
    var hint = document.getElementById('sure-hint');
    var fStatus = document.getElementById('freeze-error');
    var fBtn = fForm.querySelector('button[type="submit"]');
    var lead = document.getElementById('freeze-lead');

    start.min = isoOf(today());
    start.max = isoOf(addDays(today(), 365));

    function freeDays() {
      var r = fForm.querySelector('input[name="odeme"]:checked');
      return r ? Math.max(0, Number(r.getAttribute('data-free')) - usedFree) : null;
    }

    custom.startDate = function (el, v) {
      if (!v) return 'Başlangıç tarihini seç.';
      var d = parseDate(v);
      if (!d) return 'Tarihi GG.AA.YYYY biçiminde yaz; örnek: ' + longDateShort(addDays(today(), 7)) + '.';
      if (d < today()) return 'Başlangıç tarihi geçmişte olamaz; bugünü ya da sonraki bir günü seç.';
      if (d > addDays(today(), 365)) return 'Başlangıç tarihi en fazla bir yıl sonrası olabilir.';
      return '';
    };
    function longDateShort(d) { return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear(); }

    custom.freezeDays = function (el, v) {
      if (!v) return 'Kaç gün dondurmak istediğini yaz.';
      if (!/^\d+$/.test(v)) return 'Gün sayısını rakamla yaz; örnek: 14.';
      var n = Number(v);
      if (n < MIN_DAYS) return 'Dondurma en az ' + MIN_DAYS + ' gün olmalı.';
      var free = freeDays();
      if (free == null) {
        if (n > 30 + PAID_MAX) return 'En fazla ' + (30 + PAID_MAX) + ' gün dondurabilirsin.';
        return '';
      }
      if (n > free + PAID_MAX) {
        return 'En fazla ' + (free + PAID_MAX) + ' gün dondurabilirsin: ' + free + ' gün ücretsiz hak ve ' + PAID_MAX + ' gün ücretli dondurma.';
      }
      return '';
    };

    /* Split the requested days into free and paid parts. */
    function plan() {
      var free = freeDays();
      var d = parseDate(start.value);
      if (free == null || !d || custom.startDate(start, start.value) || custom.freezeDays(days, days.value.trim())) return null;
      var n = Number(days.value.trim());
      var paid = Math.max(0, n - free);
      var months = Math.ceil(paid / 30);
      return { n: n, free: Math.min(n, free), paid: paid, months: months, cost: months * PAID_MONTH, start: d, back: addDays(d, n) };
    }

    function updateSummary() {
      var free = freeDays();
      hint.textContent = free == null
        ? 'En az ' + MIN_DAYS + ' gün.'
        : 'En az ' + MIN_DAYS + ', en fazla ' + (free + PAID_MAX) + ' gün: ' + free + ' gün ücretsiz, ' + PAID_MAX + ' gün ücretli.';
      var p = plan();
      if (!p) { sum.textContent = ''; return; }
      var text = 'Dönüş tarihin ' + longDate(p.back) + '. ';
      text += p.paid
        ? p.free + ' günü ücretsiz hakkından, ' + p.paid + ' günü ücretli dondurmadan karşılanır: ' + p.months + ' ay × ' + lira(PAID_MONTH) + ' = ' + lira(p.cost) + '.'
        : p.n + ' günün tamamı ücretsiz hakkından karşılanır.';
      if (usedFree) text += ' Bu yıl kullandığın ' + usedFree + ' ücretsiz gün hesaptan düşüldü.';
      sum.textContent = text;
    }

    function syncReason() {
      var needs = reason.value === 'diger';
      note.required = needs;
      noteLabel.textContent = needs ? 'Açıklama' : 'Açıklama (isteğe bağlı)';
      if (!needs && note.hasAttribute('aria-invalid')) showError(note, '');
    }

    function isoToLong(iso) { return longDate(parseDate(iso)); }

    /* Name, phone and club come from the member account: those rows are hidden and skipped. */
    function useMember(m) {
      member = m;
      Array.prototype.forEach.call(fForm.querySelectorAll('[data-member-row]'), function (row) {
        row.hidden = true;
        Array.prototype.forEach.call(row.querySelectorAll('input, select'), function (el) { el.disabled = true; });
      });
      var who = document.getElementById('freeze-who');
      who.textContent = 'Talep ' + m.ad + ' ' + m.soyad + ' adına oluşturulacak. Ana kulüp: ' + m.club.city + ', ' + m.club.district + '.';
      who.hidden = false;
      lead.textContent = usedFree
        ? 'Açıklama dışındaki tüm alanlar zorunlu. Bu yıl ' + usedFree + ' ücretsiz dondurma günü kullandın.'
        : 'Açıklama dışındaki tüm alanlar zorunlu.';
    }

    function showOpen(req) {
      var box = document.getElementById('freeze-open');
      var pending = req.status === 'beklemede';
      box.querySelector('.notice-title').textContent = pending ? 'Onay bekleyen bir dondurma talebin var'
        : (req.phase === 'dondu' ? 'Üyeliğin şu an dondurulmuş' : 'Onaylanmış bir dondurman var');
      fillRows(document.getElementById('freeze-open-rows'), [
        ['Başlangıç', isoToLong(req.start)],
        ['Dönüş', isoToLong(req.end)],
        ['Süre', req.days + ' gün'],
        ['Ücretli kısım', req.paidDays ? req.paidDays + ' gün, ' + req.costText : 'Yok']
      ]);
      var cancel = document.getElementById('freeze-cancel');
      cancel.hidden = !pending;
      cancel.setAttribute('data-id', req.id);
      box.hidden = false;
      lead.hidden = true;
      fForm.hidden = true;
    }

    function loadState() {
      fForm.hidden = true;
      return Promise.all([api('/freeze-requests'), api('/me')]).then(function (rs) {
        var fr = rs[0], me = rs[1];
        if (fr.status === 401 || me.status === 401) {
          document.getElementById('freeze-login').hidden = false;
          lead.hidden = true;
          return;
        }
        if (!fr.ok || !me.ok) { fStatus.textContent = fr.data.error || me.data.error || NET_ERROR; return; }
        usedFree = fr.data.usedFreeDays || 0;
        if (fr.data.open) { showOpen(fr.data.open); return; }
        useMember(me.data.member);
        document.getElementById('freeze-open').hidden = true;
        lead.hidden = false;
        fForm.hidden = false;
        updateSummary();
      });
    }

    initForm(fForm);
    fForm.addEventListener('input', updateSummary);
    fForm.addEventListener('change', function (e) {
      if (e.target.name === 'odeme' && days.value) validate(days);
      if (e.target === reason) syncReason();
      updateSummary();
    });
    syncReason();
    updateSummary();
    if (online) loadState();

    document.getElementById('freeze-cancel').addEventListener('click', function (e) {
      var btn = e.currentTarget;
      if (!window.confirm('Onay bekleyen dondurma talebin iptal edilsin mi?')) return;
      btn.disabled = true;
      api('/freeze-requests/' + btn.getAttribute('data-id') + '/cancel', {}).then(function (r) {
        btn.disabled = false;
        if (!r.ok) { fStatus.textContent = r.data.error || NET_ERROR; return; }
        loadState();
      });
    });

    fForm.addEventListener('submit', function (e) {
      e.preventDefault();
      fStatus.textContent = '';
      if (!validateAll(fForm)) return;
      var odeme = fForm.querySelector('input[name="odeme"]:checked').value;

      setBusy(fBtn, true, 'Gönderiliyor…');
      api('/freeze-requests', {
        odeme: odeme, baslangic: isoOf(parseDate(start.value)), sure: Number(days.value.trim()),
        sebep: reason.value, aciklama: note.value
      }).then(function (r) {
        setBusy(fBtn, false);
        if (r.status === 401) { window.location.assign('giris.html?next=uyelik-dondurma.html'); return; }
        if (!r.ok) {
          if (!showServerErrors(r.data.fields)) fStatus.textContent = r.data.error || NET_ERROR;
          return;
        }
        var q = r.data.request;
        document.getElementById('freeze-done-title').textContent = 'Dondurma talebin oluşturuldu, ' + member.ad;
        document.getElementById('freeze-done-text').textContent =
          'Talebin kulübünde kontrol edilecek. Durumunu üye panelinden takip edebilirsin; dönüş günü üyeliğin kendiliğinden yeniden açılır.';
        fillRows(document.getElementById('freeze-done-rows'), [
          ['Ana kulüp', member.club.city + ', ' + member.club.district],
          ['Başlangıç', isoToLong(q.start)],
          ['Dönüş', isoToLong(q.end)],
          ['Süre', q.days + ' gün'],
          ['Ücretli kısım', q.paidDays ? q.paidDays + ' gün, ' + q.costText : 'Yok']
        ]);
        document.getElementById('freeze-form-wrap').hidden = true;
        document.getElementById('freeze-done').hidden = false;
        focusHeading(document.getElementById('freeze-done-title'));
      });
    });
  }
})();
