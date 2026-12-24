# Veritabanı Tasarımı

Veritabanı **SQLite**'tır ve Node.js'in yerleşik `node:sqlite` modülüyle kullanılır. 14 tablo vardır. Şema `server/db.js` dosyasındadır; veritabanı dosyası ilk açılışta `data/eemgym.db` olarak oluşur.

## ER diyagramı

Okunabilirlik için yalnızca anahtarlar ve önemli alanlar gösterilmiştir.

```mermaid
erDiagram
    cities ||--o{ clubs : "bulunur"
    plans ||--o{ members : "seçilir"
    clubs ||--o{ members : "ana kulüp"
    members ||--o{ sessions : "oturum açar"
    members ||--o{ password_resets : "sıfırlama ister"
    members ||--o{ freeze_requests : "dondurma ister"
    members ||--o{ reservations : "yer ayırtır"
    classes ||--o{ reservations : "alır"
    clubs ||--o{ classes : "düzenler"
    members ||--o{ guests : "ekler"
    clubs ||--o{ guests : "ağırlar"
    members ||--o{ trainer_orders : "satın alır"
    clubs |o--o{ trainer_applications : "tercih edilir"
    admins ||--o{ admin_sessions : "oturum açar"

    plans {
        TEXT id PK
        TEXT name
        INTEGER price "kuruş"
        TEXT access "home, city, all"
    }
    cities {
        TEXT id PK
        TEXT label
    }
    clubs {
        TEXT id PK
        TEXT city_id FK
        TEXT district
        TEXT type
    }
    members {
        INTEGER id PK
        TEXT email UK
        TEXT tel UK
        TEXT password_hash
        TEXT plan_id FK
        TEXT club_id FK
        TEXT status "aktif, dondurulmus, iptal"
        TEXT cancel_requested_at
    }
    sessions {
        TEXT token_hash PK
        INTEGER member_id FK
        INTEGER expires_at
    }
    password_resets {
        TEXT token_hash PK
        INTEGER member_id FK
        INTEGER expires_at
        INTEGER used_at
    }
    freeze_requests {
        INTEGER id PK
        INTEGER member_id FK
        TEXT start
        INTEGER days
        INTEGER cost "kuruş"
        TEXT status
        TEXT phase
    }
    classes {
        INTEGER id PK
        TEXT club_id FK
        TEXT kind "grup, acikhava, antrenor"
        TEXT starts_at
        INTEGER capacity
    }
    reservations {
        INTEGER id PK
        INTEGER class_id FK
        INTEGER member_id FK
        INTEGER extra
    }
    guests {
        INTEGER id PK
        INTEGER member_id FK
        TEXT club_id FK
        TEXT date
        INTEGER fee "kuruş"
    }
    trainer_orders {
        INTEGER id PK
        INTEGER member_id FK
        INTEGER sessions
        INTEGER price "kuruş"
        TEXT status
    }
    trainer_applications {
        INTEGER id PK
        TEXT tercih FK "boş olabilir"
        TEXT adsoyad
        TEXT status
    }
    admins {
        INTEGER id PK
        TEXT username UK
        TEXT password_hash
    }
    admin_sessions {
        TEXT token_hash PK
        INTEGER admin_id FK
        INTEGER expires_at
    }
```

## Tasarım kararları

| Karar | Neden |
|---|---|
| Paket ve kulüp bilgisi üyeye kopyalanmaz, `plan_id` ve `club_id` ile bağlanır | Fiyat değişince tek satır güncellenir, veri tekrarı olmaz |
| Kulübün şehri üyede tutulmaz | Şehir `clubs` üzerinden bulunur (`members → clubs → cities`) |
| `reservations` ayrı bir ara tablodur | Bir üye çok derse, bir derse çok üye katılır (çoka çok ilişki) |
| Para tutarları kuruş olarak `INTEGER` saklanır | Ondalıklı sayı hataları önlenir |
| Oturum tablolarında belirtecin SHA-256 özeti saklanır | Veritabanı sızsa bile oturumlar kullanılamaz |
| `plans.types`, `plans.features` ve `trainer_applications.uzmanlik` JSON dizisidir | Kısa listelerdir. Tam normalizasyonda ayrı tablo olurlardı; sadelik tercih edildi |
| Misafir ve seans paketi ücreti kaydın içinde de tutulur | Fiyat sonradan değişse bile o günkü tutar korunur |

## Veri bütünlüğü

- **Primary key:** Her tabloda vardır.
- **Foreign key:** Her bağlantıda `PRAGMA foreign_keys = ON` ile etkinleştirilir.
- **UNIQUE:** Üye e-postası, telefonu, admin kullanıcı adı ve `reservations (class_id, member_id)`.
- **CHECK:** Durum, tür, ödeme şekli, kontenjan ve ücret alanlarında geçersiz değeri reddeder.
- **Transaction:** Katalog yükleme, şifre sıfırlama, tekrarlı ders ekleme ve şema yükseltme ya tamamen yapılır ya hiç yapılmaz.

| Silinen kayıt | Ne olur? |
|---|---|
| Üye | Oturumları, talepleri, rezervasyonları, misafirleri ve seans paketleri de silinir (`CASCADE`) |
| Ders | Rezervasyonları da silinir (`CASCADE`) |
| Kulüp | Üyesi, ileri tarihli dersi ya da misafiri varsa silinmez. Silinirse eğitmen başvurusundaki tercih boşalır (`SET NULL`) |
| Şehir | İçinde kulüp varsa silinmez |

## Veritabanı işlemleri (CRUD)

| İşlem | Örnek |
|---|---|
| Create | Üye kaydı, rezervasyon, misafir, ders ekleme (`INSERT`) |
| Read | Üye arama, ders takvimi, aylık gelir (`SELECT`, `JOIN`, `GROUP BY`) |
| Update | Üye bilgisi, paket fiyatı, talep onayı (`UPDATE`) |
| Delete | Rezervasyon iptali, ders, kulüp ve üye silme (`DELETE`) |

Kullanıcıdan gelen değerler sorgulara `?` parametresiyle verilir; bu, SQL injection'ı önler:

```js
db.prepare('SELECT id, password_hash, status FROM members WHERE email = ?').get(email);
```
