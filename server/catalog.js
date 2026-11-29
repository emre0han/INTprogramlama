/* Başlangıç verisi: paketler, şehirler ve kulüpler.
   Sunucu her açılışta bu listeyi veritabanına yazar (varsa günceller).
   "assumed: true" olan kulüpler henüz müşteri tarafından onaylanmamış örnek verilerdir. */

const TYPE_LABEL = { kulup: 'Kulüp', studyo: 'Stüdyo', demir: 'Demir', plus: 'Plus' };

/* access: kulüp erişim kuralı
   - home: yalnızca ana kulüp
   - city: ana kulübün şehrindeki, paketin türlerine uyan tüm kulüpler
   - all:  tüm şehirlerde paketin türlerine uyan tüm kulüpler */
const PLANS = [
  {
    id: 'tek-kulup', name: 'Tek Kulüp', price: 129000, access: 'home',
    types: ['kulup', 'demir'],
    tagline: 'Hep aynı salona gidenler için',
    features: ['Seçtiğin bir EEMGYM Kulüp veya Demir', 'Sınırsız grup dersi', 'Üye panelinde video antrenmanlar'],
    rule: 'Tek Kulüp paketinde yalnızca Kulüp ve Demir salonları seçilebilir.',
    img: 'https://images.unsplash.com/photo-1571902943202-507ec2618e8f?w=800&q=70&auto=format'
  },
  {
    id: 'tum-sehir', name: 'Tüm Şehir', price: 179000, access: 'city',
    types: ['kulup', 'studyo', 'demir'],
    tagline: 'Evle iş arasında gidip gelenler için',
    features: ['Şehrindeki tüm Kulüp, Stüdyo ve Demir salonları', 'Stüdyo derslerinde öncelikli rezervasyon', 'Açık hava grupları', 'Ayda bir vücut analizi'],
    rule: 'Ana kulübün kartının tanımlı olduğu salon; şehrindeki tüm Kulüp, Stüdyo ve Demir salonlarına da girersin. Plus salonları bu pakete dahil değil.',
    img: 'https://images.unsplash.com/photo-1517130038641-a774d04afb3c?w=800&q=70&auto=format'
  },
  {
    id: 'plus', name: 'Plus', price: 249000, access: 'all',
    types: ['kulup', 'studyo', 'demir', 'plus'],
    tagline: 'Havuz ve sauna isteyenler için',
    features: ['Tüm kulüpler, Plus dahil, dört şehirde', 'Havuz, sauna ve buhar odası', 'Ayda iki kişisel antrenör seansı', 'Ayda bir misafir girişi'],
    rule: 'Ana kulübün kartının tanımlı olduğu salon; Plus ile dört şehirdeki tüm kulüplere girersin.',
    img: 'https://images.unsplash.com/photo-1530549387789-4c1017266635?w=800&q=70&auto=format'
  }
];

const CITIES = [
  { id: 'istanbul', label: 'İstanbul', clubs: [
    { id: 'ist-kadikoy', district: 'Kadıköy', type: 'kulup' },
    { id: 'ist-besiktas', district: 'Beşiktaş', type: 'plus' },
    { id: 'ist-atasehir', district: 'Ataşehir', type: 'studyo', assumed: true },
    { id: 'ist-bakirkoy', district: 'Bakırköy', type: 'demir', assumed: true },
    { id: 'ist-sisli', district: 'Şişli', type: 'kulup', assumed: true },
    { id: 'ist-uskudar', district: 'Üsküdar', type: 'kulup', assumed: true },
    { id: 'ist-maltepe', district: 'Maltepe', type: 'demir', assumed: true }
  ] },
  { id: 'ankara', label: 'Ankara', clubs: [
    { id: 'ank-cankaya', district: 'Çankaya', type: 'plus' },
    { id: 'ank-kizilay', district: 'Kızılay', type: 'demir', assumed: true },
    { id: 'ank-umitkoy', district: 'Ümitköy', type: 'kulup', assumed: true },
    { id: 'ank-batikent', district: 'Batıkent', type: 'studyo', assumed: true }
  ] },
  { id: 'izmir', label: 'İzmir', clubs: [
    { id: 'izm-alsancak', district: 'Alsancak', type: 'kulup' },
    { id: 'izm-karsiyaka', district: 'Karşıyaka', type: 'plus', assumed: true },
    { id: 'izm-bornova', district: 'Bornova', type: 'studyo', assumed: true }
  ] },
  { id: 'sivas', label: 'Sivas', clubs: [
    { id: 'siv-istasyon', district: 'İstasyon Caddesi', type: 'kulup', assumed: true }
  ] }
];

module.exports = { TYPE_LABEL, PLANS, CITIES };
