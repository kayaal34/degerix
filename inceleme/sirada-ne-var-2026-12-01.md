# Sırada ne var — 1 Aralık 2026

Codex'in 25 commit'i (`662c40b` → `ab8a89c`, 52 dosya, +3117 / −3279) incelendi.
252 pytest + 4 JS testi geçiyor. 17 sayfanın hiçbirinde JS hatası, kırık bağlantı
veya eksik varlık yok. Aşağıdakiler ölçülerek bulundu; her maddenin kanıtı yanında.

---

## 1. Satış açılmadan önce kapatılması şart (para ve hukuk)

### 1.1 Fiyatlar üç sayfada birbirini tutmuyor
- `static/abonelik.html:77,87,97` → ₺199/ay, ₺1.790/yıl, ₺349 tek ödeme
- `static/sss.html:145` → "Fiyatlar henüz açıklanmadı"
- `static/iptal-iade.html:76` → "Fiyatlar henüz belirlenmemiştir"
- `static/mesafeli-satis.html:97,128` → `[[PLAN FİYATI]]` yer tutucusu

Rakamların repoda kaynağı yok; `b591c49` commit'inde `null` iken düz metin olarak
girilmiş. Ya rakamlar geri alınır ya da diğer üç yerdeki "açıklanmadı" cümleleri
kaldırılır. İkisi aynı anda duramaz.

### 1.2 "15 değerleme / ay" yıllık planda uygulanamıyor
`supabase/migrations/0001_abonelik.sql:28` tek bir `allowance integer` tutuyor.
Aylık sıfırlama yok (`date_trunc`, `interval` geçmiyor). Yıllık planı alan
`abonelik.html:90`'daki söze göre 180 hak bekler, şemaya göre 15 alır.
Ya şemaya dönem sıfırlaması eklenir ya da metin "plan süresince 15" olur.

### 1.3 İptal yolu yok ama var deniyor
`static/iptal-iade.html:81` "Hesabım sayfasından aboneliğinizi görüntüleyin ve
yenileme ayarını kapatın" diyor. `static/hesabim.html` ve `hesabim.js`'te yenileme
veya iptal kontrolü yok; tek abonelik öğesi "Planları incele" bağlantısı.

### 1.4 Olmayan lisans dosyasına atıf
`static/kosullar.html:142` "Kaynak kodun lisansı depodaki lisans dosyasında
belirtilir" diyor. Depoda LICENSE yok (`git ls-files | grep -i licen` boş).

### 1.5 Mesafeli satış onay kutusu
Ödeme akışında ayrı onay kutusu hâlâ yok (önceki incelemeden açık kalan madde).

---

## 2. Dürüstlük — ölçülenle yazılan arasındaki fark

### 2.1 "Hiçbir ilan sitesinden veri kopyalanmaz" (`sss.html:76`)
Değerleme girdisi için doğru. Ama kalibrasyon ve ölçüm kümesi sahibinden'den elle
toplanmış ilanlardan oluşuyor (README ölçüm günlüğü, `data/private/sahibinden_2026_11*.csv`)
ve `harita.html:158-179` Tapusor üzerinden ilan listeliyor. "Veriler nereden
geliyor?" başlığı altında genel bir olumsuzlama gibi duruyor. Tek cümlelik ek yeter:
hesaba girmiyor, doğruluk ölçümünde kullanıldı.

### 2.2 "Çevre ölçümleri ... eklenir" (`sss.html:70`)
Kıyı, ana yol, hizmet ve eğim katsayıları ölçülüp **kaldırıldı**
(README ve `app/surroundings.py:7`). Geriye yalnız bina sayısından gelen yerleşim
kenarı primi kaldı. Cümle fiyata etki ediyormuş gibi okunuyor.

### 2.3 "Ölçülen sapması yayımlanır" (`kosullar.html:91`)
Örnek raporda ve sonuç ekranında ölçülen sapma yok; yalnız "%70 kapsama" var,
o da sapma değil.

### 2.4 Çerez tablosu kodla uyuşmuyor
`static/cerez.html` tablosunda `degerix.tema` yok, oysa `cerez.js:29` onu işlevsel
kategoride sayıyor. Liste iki yerde; biri güncellenince öteki unutuluyor.

### 2.5 "İlk üç değerleme ücretsiz" kayıt koşulunu söylemiyor
`index.html:239` ve `abonelik.html`. Hak kayıtlı hesaba bağlı (`free_quota default 3`).
Ayrıca bu kurulumda üyelik kapalı: `hesabim.html` "değerleme üyeliksiz ve sınırsız
çalışıyor" diyor. Anasayfa ile gerçek davranış ters.

### 2.6 `README.md:222` — "güven yüksek"
Kaldırılan güven etiketi örnek tabloda duruyor. Kullanıcıya görünmüyor ama
belgeyi yanlış yere çekiyor.

---

## 3. Tasarım — istenen ama şu an olmayan

### 3.1 Anasayfada kaydırma animasyonu KALMADI
`static/landing.js` ve `static/acilis.js` silinmiş (`e609e12`, `db933f8`).
`index.html`'de tek bir `data-beliren` yok, `IntersectionObserver` kullanan tek
dosya `sayfa.js` (yalnız hukuki sayfalar için). `style.css:1849-1852, 1957-1974`
bu kalıbın ölü CSS'i olarak duruyor. İçerik gizli kalmıyor — ama anasayfada
`landing.css:232` içindeki tek `home-enter` açılış animasyonu dışında hareket yok.
Tekrar tekrar istenen şey tam burası.

### 3.2 Yeni CSS dosyaları tasarım sisteminin dışında
| dosya | koyu tema bloğu | sabit hex renk |
|---|---|---|
| `degerix-ui.css` | 0 | 7 |
| `landing.css` | 0 | 20 |
| `arama-temalari.css` | 0 | 25 |
| `harita-calisma.css` | 0 | 2 |
| `site-acilis.css` | 0 | 6 |

Koyu tema gene de çalışıyor (gövde, başlık, alt bilgi `style.css`'ten dönüyor;
ölçtüm: `--bg #0e1512`, header `rgb(20,27,24)`), çünkü bu dosyalar çoğunlukla
zaten koyu yüzeyler boyuyor. Ama bu 60 renk artık tema anahtarına bağlı değil.
`tests/test_tema.py` yalnız `style.css`'i denetliyor, bu dosyalar testin dışında.

### 3.3 `tasarimlar.html` yayında ve karar verilmemiş
Üç anasayfa arama görünümü (Çam Camı / İnci / Gece Atlası) `?tasarim=inci|gece`
ile canlı. Sayfa `noindex` ve hiçbir yerden bağlantısız ama herkese açık erişilebilir;
tema düğmesi ve çerez betiği yok. Biri seçilip sayfa silinmeli.

### 3.4 `basla.html` ölü
13 satırlık `meta refresh` yönlendirmesi, hiçbir yerden bağlantısı yok (`db933f8`).

---

## 4. Ufak

- `/favicon.ico` her sayfada 404. `basla.html`, `ornek-rapor.html`, `tasarimlar.html`'de
  `rel="icon"` hiç yok.
- Koyu temada Leaflet atıf yazısının kontrastı ~1,75 (eşik 2,2) — uydu karosu
  üstünde olduğu için ölçüm kesin değil.
- `?hesapla=1` artık otomatik hesaplamıyor. `2558ab6` ("require explicit estimates")
  bunu bilerek kaldırmış ve repoda bu parametreyle bağlantı veren yer kalmamış.
  Sorun değil, not.

---

## 5. Önceki incelemeden açık kalanlar

- Modelin görmediği, yer ve tarihle ayrılmış dış test kümesi. Üretim doğruluk
  iddiasından önce şart.
- Supabase hesabı → `0001_abonelik.sql` + `0002_kvkk_haklari.sql` + iki ortam değeri.
- LICENSE kararı (sahibinin kararı). Anasayfa şu an "Kaynak kodu herkese açık" diyor.
- Mahalle emsali pilotu (veri sağlayıcı hesabı gerekir).

---

## Önerilen sıra

1. **3.1** animasyonların geri gelmesi — en çok istenen, en görünür eksik
2. **1.1 / 1.2 / 1.3** fiyat–hak–iptal üçlüsü; satışa dokunan tek tutarsızlık kümesi
3. **2.1 / 2.2 / 2.5** üç cümlelik dürüstlük düzeltmesi
4. **3.3 / 3.4** tasarım seçimi ve ölü sayfaların silinmesi
5. **3.2** yeni CSS'leri tokenlara bağlamak + `test_tema.py` kapsamını genişletmek
6. **1.4 / 2.3 / 2.4 / 2.6 / 4** ufaklar
