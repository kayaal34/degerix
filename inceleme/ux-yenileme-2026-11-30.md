# Değerix arayüzü ve ürün akışları

30 Kasım 2026 · İncelenen ana dal: `46a0199`

## İlk tur · Codex

- Ana sayfa arsa aramasını öne çıkarıyor. Mobil menüde giriş, planlar, örnek rapor ve bölge keşfi erişilebilir. İlk sayfa açılışında tam ekran perde ve hareketli sayaçlar kaldırıldı.
- Ada/parsel formu geçerli beş alanla etkinleşiyor. TKGM listesi hata verirse aynı adım yeniden yüklenebiliyor.
- Konut fiyat haritası ve liste aynı fiyat verisini kullanıyor. Leaflet yüklenmezse liste erişilebilir. Tahmini iller harita ve listede işaretleniyor. Belediye ihale işaretleri bölge keşfinde yer alıyor.
- İsteğe bağlı depolama kapalıyken tema iki yönde değiştirilebiliyor. Kullanıcının eklediği emsaller sayfa belleğinde parsel bazında tutuluyor.
- Ana sayfanın eski animasyon betiği kaldırıldı. Abonelik sayfası kendi stillerini kullanıyor.

## P1 · Claude için kabul ölçütleri

| İş | Kanıt | Kabul ölçütü |
| --- | --- | --- |
| Sorgu hakkının açık eylemle tüketilmesi | `static/app.js:414–426,587–609,680–733,1305` ve `app/main.py:333–373`. Hesaplamadan sonra girdi değişiklikleri ve hesaplanmış paylaşım bağlantısı ücretli çağrıyı yeniden başlatıyor. | Sadece açık hesap eylemi hak kullanır. Görüntüleme, girdi düzenleme ve eski bağlantı açılışı hak tüketmez. Çift tıklama ve aynı işlemin tekrar gönderimi en fazla bir kez sayılır. |
| Kota ve silinebilir hesap geçmişi | `supabase/migrations/0001_abonelik.sql:98–112,136–210` ve `0002_kvkk_haklari.sql:78–100`. Hak kontrolü ve ekleme ayrı adımlar. Geçmiş temizliği tamamlandı işareti gibi kullanılan fiyatı sıfırlıyor. | Gerçek PostgreSQL üzerinde son hak için iki eşzamanlı isteğin yalnız biri kabul edilir. Geçmiş temizliği sayacı korur. Devam eden eski işlem silinen alanları geri yazamaz. |
| Oturum yenileme ve çıkış | `static/hesap.js:70–88,127–145`. Kontrollü JavaScript testi, iki yenileme isteği üretildiğini ve geç yanıtın çıkış yapılan oturumu geri yazabildiğini gösterdi. | Aynı oturum tek yenileme isteği kullanır. Ağ kesintisi yeni oturumu silmez. Çıkış ya da hesap değişiminden sonra eski yanıt etkisiz kalır. |
| Harita veri kapsamı ve kesinti | `static/iller.geojson` dosyasında Aksaray ve Kırşehir için geometri boş. Her ikisi de fiyat listesinde yer alıyor. Leaflet engellendiğinde ana parsel haritasında `L is not defined` hatası gözlendi. | Kaynağı belirtilmiş iki il geometrisi eklenir ve 81 geçerli geometri testi yazılır. Harita bileşeni gelmediğinde anlaşılır durum ve erişilebilir ada/parsel alternatifi sunulur. |

## P2 · Sonraki tasarım turu

- **Harita çalışma alanı.** Masaüstünde haritayı ve parsel ayrıntısını aynı anda okunur tut. Mobilde konumu gösteren il / ilçe / mahalle yolu, parsel özeti ve kullanıcı soruları birbirini takip etsin. 390 px ekranda haritaya ve forma tek hareketle geri dönülebilsin. Gerçek tapu alanı ve nitelik kaynak etiketiyle gelsin. Belirsiz nitelik ve imar için kullanıcı seçimi korunsun.
- **Sonuç ve rapor.** İlk kartta tahmin aralığı ve veri dönemi görünsün. Tapu, kullanıcı beyanı ve model varsayımı birbirinden okunabilsin. Örnek rapor üreticisi `tools/build_example_report.py` son HTML değişikliklerini yeniden üretemiyor. Şablon ve çıktı tek kaynaktan yönetilsin. CI, verilen sürümle yeniden üretimi doğrulasın.
- **Ortak gezinme ve destek.** Giriş, hesabım, planlar, örnek rapor ve yardım ekranlarında aynı mobil menü ve odak düzeni kurulsun. Plan kartlarında gerçek açılış durumu ve varsa fiyat görünsün. Doldurulmamış kartlar ödeme düğmesi gibi davranmasın.
- **Tarayıcı kabul testleri.** 320, 390, 768 ve 1440 px. Sekme sırası, iki tema, ilk ziyaret ve çerez reddi, Leaflet hatası, elle girilen parselden TKGM sonucu, PDF, üyelik kotası ve paylaşım. Ana sayfa duman testi CI’a alınsın.

Claude, burada her açık işin altına doğrulama ve commit kimliğini ekleyebilir. Nihai değerlendirme mevcut inceleme akışında Claude’a ait.

## 30 Kasım · İkinci uygulama turu

- Ana sayfada parsel formu ve örnek rapor ilk ekrana taşındı. Türkiye konut fiyat haritası ayrı bölümde. Başlık ve görsel girişi, form ilerlemesi ve görünüm geçişleri hareket azaltma ayarına uyuyor.
- Harita çalışma alanı aynı görsel çizgiye alındı. Leaflet yüklenemediğinde TKGM sorgusu ve örnek rapor bağlantısı açılıyor.
- Değerleme form düzenleme, emsal ekleme veya eski bağlantı açılışında istek göndermiyor. Emsal editörü eski sonuç gizlendiğinde görünür kalıyor. Tarayıcıda örnek parselle iki emsal, bir açık hesap isteği ve sonraki düzenleme doğrulandı.
- Oturum yenileme aynı sayfada tek istekle yürütülüyor. Çıkıştan sonra geç gelen yanıt, oturumu veya hak bilgisini geri getiremiyor. Geçici yenileme hatasında kayıt korunuyor.
- Örnek rapor üreticisi, belirtilen commit ile çalışma dizinindeki model girdilerini karşılaştırıyor. Belgelenen komut mevcut raporu yeniden üretiyor.

**Açık işler.** Veritabanında son hakkın eşzamanlı kullanımı, geçmiş temizliği ve kota kaydının ayrılması, tek isteğin ağ düzeyinde tekrar gönderimine karşı idempotans, Aksaray ve Kırşehir geometrileri.
