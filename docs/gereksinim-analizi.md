# EEMGYM: Gereksinim Analizi Dokümanı

| | |
|---|---|
| **Proje** | EEMGYM spor salonu üyelik ve yönetim sistemi |
| **Ders** | İnternet Programlama |
| **Hazırlayan** | _(ad, soyad, öğrenci no)_ |
| **Sürüm / tarih** | 1.0 / 24.12.2026 |

## 1. Projenin amacı

EEMGYM, birden fazla şehirde kulübü olan örnek bir spor salonu zinciri için geliştirilen web uygulamasıdır.

**Çözülen sorun:** Üyelik başvurusu, dondurma talebi ve eğitmen başvurusu telefonla ya da resepsiyonda alındığında bilgiler dağılır, kurallar (paketin hangi kulüpleri kapsadığı, kalan ücretsiz dondurma günü) elle hesaplanır ve hata yapılır.

**Amaç:**

- Ziyaretçinin paketleri inceleyip internetten üye olabilmesi
- Üyenin üyelik bilgilerini görüp dondurma talebi gönderebilmesi
- Yöneticinin üyeleri, talepleri, paketleri ve kulüpleri tek panelden yönetebilmesi
- Üyelik kurallarının sunucuda, herkes için aynı biçimde uygulanması

## 2. Hedef kullanıcılar

| Grup | İhtiyacı |
|---|---|
| 16 yaş ve üstü, spor salonu arayan kişiler | Fiyat ve kulüpleri karşılaştırmak, hızlıca üye olmak |
| Mevcut üyeler | Paketini, girebildiği salonları ve taahhüt tarihini görmek; üyeliğini dondurmak |
| Eğitmen adayları | İş başvurusu yapmak |
| Salon yönetimi | Üyeleri, talepleri ve kulüp bilgilerini yönetmek |

Kullanıcıların teknik bilgisi olmadığı ve siteye çoğunlukla telefondan girdiği varsayılmıştır.

## 3. Kullanıcı rolleri ve yetkileri

| İşlem | Ziyaretçi | Üye | Admin |
|---|:-:|:-:|:-:|
| Paket ve kulüpleri görme, hesaplama araçları | ✓ | ✓ | ✓ |
| Üye olma | ✓ | – | – |
| Eğitmen başvurusu yapma | ✓ | ✓ | – |
| Kendi üyelik bilgilerini görme | – | ✓ | – |
| Dondurma talebi açma, bekleyen talebini iptal etme | – | ✓ | – |
| Ders ve antrenör seansına yer ayırtma, misafir ekleme | – | ✓ | – |
| İletişim bilgilerini güncelleme, üyelik iptalini bildirme | – | ✓ | – |
| Ders ekleme, düzenleme, silme; katılımcı ve misafirleri görme | – | – | ✓ |
| Tüm üyeleri arama, düzenleme, silme | – | – | ✓ |
| Dondurma taleplerini ve başvuruları sonuçlandırma | – | – | ✓ |
| Paket düzenleme; şehir ve kulüp ekleme, düzenleme, silme | – | – | ✓ |

Admin hesapları üye hesaplarından ayrı tutulur ve siteden açılamaz; yalnızca sunucuda komutla oluşturulur.

## 4. Fonksiyonel gereksinimler

### Ziyaretçi

| No | Gereksinim | Karşılandığı yer |
|---|---|---|
| F1 | Paketler ve fiyatlar veritabanından gelerek gösterilir. | `index.html`, `GET /api/catalog` |
| F2 | Ziyaretçi paket, kulüp ve kişisel bilgilerini girerek üç adımda üye olur. | `uye-ol.html`, `POST /api/auth/register` |
| F3 | Eğitmen adayı başvuru formu gönderir. | `egitmen-ol.html`, `POST /api/trainer-applications` |
| F4 | Günlük kalori ihtiyacı ve vücut kitle indeksi hesaplanır. | `kalori-hesaplama.html`, `vki-hesaplama.html` |

### Üye

| No | Gereksinim | Karşılandığı yer |
|---|---|---|
| F5 | Üye e-posta ya da telefonla giriş yapar ve çıkış yapar. | `giris.html`, `POST /api/auth/login`, `/logout` |
| F6 | Üye şifresini süreli ve tek kullanımlık bağlantıyla yeniler. | `sifre-yenile.html`, `POST /api/auth/forgot`, `/reset` |
| F7 | Üye paketini, ana kulübünü, taahhüt bitişini ve girebildiği salonları görür. | `uye-paneli.html`, `GET /api/me` |
| F8 | Üye dondurma talebi açar, durumunu izler ve bekleyen talebini iptal eder. | `uyelik-dondurma.html`, `/api/freeze-requests` |
| F15 | Üye ders takvimini görür, yer ayırtır ve rezervasyonunu iptal eder. | `uye-paneli.html`, `/api/classes`, `/api/reservations` |
| F16 | Üye misafir ekler ve siler; ücret pakete göre hesaplanır. | `uye-paneli.html`, `/api/guests` |
| F17 | Üye e-posta, telefon ve bildirim tercihini şifresini girerek günceller. | `uye-paneli.html`, `PUT /api/me` |
| F18 | Üye üyelik iptalini bildirir ya da bildirimini geri alır. | `uye-paneli.html`, `/api/me/cancellation` |
| F20 | Üye paketini bir üst pakete yükseltir. | `uye-paneli.html`, `PUT /api/me/plan` |
| F21 | Üye indirimli ek antrenör seansı paketi ister; admin ödemeyi işaretleyince seanslar açılır. | `uye-paneli.html`, `admin.html`, `/api/trainer-orders` |

### Admin

| No | Gereksinim | Karşılandığı yer |
|---|---|---|
| F9 | Admin ayrı bir ekrandan giriş yapar ve şifresini değiştirir. | `admin.html`, `/api/admin/login`, `/password` |
| F10 | Üye sayıları, son kayıtlar ve aylık gelir özetlenir. | `GET /api/admin/stats` |
| F11 | Üyeler aranır, filtrelenir, düzenlenir ve silinir. | `/api/admin/members` |
| F12 | Dondurma talepleri onaylanır ya da not yazılarak reddedilir. | `/api/admin/freeze-requests` |
| F13 | Eğitmen başvurularının durumu değiştirilir, başvurular silinir. | `/api/admin/trainer-applications` |
| F14 | Paketler düzenlenir; şehir ve kulüpler eklenir, düzenlenir, silinir. | `/api/admin/plans`, `/cities`, `/clubs` |
| F19 | Dersler eklenir (haftalık tekrarla), düzenlenir, silinir; katılımcılar ve misafirler görülür. | `/api/admin/classes`, `/guests` |

## 5. İş kuralları

| No | Kural |
|---|---|
| K1 | Üye olmak için en az 16 yaşında olmak, KVKK metnini ve üyelik sözleşmesini onaylamak gerekir. |
| K2 | Bir e-posta ya da telefonla yalnızca bir üyelik açılabilir. |
| K3 | Ana kulübün türü, seçilen paketin kapsadığı türlerden biri olmalıdır. |
| K4 | **Tek Kulüp** yalnızca ana kulübe, **Tüm Şehir** ana kulübün şehrindeki Kulüp, Stüdyo ve Demir salonlarına, **Plus** tüm kulüplere giriş verir. |
| K5 | Üyelik 12 ay taahhütlüdür; onaylanan dondurma süresi kadar uzar. |
| K6 | Dondurma en az 7 gündür. Ücretsiz hak yılda, aylık ödeyen üyede 15, peşin ödeyen üyede 30 gündür. |
| K7 | Ücretsiz hak bitince en fazla 90 gün ücretli dondurma yapılabilir; başlayan her 30 gün için 250 TL alınır. |
| K8 | Bir üyenin aynı anda tek açık dondurma talebi olabilir. |
| K9 | Üyeliği iptal edilen kişi giriş yapamaz. |
| K10 | Üyesi, ileri tarihli dersi ya da misafiri olan kulüp ve içinde kulüp olan şehir silinemez. |
| K11 | Rezervasyon dersten 48 saat önce açılır; Tüm Şehir ve Plus üyelerine Stüdyo salonlarında 72 saat önce. En geç 2 saat kala iptal edilir. |
| K12 | Bir derse kontenjandan fazla ya da aynı üye için iki kez yer ayrılmaz. |
| K13 | Açık hava grupları Tüm Şehir ve Plus'a, antrenör seansları Plus'a (ayda 2) ve ek seans paketi alan üyelere açıktır. |
| K14 | Plus üyenin ayda bir misafiri ücretsizdir; diğer misafirler günlük 300 TL'dir. |
| K15 | Üyelik iptali en az 30 gün önce bildirilir ve taahhüt dolmadan geçerli olmaz. |
| K16 | Üye yalnızca üst pakete geçebilir; yeni paket hemen geçerlidir. |
| K17 | Ek antrenör seansı paketlerinde %20 indirim uygulanır; ücret resepsiyonda ödenir. |

Fiyatlar ve kurallar örnek amaçlıdır.

## 6. Veri gereksinimleri

Veritabanı **SQLite**'tır; Node.js'in yerleşik `node:sqlite` modülüyle kullanılır. Şema `server/db.js` dosyasındadır.

| Tablo | Tuttuğu veri | İlişki |
|---|---|---|
| `plans` | Üyelik paketleri | |
| `cities` | Şehirler | |
| `clubs` | Kulüpler | `city_id` → `cities` |
| `members` | Üyeler | `plan_id` → `plans`, `club_id` → `clubs` |
| `sessions` | Üye oturumları | `member_id` → `members` |
| `password_resets` | Şifre sıfırlama bağlantıları | `member_id` → `members` |
| `freeze_requests` | Dondurma talepleri | `member_id` → `members` |
| `trainer_applications` | Eğitmen başvuruları | `tercih` → `clubs` (boş olabilir) |
| `classes` | Dersler ve antrenör seansları | `club_id` → `clubs` |
| `reservations` | Rezervasyonlar (üye–ders, çoka çok) | `class_id` → `classes`, `member_id` → `members` |
| `guests` | Misafir kayıtları | `member_id` → `members`, `club_id` → `clubs` |
| `trainer_orders` | Ek antrenör seansı paketleri | `member_id` → `members` |
| `admins` | Yönetici hesapları | |
| `admin_sessions` | Yönetici oturumları | `admin_id` → `admins` |

## 7. Fonksiyonel olmayan gereksinimler

| Konu | Gereksinim |
|---|---|
| Güvenlik | Şifreler düz metin saklanmaz, `scrypt` ile hash'lenir. Oturum çerezi `HttpOnly`'dir. SQL sorguları parametrelidir. Giriş denemeleri sınırlanır. |
| Doğrulama | Form kuralları tarayıcıda ve sunucuda ayrı ayrı kontrol edilir; hata ilgili alanın altında gösterilir. |
| Kullanılabilirlik | Arayüz Türkçedir; telefon, tablet ve masaüstünde kullanılabilir. |
| Veri bütünlüğü | İlişkiler foreign key, durum alanları `CHECK` kısıtıyla korunur. |
| Kurulum | Ayrı veritabanı sunucusu gerekmez; `npm install` ve `npm start` yeterlidir. |
| Test | API ve veritabanı kuralları `npm test` ile otomatik sınanır. |

## 8. Kısıtlar

- Node.js 22.13 ya da üstü gerekir.
- Gerçek e-posta servisi bağlı değildir; şifre sıfırlama bağlantısı sunucu terminaline yazılır.
- Görseller ve yazı tipleri için internet bağlantısı gerekir.

## 9. Kapsam

**Bu sürümde olanlar:** 4. bölümdeki F1–F21 gereksinimleri.

**Bu sürümde olmayanlar (ileride eklenebilir):**

- Online ödeme
- Video antrenmanlar
- E-posta ve SMS gönderimi
- Mobil uygulama

Kapsam, bir ders projesinde tamamlanabilmesi için üyelik yaşam döngüsüyle (kayıt, rezervasyon, misafir, dondurma, iptal, yönetim) sınırlanmıştır.
