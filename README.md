# EEMGYM

Bir spor salonu zinciri için hazırlanmış web sitesi: HTML/CSS/JS ön yüz + Node.js (Express) ve SQLite backend.

Projenin amacı, kullanıcı rolleri, gereksinimleri ve kapsamı: [Gereksinim Analizi](docs/gereksinim-analizi.md)

Test sonuçları ve düzeltilen hatalar: [Test Sonuçları](docs/test-sonuclari.md)

Tablolar, ilişkiler ve ER diyagramı: [Veritabanı Tasarımı](docs/veritabani.md)

Yönetim paneli adresleri ve durum kodları: [Admin API](docs/admin-api.md)

## Çalıştırma

Gereksinim: **Node.js 22.13 veya üstü** (SQLite için Node'un yerleşik `node:sqlite` modülü kullanılır; ayrıca veritabanı kurmak gerekmez).

```
npm install
npm start
```

Ardından tarayıcıda **http://localhost:3000** adresini aç. Sayfalar artık sunucu üzerinden açılmalı; `index.html` dosyaya çift tıklanarak açılırsa formlar API'ye ulaşamaz.

- `npm run dev` — dosya değiştikçe sunucuyu yeniden başlatır.
- `npm run ornek-dersler` — önümüzdeki 14 gün için örnek ders takvimi ekler (ileri tarihli ders varsa eklemez).
- `npm test` — API testlerini bellek içi bir veritabanında çalıştırır.
- Port ve veritabanı yolu ortam değişkenleriyle değiştirilebilir: `PORT=4000`, `DB_FILE=./data/baska.db`.
- Canlı ortamda `NODE_ENV=production` verilirse oturum çerezi yalnızca HTTPS üzerinden gönderilir.

Veritabanı ilk açılışta `data/eemgym.db` olarak oluşturulur. Paket, şehir ve kulüp listesi yalnızca bu ilk açılışta `server/catalog.js` dosyasından yüklenir; sonrasında admin panelinden yönetilir.

## Admin paneli

Site yöneticisi **http://localhost:3000/admin.html** adresinden:

- **Özet:** toplam, aktif, dondurulmuş ve iptal üye sayıları, son 30 günün kayıtları, aktif üyelerden aylık gelir
- **Üyeler:** ada, e-postaya ya da telefona göre arama; duruma, pakete ve şehre göre filtre; üye bilgilerini, paketini ve ana kulübünü düzenleme; durumu *Aktif / Dondurulmuş / İptal* yapma (iptal edilen üye giriş yapamaz); yalnızca yöneticilerin gördüğü not; üyenin oturumlarını kapatma; üyeyi silme
- **Talepler:** üyelerin dondurma taleplerini onaylama ya da not yazarak reddetme; eğitmen başvurularını okuma; ek antrenör seansı paketlerinde ödemeyi işaretleme; başvuru durumunu (*Yeni / Görüşülecek / Olumsuz / Arşiv*) değiştirme ve silme. Onaylanan dondurmada üye başlangıç gününde kendiliğinden *Dondurulmuş*, dönüş gününde yeniden *Aktif* olur (sunucu açılışta ve saatte bir kontrol eder).
- **Dersler ve misafirler:** grup dersi, açık hava grubu ve antrenör seansı ekleme (haftalık tekrarla), düzenleme, silme; katılımcıları ve beklenen misafirleri görme
- **Paketler:** ad, aylık fiyat, kısa açıklama, özellikler, kulüp kuralı, görsel, girilebilen kulüp türleri ve salon erişimi. Değişiklik ana sayfada, üyelik formunda ve üye panelinde hemen görünür.
- **Şehir ve kulüpler:** şehir ekleme, adını değiştirme ve silme; kulüp ekleme, düzenleme (ad, tür, şehir) ve silme
- **Hesabım:** admin şifresini değiştirme

Admin hesapları üye hesaplarından ayrıdır ve siteden açılamaz; sunucuda komutla oluşturulur:

```
npm run admin -- <kullanici-adi>
```

Komut güçlü bir şifre üretip bir kez ekrana yazar. Şifreyi kendin vermek istersen: `npm run admin -- <kullanici-adi> <şifre>`. Aynı komut var olan bir adminin şifresini sıfırlamak için de kullanılır (unutulan şifre için).

Veri bütünlüğü için bazı işlemler engellenir: üyesi olan kulüp ya da içinde kulüp olan şehir silinemez; bir paketten, üyelerinin ana kulübünün türü çıkarılamaz; bir kulübün türü, onu ana kulüp seçmiş üyelerin paketine aykırı hale getirilemez. Engellenen işlemde panel kaç üyenin etkilendiğini söyler.

## Sayfalar

| Sayfa | Açıklama |
|---|---|
| `index.html` | Ana sayfa: tanıtım, kulüp türleri, topluluk, üyelik paketleri, SSS |
| `giris.html` | Üye girişi (e-posta veya telefon) ve şifre sıfırlama isteği |
| `uye-ol.html` | 3 adımlı üyelik: paket, kulüp ve kişisel bilgiler (paket ve kulüpler API'den gelir) |
| `uye-paneli.html` | Üye paneli: paket, ana kulüp, taahhüt tarihi, üye bilgileri ve güncelleme, ders rezervasyonu, misafir, üyelik iptali, paket yükseltme, ek antrenör seansı, girilebilen salonlar |
| `sifre-yenile.html` | Sıfırlama bağlantısıyla yeni şifre belirleme |
| `kvkk.html` | KVKK aydınlatma metni |
| `uyelik-sozlesmesi.html` | Üyelik sözleşmesi |
| `hakkimizda.html` | Hakkımızda: çalışma ilkeleri ve kulüp listesi (liste API'den gelir) |
| `egitmen-ol.html` | Eğitmen ol: aranan nitelikler ve başvuru formu (başvurular admin panelinde görünür) |
| `kalori-hesaplama.html` | Günlük kalori ihtiyacı hesaplayıcı (Mifflin-St Jeor, tarayıcıda çalışır) |
| `vki-hesaplama.html` | Vücut kitle indeksi (VKİ) hesaplayıcı (tarayıcıda çalışır) |
| `uyelik-dondurma.html` | Dondurma kuralları ve talep formu (üye girişi gerekir; admin onaylar) |
| `admin.html` | Yönetim paneli (admin girişi gerekir) |

## API

| Yöntem | Yol | Açıklama |
|---|---|---|
| GET | `/api/catalog` | Paketler, şehirler ve kulüpler |
| POST | `/api/auth/register` | Üye kaydı; başarılıysa oturum açar |
| POST | `/api/auth/login` | Giriş (`id`: e-posta ya da telefon, `password`, `remember`) |
| POST | `/api/auth/logout` | Çıkış |
| POST | `/api/auth/forgot` | Şifre sıfırlama bağlantısı ister |
| POST | `/api/auth/reset/check` | Sıfırlama bağlantısı hâlâ geçerli mi |
| POST | `/api/auth/reset` | Yeni şifreyi kaydeder, tüm oturumları kapatır |
| GET | `/api/me` | Giriş yapan üyenin panel bilgileri |
| POST | `/api/trainer-applications` | Eğitmen başvurusu (oturum gerekmez) |
| GET | `/api/freeze-requests` | Üyenin dondurma talepleri, bu yıl kullandığı ücretsiz gün |
| POST | `/api/freeze-requests` | Dondurma talebi; ücretsiz ve ücretli günleri sunucu hesaplar |
| POST | `/api/freeze-requests/:id/cancel` | Onay bekleyen talebi iptal eder |
| PUT | `/api/me` | E-posta, telefon ve kampanya tercihini günceller (mevcut şifre gerekir) |
| POST | `/api/me/cancellation` | Üyelik iptalini bildirir |
| DELETE | `/api/me/cancellation` | İptal bildirimini geri alır |
| GET | `/api/classes` | Üyenin katılabileceği 14 günlük ders takvimi |
| POST | `/api/reservations` | Derse yer ayırtır (`classId`) |
| DELETE | `/api/reservations/:id` | Rezervasyonu iptal eder |
| GET | `/api/guests` | Yaklaşan misafirler ve ücret bilgisi |
| POST | `/api/guests` | Misafir ekler (`name`, `clubId`, `date`) |
| DELETE | `/api/guests/:id` | Misafir kaydını siler |
| PUT | `/api/me/plan` | Paketi bir üst pakete yükseltir (`paket`) |
| GET | `/api/trainer-orders` | Ek seans paketleri, kalan seans, ödeme bekleyen talep |
| POST | `/api/trainer-orders` | Ek seans paketi ister (`sessions`) |
| DELETE | `/api/trainer-orders/:id` | Ödeme bekleyen talebi iptal eder |

Admin uç noktaları `/api/admin` altındadır (`login`, `logout`, `me`, `password`, `stats`, `members`, `members/:id`, `members/:id/end-sessions`, `freeze-requests`, `freeze-requests/:id/approve`, `freeze-requests/:id/reject`, `trainer-applications`, `trainer-applications/:id`, `catalog`, `plans/:id`, `cities`, `cities/:id`, `clubs`, `clubs/:id`, `classes`, `classes/:id`, `guests`, `trainer-orders`, `trainer-orders/:id`) ve admin oturumu ister; ayrıntılar `server/admin.js` içinde.

Hatalı alanlar `{ error, fields: { <input id>: mesaj } }` biçiminde döner; ön yüz bu mesajları ilgili alanın altında gösterir.

**Şifre sıfırlama e-postası:** gerçek bir e-posta servisi henüz bağlı değil. Sıfırlama bağlantısı sunucunun çalıştığı terminale yazılır ve 5 dakika geçerlidir.

## Güvenlik

- Şifreler `scrypt` ile tuzlanarak saklanır; düz hâlleri hiçbir yerde tutulmaz.
- Oturum, `HttpOnly` + `SameSite=Lax` bir çerezle taşınır; veritabanında belirtecin yalnızca SHA-256 özeti durur. "Beni hatırla" seçilirse 30 gün, seçilmezse tarayıcı kapanana kadar (en fazla 12 saat) geçerlidir.
- Değişiklik yapan istekler yalnızca JSON ve aynı kaynaktan kabul edilir (CSRF'e karşı).
- Giriş, kayıt ve sıfırlama isteklerinde deneme sınırı vardır.
- Admin oturumu ayrı bir çerezle (`SameSite=Strict`, yalnızca `/api/admin` yolunda, 8 saat) taşınır; üye oturumu admin uç noktalarına erişemez.
- Tüm form kuralları sunucuda da kontrol edilir (yaş 16–100, telefon biçimi, paket–kulüp uyumu, onay kutuları vb.).
- Sunucu yalnızca `css/`, `js/` ve listelenen HTML sayfalarını yayınlar; `server/`, `data/` ve `package.json` dışarıdan okunamaz.

## Klasör yapısı

```
server/
  index.js      sunucuyu başlatır
  app.js        Express uygulaması, statik dosyalar
  api.js        /api uç noktaları
  admin.js      /api/admin uç noktaları
  forms.js      eğitmen başvurusu ve dondurma talepleri (üye ve admin uç noktaları)
  bookings.js   ders rezervasyonu, misafir, bilgi güncelleme, üyelik iptali
  seed-classes.js  örnek ders takvimi komutu
  create-admin.js  admin hesabı oluşturma komutu
  db.js         SQLite şeması ve katalog yüklemesi
  catalog.js    ilk açılışta yüklenen paket, şehir ve kulüp verisi
  validate.js   sunucu tarafı doğrulama
  security.js   şifre hash'leme, belirteçler, istek sınırlama
test/          API ve admin API testleri
admin.html, js/admin.js, css/admin.css   yönetim paneli
js/panel.js    üye panelindeki ders, misafir, bilgi ve iptal bölümleri
js/tools.js    hesaplayıcılar, eğitmen başvurusu ve dondurma formu
```

## Not

Fiyatlar, kulüpler ve kurallar örnek amaçlıdır. Ana sayfadaki paket kartları (fiyat, ad, açıklama, özellikler) sayfa açılınca `/api/catalog`'dan doldurulur; HTML'deki metinler yalnızca API'ye ulaşılamazsa görünen yedektir. Paket bilgileri admin panelinin **Paketler** bölümünden değiştirilir. Görseller Unsplash'ten alınmıştır.
