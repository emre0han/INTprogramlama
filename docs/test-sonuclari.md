# Test Sonuçları

| | |
|---|---|
| **Tarih** | 24.12.2026 |
| **Ortam** | Windows 11, Node.js 26.13.1 |
| **Araç** | Node.js'in yerleşik test aracı (`node:test`) |
| **Sonuç** | **45 test, 45 başarılı, 0 hatalı** |
| **Satır kapsamı** | %97,29 (dal kapsamı %74,52) |

Testleri çalıştırmak için `npm test`, kapsamı görmek için `node --test --experimental-test-coverage` yazılır. Testler bellek içi veya geçici bir veritabanı kullanır; gerçek veriye dokunmaz.

## 1. Otomatik testler

| Dosya | Test | Ne sınanır? |
|---|:-:|---|
| `test/api.test.js` | 12 | Kayıt, giriş, çıkış, şifre sıfırlama, oturum, katalog |
| `test/admin.test.js` | 14 | Admin girişi, üye yönetimi, paket, şehir ve kulüp işlemleri |
| `test/forms.test.js` | 6 | Eğitmen başvurusu, dondurma talebi ve onayı |
| `test/bookings.test.js` | 11 | Rezervasyon, misafir, bilgi güncelleme, iptal, paket yükseltme, ek seans |
| `test/db.test.js` | 2 | Veritabanı kısıtları, eski veritabanının yükseltilmesi |

## 2. Form ve hatalı veri testleri

| Gönderilen hatalı veri | Beklenen | Sonuç |
|---|---|:-:|
| Kayıtta eksik ya da geçersiz alanlar | 400, alan bazında mesaj | ✓ |
| Aynı e-posta ya da telefonla ikinci kayıt | 409 | ✓ |
| Pakete dahil olmayan kulüp | 400 | ✓ |
| Geçmiş tarihli ya da 7 günden kısa dondurma | 400 | ✓ |
| Tek kelimelik misafir adı, geçmiş tarih | 400 | ✓ |
| Bilgi güncellemede yanlış şifre | 400 | ✓ |
| Üç ondalıklı paket fiyatı (19,999) | 400 | ✓ |
| Geçmiş tarihli ya da kontenjanı 0 olan ders | 400 | ✓ |

## 3. API ve yetki testleri

| Durum | Beklenen | Sonuç |
|---|---|:-:|
| Oturumsuz `/api/me` | 401 | ✓ |
| Üye oturumuyla admin adresi | 401 | ✓ |
| Yanlış şifreyle giriş | 401 | ✓ |
| Paketin kapsamadığı kulübün dersi | 403 | ✓ |
| Başka sitenin gönderdiği istek (CSRF) | 403 | ✓ |
| JSON olmayan istek | 415 | ✓ |
| Başka üyenin rezervasyonunu iptal etme | 404 | ✓ |
| Dolu derse yer ayırtma, aynı derse ikinci rezervasyon | 409 | ✓ |
| Üyesi olan kulübü silme | 409 | ✓ |
| `server/` dosyalarını tarayıcıdan isteme | 404 | ✓ |

## 4. Tarayıcı testi

Microsoft Edge'de, projenin ayrı bir kopyasında denendi.

| Adım | Sonuç |
|---|:-:|
| Üye derse yer ayırttı, "Rezervasyonların" listesinde göründü | ✓ |
| Boş misafir formu uyarı verdi, dolu form kaydedildi | ✓ |
| Telefon numarası güncellendi ve panelde değişti | ✓ |
| Üyelik iptal bildirimi kaydedildi | ✓ |
| Tek Kulüp'ten Tüm Şehir'e geçildi, fiyat ve salon sayısı güncellendi | ✓ |
| Ek seans istendi, admin "Ödendi" dedi, seansla yer ayırtıldı | ✓ |
| Admin ders ekledi, katılımcıyı ve misafiri gördü | ✓ |
| Üye paneli 1280 ve 390 piksel genişlikte yatay taşma yapmadı | ✓ |

## 5. Bulunan ve düzeltilen hatalar

| No | Hata | Neden | Düzeltme |
|---|---|---|---|
| H1 | 19,99 TL gibi geçerli fiyatlar reddediliyordu | JavaScript'te `19.99 * 100` tam 1999 çıkmaz | Küçük yuvarlama farkına izin verildi (`server/validate.js`) |
| H2 | İki şehre aynı ad verilebiliyordu | Ad kontrolü yalnızca eklemede vardı | Düzenlemeye de eklendi (`server/admin.js`) |
| H3 | Dondurma, taahhüt bitişini uzatmıyordu | Bitiş tarihi hep 12 ay hesaplanıyordu | Onaylanan dondurma günleri eklendi |
| H4 | Veritabanı geçersiz durum değerlerini kabul ediyordu | `CHECK` ve bir foreign key eksikti | Kısıtlar eklendi (`server/db.js`) |

H1–H4 için, hatanın geri dönmesini yakalayacak testler yazıldı.

## 6. Test edilmeyenler

- Yük ve performans testi yapılmadı.
- Edge dışındaki tarayıcılarda ve gerçek telefonda deneme yapılmadı.
- E-posta gönderimi yoktur; sıfırlama bağlantısının sunucu terminaline yazıldığı sınandı.
