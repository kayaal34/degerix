# Supabase kurulumu

Kalan elle adımların kısa listesi, hazır proje referansı ve bağlantı
dizesiyle: [`SON-ADIMLAR.md`](SON-ADIMLAR.md). Bu dosya arka planı ve
gerekçeleri anlatır.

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

### Panelde doğrulanan durum — 4 Aralık 2026

Proje, ana Supabase hesabından ayrı bir **Değerix** organizasyonunda
(Free plan). Kural tek: **tek veritabanı.**

| Proje | Ref | Bölge | Rolü |
| --- | --- | --- | --- |
| `degerix-eu` | `aajtahccfkvtjnyisrcb` | Central EU (Frankfurt), `eu-central-1` | **tek üretim veritabanı** |

Aynı organizasyonda `degerix` (`pdupwhyffwflrxoabwpu`, Sydney) adında bir
şema denemesi daha duruyordu; **9 Aralık 2026'da silindi** (boş olduğu
önce doğrulandı: kullanıcı yok, üç tablo da boştu). İki proje açık
kaldıkça yanlış DSN'i girmek mümkündü ve bunun hatası sessiz olurdu;
`app/accounts.py` artık
`SUPABASE_URL` ile `SUPABASE_QUOTA_DSN`'in aynı projeyi gösterdiğini
denetliyor, göstermiyorlarsa üyeliği hiç açmıyor.

Üretim projesinde doğrulananlar: bölge Frankfurt, durum Healthy, üç tablo
(`degerix_profiles`, `degerix_queries`, `degerix_subscriptions`) ve
`degerix_quota` rolü kurulu, e-posta sağlayıcısı açık, telefon kapalı,
Site URL `https://degerix.onrender.com`.

Eksik kalan iki adım — ikisi de üyeliği **sessizce** çalışmaz bırakır:

1. `degerix_quota` rolünde `LOGIN` kapalı ve parolası yok. Aşağıdaki
   3. bölümdeki `\password` + `ALTER ROLE ... LOGIN` adımı yapılmamış,
   yani `SUPABASE_QUOTA_DSN` ile bağlanılamaz.
2. **Custom SMTP kapalı.** Panel bu yüzden şablonları kilitliyor
   ("Set up custom SMTP to edit templates"); varsayılan şablon bağlantı
   yollar, kod yollamaz. Giriş formu kod beklediği için SMTP bağlanmadan
   kayıt akışı tamamlanamaz.

SQL Editor'da elle kurulan şemanın geçişlerini, bu projelere `db push`
çalıştırmadan önce CLI geçmişiyle eşleştirin: panelde **LAST MIGRATION:
No migrations** görünüyor, yani CLI geçmişi tablolarla uyumsuz.

## 2. E-posta doğrulaması

**Authentication → Sign In / Providers → Email** altında e-posta doğrulaması
ve e-posta OTP açık. Değerix projesi sekiz haneli kod ve 600 saniye
geçerlilik kullanır. Telefon sağlayıcısı kapalıdır.

**Authentication → Emails → SMTP Settings** altında doğrulanmış
göndericiye sahip bir SMTP hesabı gerekir. Ücretsiz kurulum için Brevo'nun
SMTP sunucusu `smtp-relay.brevo.com`, bağlantı noktası `587`. Gönderici adı
olarak **Değerix**, adres olarak Brevo'da doğrulanmış göndericiyi kullanın.
Kullanıcı adı Brevo SMTP giriş adresidir. SMTP anahtarını Supabase
panelindeki parola alanına girin.

SMTP bağlandıktan sonra **Confirm sign up** ve **Magic link or OTP**
şablonlarının konusunu **Değerix doğrulama kodunuz** yapın ve gövdeye
[`otp.html`](templates/otp.html) dosyasını ekleyin. Şablon kodu
`{{ .Token }}` ile gösterir. **URL Configuration → Site URL** alanı
üretimde `https://degerix.onrender.com` olmalı.

[Supabase e-posta doğrulaması](https://supabase.com/docs/guides/auth/auth-email-passwordless) ·
[Brevo SMTP ayarları](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP)

## 3. Uygulama bağlantısı

`degerix_quota` rolü başlangıçta `NOLOGIN` olarak kurulur ve yalnızca üç
kota fonksiyonunu çağırabilir. Test ortamı için bu role benzersiz bir parola
verilerek `LOGIN` açılır. Bağlantıyı yalnız sunucunun gizli değişkenlerine ekleyin.
Gösterge panelindeki **Connect** bağlantısından proje hostunu doğrulayın.
Yönetici olarak Session Pooler üzerinden `psql` ile bağlanıp
`\password degerix_quota` ile yeni parolayı gizli istemde girin. Ardından
`ALTER ROLE degerix_quota LOGIN;` çalıştırın.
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
