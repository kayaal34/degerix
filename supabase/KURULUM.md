# Supabase kurulumu

Değerix için ayrı bir Supabase projesi kullanın. Uygulama, üyelik
değişkenleri tanımlanana kadar misafir modunda çalışır.

## 1. Proje ve şema

1. Supabase üzerinde Değerix için ayrı bir proje açın.
2. Türkiye'ye hizmet veren bu kurulum için Frankfurt bölgesini seçin.
3. Data API açık, yeni tablolara otomatik API erişimi kapalı ve yeni
   tablolarda otomatik satır güvenliği açık olsun.
4. Boş projeye `supabase/migrations/` altındaki dört SQL dosyasını sıra
   ile uygulayın. SQL Editor kullanıyorsanız dosyaları **tek bir işlem**
   olarak çalıştırın. Bunun için dosyalardaki iç `begin;` ve `commit;`
   satırlarını kaldırıp birleştirilmiş sorguyu bir `begin;` ve `commit;`
   çiftiyle sarın. Hazır bir şemada uygulanmış dosyaları tekrar çalıştırmayın.

2 Aralık 2026 tarihinde Değerix projesinde
(`pdupwhyffwflrxoabwpu`) bu şemanın son hâli SQL Editor üzerinden kuruldu.
Supabase CLI migration geçmişi ayrı yönetilir. Bu projede doğrudan
`db push` yapmadan önce elle kurulmuş geçişleri CLI geçmişiyle eşleştirin.

## 2. E-posta doğrulaması

**Authentication → Sign In / Providers → Email** altında e-posta doğrulaması
ve e-posta OTP açık. Değerix projesi sekiz haneli kod ve 600 saniye
geçerlilik kullanır. Telefon sağlayıcısı kapalıdır.

**Authentication → Emails → SMTP Settings** altında doğrulanmış
göndericiye sahip bir SMTP hesabı gerekir. SMTP bağlandıktan sonra **Confirm
sign up** ve **Magic link or OTP** şablonlarında `{{ .ConfirmationURL }}`
yerine `{{ .Token }}` kullanın. Örnek:

```html
<h2>Değerix doğrulama kodunuz</h2>
<p><strong>{{ .Token }}</strong></p>
<p>Kod 10 dakika geçerlidir. Bu isteği siz yapmadıysanız e-postayı yok sayabilirsiniz.</p>
```

[Supabase e-posta doğrulaması](https://supabase.com/docs/guides/auth/auth-email-passwordless)
ve [SMTP ayarları](https://supabase.com/docs/guides/auth/auth-smtp).

## 3. Uygulama bağlantısı

`degerix_quota` rolü başlangıçta `NOLOGIN` olarak kurulur ve yalnızca üç
kota fonksiyonunu çağırabilir. Test ortamı için bu role benzersiz bir parola
verilerek `LOGIN` açılır. Bağlantıyı yalnız sunucunun gizli değişkenlerine ekleyin.
Gösterge panelindeki **Connect** bağlantısından proje hostunu doğrulayın.
Paylaşımlı Transaction Pooler kullanırsanız kullanıcı adı
`degerix_quota.<project-ref>` biçimindedir. Parola URL içinde kullanılacaksa
özel karakterlerini yüzde kodlamayla yazın.

```dotenv
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_QUOTA_DSN=postgresql://degerix_quota.<project-ref>:<parola>@<pooler-host>:6543/postgres
```

FastAPI, PostgreSQL sertifikasını ve sunucu adını doğrular. Açık anahtar
ve adres giriş ekranına gider. PostgreSQL parolası sunucuda kalır.
[Supabase bağlantı rehberi](https://supabase.com/docs/guides/database/connecting-to-postgres).

## 4. Test

- Kendi test adresinize e-posta kodu isteyin. İlk kayıt ve tekrar girişte
  kodun geldiğini ve hesabın açıldığını doğrulayın.
- Hesabım ekranında e-postayı ve üç ücretsiz hakkı kontrol edin. İsteğe
  bağlı ad soyadı kaydedin ve sayfayı yenileyin.
- Üç değerleme tamamlayın. Dördüncü sorguda `402` beklenir. Geçmişi
  temizlemek kullanılmış hakları geri vermez.
- Geçici hesabınızdan kendi verinizi indirin ve hesabı silin.
