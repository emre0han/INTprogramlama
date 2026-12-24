# Admin API

Bütün adresler `/api/admin` ile başlar. Ziyaretçi ve üye adresleri [README](../README.md#api) içindedir.

- Giriş dışındaki her istek admin oturumu ister; oturum yoksa **401** döner.
- `POST` ve `PUT` istekleri JSON gönderir, bütün yanıtlar JSON'dur.
- Doğrulama hatası `{ "error": "...", "fields": { "alan": "mesaj" } }` biçimindedir.

## Durum kodları

| Kod | Anlamı |
|---|---|
| 200 | İşlem başarılı |
| 201 | Kayıt oluşturuldu |
| 400 | Eksik ya da hatalı veri |
| 401 | Oturum yok ya da giriş bilgisi yanlış |
| 403 | İstek başka bir siteden geliyor |
| 404 | Kayıt bulunamadı |
| 409 | İşlem mevcut verilerle çelişiyor (ör. üyesi olan kulübü silmek) |
| 415 | İstek JSON değil |
| 429 | Çok fazla giriş denemesi |

## Oturum ve özet

| Yöntem | Yol | Açıklama |
|---|---|---|
| POST | `/login` | Giriş (`username`, `password`) |
| POST | `/logout` | Çıkış |
| GET | `/me` | Giriş yapan admin |
| POST | `/password` | Şifre değiştirme (`current`, `next`) |
| GET | `/stats` | Üye sayıları, aylık gelir, bekleyen işler |

## Üyeler

| Yöntem | Yol | Açıklama |
|---|---|---|
| GET | `/members` | Arama ve filtre: `?q=&status=&plan=&city=&page=` (sayfada 25 üye) |
| GET | `/members/:id` | Üye ayrıntısı |
| PUT | `/members/:id` | Üye düzenleme (`ad`, `soyad`, `email`, `tel`, `dogum`, `paket`, `kulup`, `status`, `kampanya`, `note`) |
| DELETE | `/members/:id` | Üye silme |
| POST | `/members/:id/end-sessions` | Üyenin oturumlarını kapatma |

## Paket, şehir ve kulüpler

| Yöntem | Yol | Açıklama |
|---|---|---|
| GET | `/catalog` | Paketler, şehirler, kulüpler ve üye sayıları |
| PUT | `/plans/:id` | Paket düzenleme (`name`, `price`, `tagline`, `rule`, `features`, `img`, `types`, `access`) |
| POST | `/cities` | Şehir ekleme (`label`) |
| PUT | `/cities/:id` | Şehir adını değiştirme (`label`) |
| DELETE | `/cities/:id` | Şehir silme |
| POST | `/clubs` | Kulüp ekleme (`city_id`, `district`, `type`, `assumed`) |
| PUT | `/clubs/:id` | Kulüp düzenleme (aynı alanlar) |
| DELETE | `/clubs/:id` | Kulüp silme |

## Dersler, misafirler ve seans paketleri

| Yöntem | Yol | Açıklama |
|---|---|---|
| GET | `/classes` | Yaklaşan dersler (`?club=` ile filtre) |
| GET | `/classes/:id` | Ders ve katılımcıları |
| POST | `/classes` | Ders ekleme (`kind`, `title`, `trainer`, `club_id`, `starts_at`, `duration`, `capacity`, `weeks`) |
| PUT | `/classes/:id` | Ders düzenleme (`weeks` dışında aynı alanlar) |
| DELETE | `/classes/:id` | Dersi rezervasyonlarıyla silme |
| GET | `/guests` | Beklenen misafirler |
| GET | `/trainer-orders` | Ek antrenör seansı paketleri |
| PUT | `/trainer-orders/:id` | Ödemeyi işleme ya da iptal (`status`: `odendi`, `iptal`) |

## Talepler ve başvurular

| Yöntem | Yol | Açıklama |
|---|---|---|
| GET | `/freeze-requests` | Dondurma talepleri (`?status=` ile filtre) |
| POST | `/freeze-requests/:id/approve` | Onaylama |
| POST | `/freeze-requests/:id/reject` | Reddetme (`note`) |
| GET | `/trainer-applications` | Eğitmen başvuruları (`?status=` ile filtre) |
| PUT | `/trainer-applications/:id` | Durum değiştirme (`yeni`, `gorusulecek`, `olumsuz`, `arsiv`) |
| DELETE | `/trainer-applications/:id` | Başvuru silme |

## Örnek

```http
POST /api/admin/classes
Content-Type: application/json

{ "kind": "grup", "title": "Yoga", "club_id": "ist-kadikoy",
  "starts_at": "2027-01-15T19:00", "duration": 50, "capacity": 20, "weeks": 4 }
```

Yanıt, **201**: `{ "created": 4 }`
