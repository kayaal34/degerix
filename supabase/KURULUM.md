# Supabase kurulumu

Üyelik ve sorgu hakları Supabase üzerinde çalışır. Önce Değerix'e ayrılmış
bir test projesinde e-posta girişini ve sorgu haklarını doğrulayın.

Kurulum yapılana kadar uygulama **üyeliksiz** çalışır: değerleme sınırsızdır,
giriş ekranı "üyelik bu kurulumda kapalı" der. Yani yarım bırakılmış bir
kurulum siteyi bozmaz.

## 0. Önce bilinmesi gerekenler

- **Ayrı e-posta hesabı açmanıza gerek yok.** Supabase GitHub ile giriş kabul
  ediyor; mevcut GitHub hesabınız yeterli.
- Projeyi diğer uygulamaların veritabanından ayrı tutun.
- Tarayıcı e-posta doğrulaması için açık anahtarı kullanır. Kota yazma
  işlevlerini FastAPI gizli sunucu anahtarıyla çağırır. Gizli anahtarı
  yalnızca yerel `.env` ve Render ortam değişkenlerinde saklayın.

## 1. Hesap ve proje

1. <https://supabase.com> → **Start your project** → **Continue with GitHub**.
2. **New project**:
   - **Name:** `degerix`
   - **Database password:** güçlü bir parola üretin ve **saklayın**
     (bu parolayı uygulama kullanmıyor ama veritabanına doğrudan bağlanmak
     gerekirse tek yol odur, kaybolursa sıfırlamak gerekir)
   - **Region:** `Central EU (Frankfurt)` — kullanıcılar Türkiye'de, en yakın
     bölge bu. KVKK metni de yurt dışı aktarımın AB'ye olduğunu yazıyor;
     başka bölge seçerseniz o metni de güncelleyin.
3. Proje kurulana kadar bir iki dakika bekleyin.

## 2. Tabloları ve işlevleri kur

**SQL Editor** → **New query**. Şu dosyaların içeriğini **sırayla** yapıştırıp
çalıştırın:

1. `supabase/migrations/0001_abonelik.sql` — profiller, abonelikler, sorgu
   kayıtları, sorgu hakkı işlevleri, satır güvenliği kuralları.
2. `supabase/migrations/0002_kvkk_haklari.sql` — veri indirme, geçmiş
   temizleme, hesap silme işlevleri.
3. `supabase/migrations/0003_sorgu_hakki.sql` — kota rezervasyonu, eşzamanlı
   kullanım, geçmiş temizleme ve sunucu izinleri.

Uygulanmış geçişleri yeniden çalıştırmayın. Render'a anahtarları eklemeden
önce üç geçişin de başarıyla tamamlandığını kontrol edin.

## 3. Doğrulama kodu e-postayla gelsin

**Bu adım atlanırsa giriş ekranı çalışmaz.** Supabase varsayılan olarak
e-postaya *bağlantı* gönderir; uygulama ise altı haneli *kod* istiyor.

**Authentication → Emails → Magic Link** şablonunda `{{ .ConfirmationURL }}`
yerine `{{ .Token }}` kullanın. Örnek:

```html
<h2>Değerix giriş kodunuz</h2>
<p>Kod: <b>{{ .Token }}</b></p>
<p>Kodu istemediyseniz bu e-postayı yok sayın.</p>
```

**Authentication → Providers → Email** açık olmalı.

Varsayılan e-posta gönderimi proje ekibinde yetkili adreslerle sınırlıdır.
Ekip dışından kayıtları açmadan önce **Authentication → Emails → SMTP Settings**
altından SMTP sağlayıcınızı ve doğrulanmış gönderici adresini bağlayın.
[Supabase SMTP rehberi](https://supabase.com/docs/guides/auth/auth-smtp)

## 4. Anahtarları al

**Project Settings → API Keys**:

- **Project URL** → `SUPABASE_URL`
- **Publishable key** → `SUPABASE_ANON_KEY`
- **Secret key** (`sb_secret_…`) → `SUPABASE_SECRET_KEY`

## 5. Uygulamaya ver

Yerelde, depo kökündeki `.env` dosyasına:

```
SUPABASE_URL=https://xxxxxxxx.supabase.co
SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
```

Render'da: **Dashboard → degerix → Environment** → aynı üç değişken →
**Save**, servis yeniden başlar.

## 6. Çalıştığını doğrula

1. `/api/account` → `{"uyelik": true, ...}` dönmeli. `false` dönüyorsa
   değişkenler okunmuyor demektir.
2. `/giris.html` → form görünmeli ("üyelik bu kurulumda kapalı" yazmamalı).
3. Test projesinde yetkili bir e-posta ile kod isteyin, gelen kodla girin.
4. `/hesabim.html` → plan, kalan hak ve boş sorgu geçmişi görünmeli.
5. Bir değerleme yapın, `/hesabim.html`'e dönün: sorgu geçmişte görünmeli ve
   kalan hak bir azalmalı.
6. **Hesabım → Verilerimi indir** ve **Hesabı sil** düğmelerini kendi test
   hesabınızda bir kez deneyin. KVKK metninde bu haklar vaat ediliyor;
   çalıştığını görmeden yayına almayın.
7. Özel SMTP bağlandıktan sonra ekip dışı bir test e-postasıyla tekrar edin.

## Sorun giderme

| Belirti | Sebebi |
|---|---|
| Giriş ekranı "üyelik kapalı" diyor | Üç ortam değişkeninden biri eksik veya anahtar türü hatalı |
| E-postada kod yok, bağlantı var | 3. adım yapılmamış (`{{ .Token }}`) |
| Kod geliyor ama "doğrulanamadı" | Kodun süresi dolmuş (varsayılan 1 saat) ya da yanlış e-posta |
| Değerleme 401 veriyor | Oturum açılmamış; normal davranış |
| Değerleme 402 veriyor | Ücretsiz üç hak bitmiş; normal davranış |
| Sorgu geçmişi boş kalıyor | `0001_abonelik.sql` çalıştırılmamış |
