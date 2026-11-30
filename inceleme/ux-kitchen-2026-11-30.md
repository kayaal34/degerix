# Değerix tasarım ve kullanım incelemesi

30 Kasım 2026 · İncelenen başlangıç sürümü `cfd337e`

## Tasarım kararı

Ana sayfanın araması ve harita çalışma alanı ürünü anlaşılır kılıyor. İlk sürümde menü, giriş, rapor ve abonelik ekranları ortak bir görsel dile kavuşmuştu. Girişteki fotoğrafın kullanıcıya faydası yoktu. Ekranı iki sütuna ayırıyor ve formu ikincil hale getiriyordu. Giriş artık ortalanmış tek bir form. Hesap bilgileri ve doğrulama kodu adımları görünür. Ana sayfa, harita ve örnek rapor ziyaretçilere açık.

[The Kitchen / Lab](https://www.dqnamo.com/lab) içindeki [Logo Trace Loader](https://www.dqnamo.com/lab/logo-trace-loader), [Dynamic Button](https://www.dqnamo.com/lab/dynamic-button) ve [Animated Sparkline](https://www.dqnamo.com/lab/animated-sparkline) incelendi. Değerix’in marka çizgisi gerçek oturum kontrolü sırasında hareket ediyor. Kod düğmesi ağ isteği sürerken metnini ve durumunu gösteriyor. Konut endeksi çizgisi kısa bir animasyonla beliriyor. Uygulama mevcut HTML, CSS ve JavaScript ile çalışıyor. Hareket azaltma tercihi dikkate alınıyor.

## Bağımsız bulgular

Ajanlar 14 sayfanın yapısını ve mevcut ekran görüntülerini inceledi. Görsel değerlendirmenin genel puanı **7,5/10**. Puan masaüstü ve mobil örneklemlerin tasarım değerlendirmesidir. Kullanıcı anketi ya da erişilebilirlik sertifikası değildir. Statik kontrolde sayfaların ana başlıkları, form etiketleri ve bağlantıları incelendi. Erişilebilirlik bulgularında [WCAG 2.2](https://www.w3.org/TR/WCAG22/) ölçütleri kullanıldı.

| Öncelik | Bulgu | Durum |
| --- | --- | --- |
| Yüksek | İl seçicisi seçim değiştiği anda gezinme başlatıyordu. Klavyeyle illeri taramaya engel oluyordu. | İl seçildikten sonra “İli aç” düğmesi kullanılıyor. |
| Yüksek | Haritada oturum açıkken hesap bağlantısı görünmüyordu. Yerel jeton, sunucu oturumu doğrulamasa da giriş ekranını açık gösterebiliyordu. | Haritaya “Hesabım” eklendi. Giriş durumu sunucu cevabıyla doğrulanıyor. |
| Yüksek | Örnek raporda tek tutar tahmin aralığından daha baskındı. Yeni sorgudaki fiyat farkı yalnızca veri dönemiyle açıklanıyordu. | Aralık ve örnek hesap tarihi ilk kartta. Fiyat kaynağı, beyan ve çevre verisi farkları açıklanıyor. |
| Orta | Form alanı çizgileri kart zemini üzerinde zayıf görünüyordu. İlk çerez bildirimi kendiliğinden klavye odağını alıyordu. | Form çizgisi güçlendirildi. Çerez bildirimi sayfa açılırken odak almıyor. |
| Orta | Ücretsiz hak bitince satın alınabilir plan varmış gibi yönlendiriliyordu. | Hesap akışında planların durumuna yönlendiren metin kullanılıyor. |
| Açık | Mobilde yapışkan harita, parsel sorularına ve klavyeye ayrılan alanı daraltıyor. | Küçük ekran ve ekran klavyesiyle ayrı doğrulama gerekiyor. |
| Açık | Bazı yasal tablolarda klavyeyle yatay kaydırma ve sayfa konumu göstergesi eksik. | Adlandırılmış kaydırma bölgeleri ve geçerli sayfa işaretleri gerekir. |
| Açık | SSS ve sonuç açıklamaları farklı sürümlerin ilan karşılaştırma rakamlarını taşıyor. %70 kapsama ölçümü keşif amaçlı. | Tek tarihli yöntem notu ve model sürümüyle hizalanmalı. |
| Yayın öncesi | Hukuki metinlerde veri sorumlusu ve iletişim bilgileri taslak. Zorunlu telefonun kullanım amacı belgelerde tutarlı olmalı. | İşletme bilgileri ve metin onayı gerekli. |

## Sonraki görsel ölçüt

Gerçek parseli seçip ilk değere ulaşma süresi ve hatadan geri dönüş, görsel puandan daha önemli. Mobil testte il / ilçe / mahalle seçimi, katsayı alanına odak, kod yapıştırma, ücretsiz hak durumu ve rapor yazdırma ayrı ayrı denenmeli. Kullanıcıya gösterilen fiyat aralığı, kaynak tarihi ve hesap adımları her ekran boyutunda okunabilmeli.

## Uygulanan takip düzeltmeleri

- Mobilde harita kaydırmayı takip etmiyor. Ada/parsel sekmesinde ve parsel seçilince form için yer açılıyor. Harita aynı sayfadan tekrar gösterilebiliyor.
- Harita aramasında metin değişince eski sonuç gizleniyor. Enter, yalnızca mevcut sorguyu çalıştırıyor veya ona ait sonucu seçiyor. Escape bekleyen aramayı iptal ediyor.
- Hukuk tablolarının kaydırma alanı klavyeyle odaklanabiliyor. Geçerli belgeye yönlenen bağlantılar işaretlendi. Belge metnindeki imar kaynağı ve zorunlu telefon açıklamaları mevcut ürün davranışıyla hizalandı.
- SSS ve sonuç ekranı aynı keşif ölçümünü anlatıyor. Emsallerin aralığı daraltabileceği veya genişletebileceği açıklanıyor.
- Veri sorumlusu ve gerçek iletişim bilgilerinin eklenmesi, kalıcı yayın öncesinde işletme onayı gerektiriyor.
