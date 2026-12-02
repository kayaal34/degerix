# Değerix ürün ve teknik incelemesi

30 Kasım 2026 · İncelenen yayın: `ab8a89c`. Bu turdaki üyelik değişiklikleri ayrıca doğrulandı.

## İlk düzeltme turu

- Giriş sayfası ve haritadaki giriş penceresi e-posta ve tek kullanımlık kodla çalışacak şekilde sadeleştirildi. Yeni kayıtta telefon alanı kaldırıldı. Eski kimlik alanlarının veritabanındaki kayıtları korunuyor.
- Kalan sorgu hakkı ve rezervasyon aynı kullanıcı için tek işlem sırasına alındı. Sonucu kaydetme ve iade arka uç yetkisine bağlandı. Beklemede kalan rezervasyon 15 dakika sonra kullanılabilir hakkı engellemiyor.
- Geçmiş temizlendiğinde gecikmiş değerleme sonucu parsel ayrıntılarını veya tutarları geri getirmiyor. Kota takibi için zaman ve hak türü saklanıyor.
- Yerel PostgreSQL 18 üzerinde rol ve satır ayrımı, son hak yarışı, süresi dolan rezervasyon, geçmiş temizleme, veri indirme, hesap silme, eski verilerden yükseltme ve abonelik başlangıç sırası sınandı. GitHub CI bu testleri ayrı bir PostgreSQL servisinde çalıştıracak.
- Supabase Auth kod isteği ve kod doğrulaması taklit servisle sınandı. Sağlayıcının e-posta teslimi ve canlı veri API geçişi için Değerix'e özel Supabase projesi gerekiyor. Kurulum sırası [Supabase kurulum dosyasında](../supabase/KURULUM.md) yer alır.

## Arayüz ve tema

| Öncelik | Bulgu | Öneri ve kabul ölçütü |
| --- | --- | --- |
| P1 | Leaflet yüklenemezse harita başlangıcı, Ada / parsel sekmesini de saklıyor. Kullanıcı parsel numarasını bilse bile akış kesiliyor. [Harita başlangıcı](../static/harita-baslat.js#L4) | Ada / parsel formunu harita kütüphanesinden bağımsız başlat. CDN engellendiğinde form, tapu bilgileri ve mümkün olan değerleme adımları kullanılabilsin. |
| P1 | Hakkımızda sayfasında işletmeci ve destek iletişimi yok. Ticari ve hukuki sayfalarda şirket bilgileri ve fiyatlar taslak. [Hakkımızda](../static/hakkimizda.html) · [Planlar](../static/abonelik.html#L51) · [Aydınlatma metni](../static/kvkk.html#L55) | Onaylı işletmeci ve destek bilgisi, plan koşulları ve kurulmuş ödeme akışıyla ticari lansmanı doğrula. Önizleme modunda kullanıcının hangi özellikleri kullanabileceği açıkça görülsün. |
| P2 | Açılış katmanı her doğrudan ana sayfa ziyaretinde tekrar çalışabiliyor ve form hazırken odağı örtebiliyor. [Açılış betiği](../static/site-acilis.js#L5) | İlk ziyaretle sınırla ve ana içerik hazır olur olmaz kaldır. Hareketi azaltan kullanıcılarda katman hiç gösterilmesin. |
| P2 | Haritanın mobil başlığında Hakkımızda ve Yardım bağlantıları gizleniyor. Diğer sayfalarda iki satırlı menü var. [Mobil harita başlığı](../static/harita-calisma.css#L203) | Haritada kompakt bir Yardım menüsü ekle. Ana sayfa, harita, hesap ve planlarda vurgu rengi, odak ve ikon ölçeğini ortak değişkenlere bağla. Açık ve koyu temada 320, 390, 768 ve 1440 pikselde kontrol et. |
| P3 | Eski örnek rapor bağlantısı ana sayfadaki kapalı rapor bölümüne düşüyor. [Eski rapor adresi](../static/ornek-rapor.html#L7) · [Ana sayfa raporu](../static/index.html#L129) | `#ornek` ile açıldığında rapor ayrıntısı da açılsın. Ana menüyü sade tut. |

Arayüz ajanı 18 HTML sayfasında yerel bağlantı ve varlık hedeflerini taradı. Eksik hedef veya tekrarlanan kimlik bulmadı. Ajanın Chromium çalıştırması sonuç vermedi. Yukarıdaki yeni arayüz bulgularının dayanağı kaynak kodu. Önceki yayın turunda 320, 390 ve 1440 piksel tarayıcı testleri geçmişti.

## Harita, veri ve rapor

| Öncelik | Bulgu | Öneri ve kabul ölçütü |
| --- | --- | --- |
| P1 | Yer adı araması yazarken genel Nominatim'e istek gönderiyor. Genel hizmetin kullanım politikası otomatik tamamlamaya izin vermiyor. [Ana sayfa araması](../static/anasayfa-arama.js#L71) · [Harita araması](../static/app.js#L1460) · [Servis politikası](https://operations.osmfoundation.org/policies/nominatim/) | Dış isteği Ara veya Enter ile başlat. Otomatik öneri istenirse yerel idari veri veya bu kullanımı destekleyen sağlayıcı kullan. |
| P1 | TKGM'den gelen bozuk geometri bazı durumlarda parsel akışını kesiyor. Tapu servisi kesintisiyle gerçek kayıt yokluğu arayüzde ayrı anlatılmıyor. [Parsel API](../app/main.py#L251) · [Harita mesajı](../static/harita.html#L168) | Boş ve bozuk geometrileri kontrollü hata olarak işle. Tapu kaydı, yaklaşık adres ve geçici servis hatası ayrı işaretlensin. |
| P2 | Rezervasyonlar süresi dolunca hakkı bırakıyor, ancak belirsiz ağ yanıtından sonra yeniden gönderilen aynı değerleme yeni bir rezervasyon açabilir. Sonuç yazımı iki denemeden sonra tamamlanamazsa geçmişe düşmeyebilir. [Hesap sunucusu](../app/accounts.py) | Değerleme isteğine sabit işlem kimliği ekle ve sonuç kaydı için dayanıklı yeniden deneme uygula. Kullanıcı aynı işlemi yeniden gönderdiğinde hak iki kez düşmesin. |
| P2 | İlan akışı ve canlı fiyat trendi yayın yapılandırmasına bağlı. Render'da bu turnun kontrolü sırasında bu sağlayıcılar etkin değildi. | Bölge ekranında veri dönemi ve kaynak durumu gösterilsin. Gerçek sağlayıcı ve veri sözleşmesi doğrulandıktan sonra canlı ilan ve trend etiketleri açılsın. |

## Yapım sırası

1. Üyelik test projesini bağla, e-posta teslimini gerçek adresle doğrula, dış kullanıcılar için SMTP göndericisini yapılandır.
2. Haritadan bağımsız parsel formu, yer adı arama politikası ve TKGM hata durumları üzerinde çalış.
3. Tasarımda ana sayfa, harita ve hesap için ortak odak, yüzey ve gezinme kararları uygula. Açılış hareketi ve örnek rapor bağlantısını düzelt.
4. Sorgu isteği kimliği, değerleme kaydının dayanıklılığı ve ödeme koşulları doğrulandıktan sonra ticari akışı aç.
