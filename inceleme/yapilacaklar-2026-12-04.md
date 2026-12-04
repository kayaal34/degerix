# Yapılacaklar — 4 Aralık 2026

Sıralama önem derecesine göre. Üstteki iş bitmeden alttakine geçmenin
anlamı yok: 1–3 arası olmadan site satılamaz, 4–6 arası olmadan güvenilmez,
7'den sonrası cila.

Bu liste 3 Aralık'taki `inceleme/codex-2026-12-03.md` denetiminin üstüne
yazıldı; oradaki P1/P2/P3 maddeleri buraya alındı ve 1 Aralık incelemesinden
kalanlarla birleştirildi.

Bugünkü durum: 261 pytest + 5 JS testi geçiyor, 14 sayfada konsol hatası yok,
tasarım yenilemesi (açık tema öncelikli erik–krem paleti) yayında.

---

## 1. Üyelik altyapısını gerçekten ayağa kaldır  ·  P1

Site şu anda üyeliksiz ve kotasız çalışıyor. Ücretli hiçbir şey satılamaz,
ücretsiz üç hak da uygulanamaz, çünkü bağlantılar kurulmadı.

- Frankfurt Supabase projesi, SMTP ve Render bağlantısını kur.
- `0001`–`0004` migration'larını uygula.
- `degerix_quota` rolüne parola verip `LOGIN` aç. Migration bunu `NOLOGIN`
  kuruyor; bu adım elle yapılmazsa üyelik **sessizce** çalışmaz.
- Üç ortam değişkenini gir: `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
  `SUPABASE_QUOTA_DSN`. Sonuncusu bir veritabanı parolası taşır — anon
  anahtardan daha güçlü bir sır, yalnızca sunucuda dursun.
- Adımlar `supabase/KURULUM.md` içinde.

**Doğrulama:** gerçek yeni kayıt → e-posta kodunun gelmesi → tekrar giriş →
ilk üç sorgu → dördüncünün engellenmesi.

## 2. Yayın kapısı  ·  P1

Render sağlık kontrolü şu anda SMTP'yi ve kota bağlantısını sınamıyor.
Üyelik açılıp misafir akışı kilitlenmeden önce üretim bağlantılarını dene ve
geri dönüş yolunu doğrula. Bağlantı kopukken sitenin ne yaptığı bilinmeli.

## 3. İşletme bilgileri  ·  P1

Koşullar, KVKK ve mesafeli satış metinlerinde ünvan, adres, e-posta, telefon,
MERSİS ve vergi numarası hâlâ `[[...]]` yer tutucusu. Doğrulanmış işletme
bilgileri girilmeden ücretli satış açılamaz.

## 4. Fiyat kararı  ·  karar bekliyor

Şu an dört sayfa da "Ücretli planlar henüz satışa açık değil" diyor.
₺199/₺1.790/₺349 rakamları kaldırıldı, çünkü repoda kaynakları yoktu.

Karar senin: satışa açılacaksa rakamlar bir yere dayanmalı ve dört sayfada
aynı anda yazılmalı. Açılmayacaksa bu madde kapanır.

Buna bağlı iki iş:
- Hesabım'da abonelik iptali / yenileme kontrolü yok. Satış açılınca şart.
- Ödeme akışında ayrı mesafeli satış onay kutusu yok.

## 5. Tapusor bütçesi  ·  P1

Canlı ilan akışı açılmadan önce ziyaretçi ve oturumlu kullanıcı bütçeleri
ayrılmalı. Şu anki saatlik bütçe ortak — bir ziyaretçi herkesin hakkını
tüketebilir.

## 6. Modelin görmediği dış test kümesi

Yayımlanan doğruluk iddiasının arkasında duran tek ölçüm, katsayıların
türetildiği ilanlarla aynı kümeden geliyor. Yer ve tarihle ayrılmış, modelin
hiç görmediği bir küme olmadan "%70 kapsama" üretim iddiası olarak
kullanılmamalı.

## 7. Oturum ve veri doğrulamaları  ·  P2

- Supabase tarafında yenileme oturumunu sonlandır; süresi dolmuş jeton, çok
  sekme ve ağ kesintisini gerçek üyelikle test et.
- EVDS seri noktalarının dönem ve değerlerini doğrula; satış özeti için 12
  ardışık takvim ayını test et.

## 8. Erişilebilirlik — kalan tur  ·  P2

Yerel Chromium'da 320–1440 px arası yatay taşma yok, kontrast her iki temada
eşiğin üstünde. Kalanlar:
- Safari ve iOS VoiceOver ile mobil hesap tablosu ve formu.
- `prefers-reduced-motion: reduce` canlı emülasyonla hiç denenmedi; kodda
  doğru görünüyor ama doğrulanmadı.

## 9. Tasarımda kalan pürüzler

Yenileme yapıldı ve yönü doğru: açık tema öncelikli, erik–krem editoryal
palet, iki sütunlu açılış, atlas kartı. İşletim sistemi artık temayı
değiştirmiyor, koyu tema yalnızca ziyaretçi seçerse geliyor. Kalanlar:

- **`--yesil-*` rampası artık erik rengi tutuyor** (`#6a3d59`). İsim yalan
  söylüyor; CSS'i okuyan yanılıyor. `--erik-*` olarak yeniden adlandır.
- **Birincil eylem ikincilden zayıf.** "Parseli bul" devre dışıyken düz krem
  bir hap (`#ebe1d3`), yanındaki ikincil "İli aç" ise parlak
  `--accent-bright`. Sayfanın ana eylemi en silik öğe. Devre dışı durum
  okunur (kontrast 5,22) ama ağırlıksız.
- **Çerez bandı ilk ziyarette içeriği örtüyor.** Ana sayfada sol alttaki form
  alanına, harita sayfasında mobilde "Bulunduğum yeri seç" düğmesine,
  masaüstünde kenar çubuğu altbilgisine biniyor. Kapatılınca sorun bitiyor —
  ama bant tam da ilk ziyarette görünüyor.
- **"Örnek rapor" çıplak bir alt çizgili bağlantı.** Sayfanın ikinci en önemli
  girişi; kart ya da düğme ağırlığı hak ediyor.
- Telefonda arama, bölge keşfi ve örnek rapor bağlantıları peş peşe
  yineleniyor ve ilk anlamlı içeriği aşağı itiyor.

## 10. Ölü kod

`is-loading` sınıfı `style.css`'te 7 yerde tanımlı, HTML ve JS'te hiç
geçmiyor. Dinamik olarak kurulup kurulmadığını doğrula, kurulmuyorsa sil.
(Diğer dört ölü sınıf 3 Aralık'ta temizlendi.)

## 11. Lisans kararı

Depoda LICENSE yok. Koşullar sayfasındaki atıf kaldırıldı, ama ana sayfa
"Kaynak kodu herkese açık" diyor. Sahibinin kararı.

---

## Sırada olmayan ama akılda tutulacak

- Mahalle emsali pilotu — veri sağlayıcı hesabı gerekir.
- Ofis pilotu / kullanım ölçümü — şu anki "izleme yok" çerez politikasıyla
  çelişir, önce politika kararı lazım.
- `giris.js` içinde `başlıklar`, `yenidenİste`, `geriSayım` gibi Türkçe
  karakterli değişken adları var. Geçerli JS, ama noktalı İ yazım hatası
  riski taşıyor.
- Kota çağrıları için bağlantı havuzu yok; her çağrı yeni TLS bağlantısı
  açıyor. Yük artarsa gerekecek.
