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

4 Aralık'ta panel denetlendi (ayrı **Değerix** organizasyonu, Free plan).
Üretim projesi `degerix-eu` / `aajtahccfkvtjnyisrcb`, bölge **Central EU
(Frankfurt)** — doğrulandı. 5 Aralık'ta karar: **tek veritabanı.** Sydney'deki
`degerix` şema denemesi 9 Aralık'ta silindi; kod artık adres ile DSN'in aynı projeyi
gösterdiğini denetliyor (`accounts.single_project`), göstermiyorlarsa üyeliği
hiç açmıyor.

- [x] Frankfurt projesi açık ve Healthy.
- [x] `0001`–`0004` şeması uygulanmış: üç tablo ve `degerix_quota` rolü var.
  (Panel "No migrations" diyor — CLI geçmişi boş, şema elle kurulmuş.)
- [x] E-posta sağlayıcısı açık, telefon kapalı, Site URL
  `https://degerix.onrender.com`.
- [ ] **`degerix_quota` rolünde `LOGIN` kapalı ve parolası yok.** Bu adım
  yapılmadan `SUPABASE_QUOTA_DSN` bağlanamaz; üyelik **sessizce** çalışmaz.
- [ ] **Custom SMTP kapalı.** Panel şablonları kilitliyor, varsayılan şablon
  kod değil bağlantı yolluyor. Giriş formu kod beklediği için kayıt akışı
  SMTP bağlanmadan tamamlanamaz. (Brevo adımları `KURULUM.md` 2. bölümde.)
- [ ] Render'da üç ortam değişkenini gir: `SUPABASE_URL`,
  `SUPABASE_ANON_KEY`, `SUPABASE_QUOTA_DSN`. Sonuncusu bir veritabanı
  parolası taşır — anon anahtardan daha güçlü bir sır, yalnızca sunucuda
  dursun.
- [x] Kullanılmayan `degerix` (Sydney) projesi **9 Aralık'ta silindi**;
      önce boş olduğu doğrulandı (0 kullanıcı, üç tabloda 0 satır). Değerix
      organizasyonunda tek proje kaldı: `degerix-eu`.
- Kalan altı elle adım, hazır değerlerle: `supabase/SON-ADIMLAR.md`.

**Doğrulama:** gerçek yeni kayıt → e-posta kodunun gelmesi → tekrar giriş →
ilk üç sorgu → dördüncünün engellenmesi.

## 2. Yayın kapısı  ·  5 Aralık'ta kapatıldı

`GET /api/health/uyelik` eklendi: kota veritabanına bağlanıp rolün üç kota
fonksiyonunu çağırma yetkisini sorar, Supabase kimlik servisinin panel
ayarlarını okur, hazır değilse **503** döner. Hiçbir şey yazmaz, posta
göndermez. Yanıt yalnızca durum adı ve Türkçe açıklama taşır — adres,
parola ya da veritabanı hata metni geçmez (`test_sir_sizdirmiyor`).

Ayırt ettiği durumlar: `giris_reddedildi` (parola yanlış **ya da rolde
LOGIN kapalı** — 1. maddenin elle adımı), `tanimsiz`, `ulasilamadi`,
`eksik_sema`, `yetki_yok`, ve panel tarafında `eposta_kapali`,
`kayit_kapali`, `dogrulama_kapali`.

`/api/health` hep 200 kalıyor ve artık `membership` alanını da söylüyor:
Render'ın sağlık kontrolü oraya bakıyor, üyelik kopukken site misafir
modunda çalışmaya devam ediyor ve sunucuyu yeniden başlatmak bir şeyi
düzeltmez.

**Kapanmayan tek bacak:** SMTP sunucudan sınanamıyor. Postayı Supabase
atıyor ve ayar dışarıya hiç görünmüyor; sonda bunu "hazır" diye
geçiştirmek yerine `dogrulanamaz` diyor. Tek kanıt gerçek bir kayıt.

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

## 5. Tapusor bütçesi  ·  9 Aralık'ta konusuz kaldı

**Tapusor entegrasyonu aynı gün tamamen kaldırıldı** (sağlayıcı kredi
istiyor; proje ücretsiz kaynaklarla çalışıyor): `app/tapusor.py`,
`static/listings.js`, `tests/test_tapusor.py`, `/api/listings/nearby` ucu,
`TAPUSOR_*` değişkenleri ve ilgili belgeler gitti. Aşağıdaki bütçe işi
bugün için konusuzdur; ücretli bir sağlayıcıya dönülürse yeniden gerekir.

<details><summary>Kaldırılan çözümün kaydı</summary>

Saatlik bütçe ikiye bölündü: `TAPUSOR_GUEST_REQUESTS_PER_HOUR` (verilmezse
toplamın yarısı) ziyaretçilerin tavanı, kalanı girişli kullanıcıya saklanıyor.
Üye tüm bütçeyi kullanabilir; ziyaretçi payı bitince üyeye hep bir artık
kalıyor. Üyelik kapalıyken bölme uygulanmıyor — ikinci sınıf ziyaretçi olmaz.
Oturum `/api/listings/nearby`'de jetonla doğrulanıyor; doğrulama patlarsa
istek ziyaretçi sayılıyor, ilan akışı üyelik kesintisinde durmuyor.

Kalan pürüz: ziyaretçi payını da tek bir ziyaretçi tüketebilir. Kişi başı
tavan (IP) ayrı bir iş.

</details>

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
- [x] `prefers-reduced-motion: reduce` **9 Aralık'ta canlı denendi**
  (Playwright emülasyonu): ana sayfada tercih kapalıyken 2 öğe
  animasyonlu, açıkken 0. Haritada kalan tek animasyon `.spinner`,
  o da bilerek 2 saniyeye yavaşlatılmış (`style.css:1062`). Geriye kalan
  tek geçiş `summary` üzerindeki 0,18 sn **kenar rengi** geçişi —
  hareket değil, renk.

## 9. Tasarımda kalan pürüzler  ·  4 Aralık'ta kapatıldı

Yenileme yapıldı ve yönü doğru: açık tema öncelikli, erik–krem editoryal
palet, iki sütunlu açılış, atlas kartı. İşletim sistemi artık temayı
değiştirmiyor, koyu tema yalnızca ziyaretçi seçerse geliyor. Kalanlar:

- [x] **`--yesil-*` rampası erik rengi tutuyordu.** `--erik-*` oldu; değerler
  aynı, `test_tema.py`'deki rampa listesi de güncellendi.
- [x] **Birincil eylem ikincilden zayıftı.** Devre dışı "Parseli bul" düz krem
  bir haptı; marka rengini koruyan soluk bir hale geldi. Kontrast 5,22 → 6,89.
  Etkinleşince dolu erik düğme (kontrast 8,66).
- [x] **Çerez bandı altındaki düğmeleri örtüyordu.** Bant açıkken yüksekliği
  `--cerez-bant-h` belirtecine yazılıyor, harita paneli kendine yer açıyor.
  Telefonda bant 176 px'ten 158 px'e indi. Ölçüm: 375×667 ve 1280×900'de
  "Bulunduğum yeri seç" ve altbilgi bağlantılarıyla örtüşme sıfır.
- [x] **"Örnek rapor" çıplak bir bağlantıydı.** Sınırı olan bir hap oldu.
- [x] **Telefonda ana eylem kıvrımın altındaydı.** 375×667'de "Parseli bul"
  50 px aşağıdaydı; başlık bloğu sıkıştırıldı, şimdi kıvrımın içinde.
  Bağlantıların hiçbiri kaldırılmadı, yalnızca üstteki boşluk azaltıldı.

**Kalan tek pürüz:** telefonda çerez bandı hâlâ ana sayfadaki "Parseli bul"
düğmesinin üstüne biniyor (667 px yükseklikte bant ekranın alt dörtte birini
kaplıyor). Kullanıcı tek dokunuşla kapatabiliyor ya da kaydırabiliyor.
Daha ileri gitmek bandın rıza metnini kısaltmayı gerektirir; o da bilgilendirme
yükümlülüğünü zayıflatır.

## 10. Ölü kod  ·  5 Aralık'ta kapatıldı

`is-loading` (7 tanım ve yalnız onun kullandığı `parilti` keyframes) ve
`.plan-card` (üç seçici listesinde) silindi. İkisi de HTML ve JS'te hiç
geçmiyordu, dinamik de kurulmuyordu. (Diğer dört ölü sınıf 3 Aralık'ta
temizlendi.)

## 11. Lisans kararı

Depoda LICENSE yok. Koşullar sayfasındaki atıf kaldırıldı; "Kaynak kodu
herkese açık" ifadesi de `static/` içinde artık geçmiyor (5 Aralık'ta
arandı). Madde yalnız "LICENSE eklenecek mi" kararına indi. Sahibinin
kararı.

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

## 12. Eski incelemelerden taşınmamış işler  ·  5 Aralık'ta bulundu

5 Aralık taramasında, kapanmadığı hâlde bu listeye alınmamış maddeler
çıktı. Ayrıntılar `inceleme/durum-2026-12-05.md` 6. bölümde.

- Yıllık planda aylık sıfırlama yok: şemada tek `allowance` alanı var,
  "15 değerleme/ay" uygulanamaz. 4. maddeye (fiyat kararı) bağlı.
- `test_tema.py` sabit renk taraması dar: yeni CSS dosyalarında ~60 hex
  değer var. 
- 3 Aralık denetiminden kalan içerik sadeleştirme ve haritada mobil
  Yardım menüsü.
- [x] `sss.html` iddiaları **9 Aralık'ta karşılaştırıldı, sorun yok**:
  "hiçbir ilan sitesinden veri kopyalanmaz" cümlesi sayfada artık yok;
  74. satır sahibinden ilanlarının kalibrasyonda kullanıldığını açıkça
  söylüyor, 95. satır %70 kapsamayı "keşif ölçümü" diye niteleyip
  bağımsız satış doğrulamasının gerektiğini yazıyor. Madde bayatmış.
- [x] CI'da JS testleri **artık tek tek sayılmıyor** (9 Aralık):
  `tests/js/*.test.js` taranıyor ve hiç test bulunmazsa iş
  başarısız oluyor; yeni test yazıldığı an koşuyor.
- Şema testleri yerelde atlanıyor: `DEGERIX_TEST_PG_DSN` tanımsız, 6 test
  yalnız CI'da koşuyor.
