# Son adımlar — elle yapılması gerekenler

Üyeliği açmak için kalan her şey burada. Panel ayarları ve sırlar dışında
depoda yapılabilecek hazırlık bitti; aşağıdaki beş adım parola ve hesap
açma gerektirdiği için sende kalıyor. Arka plan ve gerekçeler
[`KURULUM.md`](KURULUM.md) içinde.

Üretim projesi: **degerix-eu** · ref `aajtahccfkvtjnyisrcb` · Central EU
(Frankfurt). Panelde doğrulanan durum: üç tablo ve `degerix_quota` rolü
kurulu, e-posta sağlayıcısı açık, telefon kapalı, Site URL
`https://degerix.onrender.com`, **Email OTP length 8**, **expiration 600 sn**.

---

## 1. Kota rolüne parola ver ve girişi aç

Oturum havuzu üzerinden yönetici olarak bağlan:

```
psql "postgresql://postgres.aajtahccfkvtjnyisrcb@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"
```

Parola istendiğinde **veritabanı parolanı** gir (panelde *Connect → Reset
database password* ile yenileyebilirsin). Sonra iki komut:

```
\password degerix_quota
ALTER ROLE degerix_quota LOGIN;
```

`\password` yeni parolayı gizli istemde sorar, ekrana yazmaz ve komut
geçmişine düşmez. Bu parola 3. adımdaki DSN'e girecek — bir parola
yöneticisine kaydet, buraya ya da başka bir dosyaya yazma.

Doğrulama: `\du degerix_quota` çıktısında artık "Cannot login" yazmamalı.

## 2. SMTP hesabı aç ve Supabase'e bağla

Varsayılan Supabase e-posta servisi şablon değiştirmeye izin vermiyor;
bağlantı yolluyor, kod yollamıyor. Giriş formu kod beklediği için kendi
SMTP'n şart.

**Brevo** (ücretsiz katman günde 300 e-posta):

1. brevo.com üzerinde hesap aç, e-postanı doğrula.
2. *Senders, Domains & Dedicated IPs* altında bir gönderici adresi ekle ve
   gelen doğrulama bağlantısına bas.
3. *SMTP & API → SMTP* sekmesinden SMTP anahtarını oluştur. Giriş adresin
   ve bu anahtar 3. adımda gerekecek.

Supabase panelinde **Authentication → Emails → SMTP Settings**, *Enable
custom SMTP* açık:

| Alan | Değer |
| --- | --- |
| Sender email | Brevo'da doğruladığın adres |
| Sender name | `Değerix` |
| Host | `smtp-relay.brevo.com` |
| Port | `587` |
| Username | Brevo SMTP giriş adresi |
| Password | Brevo SMTP anahtarı |

Kaydettikten sonra *Minimum interval between emails* alanını olduğu gibi
bırak; dakikada bir istek sınırı kötüye kullanımı zorlaştırıyor.

> Alternatif: Resend'in Supabase ile hazır bütünleşmesi var ve SMTP
> alanlarını kendisi dolduruyor (ücretsiz katman ayda 3.000 e-posta). Aynı
> sonucu veriyor, daha az tıklama; ama alan adı doğrulaması istiyor.

## 3. Şablonları ayarla

SMTP bağlanınca **Authentication → Emails → Templates** kilidi açılır.
**Confirm sign up** ve **Magic Link** şablonlarının ikisinde de:

- Konu: `Değerix doğrulama kodunuz`
- Gövde: [`templates/otp.html`](templates/otp.html) dosyasının tamamı

Şablon kodu `{{ .Token }}` ile basıyor. Bağlantı (`{{ .ConfirmationURL }}`)
bırakma: sekiz haneli kod akışı bağlantıyla çakışır.

## 4. Render'a üç değişkeni gir

`render.yaml` artık üç yuvayı tanımlıyor, değerleri panelde girilir:
Render → degerix → *Environment*.

```dotenv
SUPABASE_URL=https://aajtahccfkvtjnyisrcb.supabase.co
SUPABASE_ANON_KEY=<panelde Project Settings → API Keys → publishable>
SUPABASE_QUOTA_DSN=postgresql://degerix_quota.aajtahccfkvtjnyisrcb:<1.ADIMDAKİ PAROLA>@aws-0-eu-central-1.pooler.supabase.com:6543/postgres
```

Parolada `@ : / ? # [ ] %` gibi karakter varsa yüzde kodlamayla yaz
(`@` → `%40`). Üçü birlikte tanımlı olmazsa site sessizce misafir modunda
kalır — hata vermez, sadece üyelik görünmez.

## 5. Kapıyı sor, sonra gerçek akışı dene

Önce sunucuya bağlantıların kurulup kurulmadığını sor:

```
curl -s -o NUL -w "%{http_code}
" https://degerix.onrender.com/api/health/uyelik
curl -s https://degerix.onrender.com/api/health/uyelik
```

`200` gelirse kimlik ve kota bacakları hazır. `503` gelirse gövde hangi
bacağın niye hazır olmadığını Türkçe söylüyor; `giris_reddedildi` 1. adımın,
`tanimsiz` 4. adımın yapılmadığı anlamına gelir. Posta bacağı her zaman
`dogrulanamaz` döner: SMTP sunucudan sınanamıyor, onu aşağıdaki gerçek kayıt
kanıtlıyor.

Sonra sırayla ve gerçek bir e-posta adresiyle:

1. Yeni kayıt → sekiz haneli kod gelsin.
2. Çıkış, tekrar giriş → aynı adrese yeni kod.
3. Üç değerleme yap.
4. Dördüncüde `402 hak_bitti` gelsin.
5. Hesabım → veri indirme ve hesap silme çalışsın.

Dördüncü sorgu engellenmiyorsa kota bağlantısı kurulmamış demektir: 1. ve
4. adımı kontrol et. Kod gelmiyorsa Supabase panelinde **Authentication →
Logs** ve Brevo'nun gönderim kaydına bak.
