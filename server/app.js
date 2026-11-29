/* Express uygulaması: /api + statik sayfalar.
   Proje kökü bütünüyle yayınlanmaz; yalnızca css/, js/ ve aşağıdaki HTML sayfaları sunulur
   (server/, data/ ve package.json dışarıdan okunamaz). */
const path = require('node:path');
const express = require('express');
const { createApi } = require('./api');
const { createAdminApi } = require('./admin');

const ROOT = path.join(__dirname, '..');
const PAGES = ['index', 'giris', 'uye-ol', 'uye-paneli', 'sifre-yenile', 'kvkk', 'uyelik-sozlesmesi', 'admin',
  'hakkimizda', 'egitmen-ol', 'kalori-hesaplama', 'vki-hesaplama', 'uyelik-dondurma'];

function createApp({ db, log = console.log, secureCookies = false }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin'
    });
    next();
  });

  const baseUrl = req => req.protocol + '://' + req.get('host');
  app.use('/api', express.json({ limit: '20kb' }));

  /* Değişiklik yapan istekler yalnızca aynı kaynaktan ve (gövdeliyse) JSON olarak kabul edilir (CSRF'e karşı).
     DELETE gövdesiz gelir; tarayıcılar onu başka siteden ön kontrol (preflight) olmadan gönderemez. */
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const origin = req.get('origin');
    let sameOrigin = true;
    try { sameOrigin = !origin || new URL(origin).host === req.get('host'); } catch { sameOrigin = false; }
    if (!sameOrigin) return res.status(403).json({ error: 'Geçersiz kaynak.' });
    if (req.method !== 'DELETE' && !req.is('application/json')) return res.status(415).json({ error: 'İstek JSON olmalı.' });
    next();
  });

  app.use('/api/admin', createAdminApi({ db, secureCookies }));
  app.use('/api', createApi({ db, baseUrl, log, secureCookies }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Böyle bir uç nokta yok.' }));

  app.use('/css', express.static(path.join(ROOT, 'css')));
  app.use('/js', express.static(path.join(ROOT, 'js')));

  app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'index.html')));
  app.get('/:page.html', (req, res, next) => {
    if (!PAGES.includes(req.params.page)) return next();
    res.sendFile(path.join(ROOT, req.params.page + '.html'));
  });

  app.use((req, res) => res.status(404).type('text').send('Sayfa bulunamadı.'));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Geçersiz JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'İstek çok büyük.' });
    console.error(err);
    res.status(500).json({ error: 'Sunucuda bir sorun oluştu. Biraz sonra tekrar dene.' });
  });

  return app;
}

module.exports = { createApp };
