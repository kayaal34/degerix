/* Üyelik: kayıt, giriş, kalan sorgu hakkı ve ödeme duvarı.
 *
 * Supabase'in JS kütüphanesi bilerek kullanılmıyor. İhtiyacımız olan üç uç var
 * (kod gönder, kodu doğrula, jetonu tazele) ve üçü de düz fetch. Böylece ne CDN
 * bağımlılığı ne de sürüm riski giriyor; projenin derlemesiz yapısı bozulmuyor.
 *
 * Üyelik sunucuda tanımlı değilse bu dosya hiçbir şey çizmez: uygulama bugünkü
 * gibi üyeliksiz çalışır.
 */

const OTURUM_ANAHTARI = "degerix.oturum";
const GECERLI_KOD = /^[0-9]{6,8}$/;

const durum = {
  acik: false,        // üyelik sunucuda tanımlı mı
  url: "",
  anonKey: "",
  oturum: null,       // { access_token, refresh_token, expires_at, user_id }
  hak: null,          // /api/account yanıtı
};
let tazeleme = null;
let hakIstekSirasi = 0;

const $ = (seçici) => document.querySelector(seçici);

/* ---------- oturumun saklanması ---------- */

function oturumuOku() {
  try {
    const kayıt = JSON.parse(localStorage.getItem(OTURUM_ANAHTARI));
    return kayıt?.access_token ? kayıt : null;
  } catch {
    return null;
  }
}

function oturumuYaz(oturum) {
  durum.oturum = oturum;
  try {
    if (oturum) localStorage.setItem(OTURUM_ANAHTARI, JSON.stringify(oturum));
    else localStorage.removeItem(OTURUM_ANAHTARI);
  } catch {
    /* gizli sekmede yazılamaz; oturum yalnızca bu sayfada yaşar */
  }
}

/* ---------- Supabase auth uçları ---------- */

async function auth(yol, gövde, sorgu = "") {
  const yanıt = await fetch(`${durum.url}/auth/v1/${yol}${sorgu}`, {
    method: "POST",
    headers: { apikey: durum.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify(gövde),
  });
  const veri = await yanıt.json().catch(() => null);
  if (!yanıt.ok) {
    const hata = new Error(veri?.msg || veri?.error_description || veri?.message
      || "İşlem tamamlanamadı, birazdan tekrar deneyin.");
    hata.status = yanıt.status;
    throw hata;
  }
  return veri;
}

function oturumaCevir(veri) {
  return {
    access_token: veri.access_token,
    refresh_token: veri.refresh_token,
    expires_at: veri.expires_at ?? Math.floor(Date.now() / 1000) + (veri.expires_in ?? 3600),
    user_id: veri.user?.id ?? null,
  };
}

async function oturumuTazele(oturum) {
  try {
    const veri = await auth("token", { refresh_token: oturum.refresh_token },
      "?grant_type=refresh_token");
    if (durum.oturum !== oturum) return null;
    oturumuYaz(oturumaCevir(veri));
    return durum.oturum;
  } catch (hata) {
    if (durum.oturum !== oturum) return null;
    if ([400, 401, 403].includes(hata.status)) {
      oturumuYaz(null);
      return null;
    }
    // Geçici kesinti, bir sonraki çağrının tekrar tazelemesine engel olmaz.
    return oturum.expires_at > Math.floor(Date.now() / 1000) ? oturum : null;
  }
}

function tazele(oturum) {
  if (!oturum.refresh_token) return null;
  if (tazeleme?.oturum === oturum) return tazeleme.istek;

  const istek = oturumuTazele(oturum).finally(() => {
    if (tazeleme?.istek === istek) tazeleme = null;
  });
  tazeleme = { oturum, istek };
  return istek;
}

/** Geçerli erişim jetonu; süresi dolmak üzereyse tazeler. */
export async function jeton() {
  const oturum = durum.oturum;
  if (!oturum) return null;
  const kalan = (oturum.expires_at ?? 0) - Math.floor(Date.now() / 1000);
  if (kalan >= 60) return oturum.access_token;

  const guncel = await tazele(oturum);
  return guncel && durum.oturum === guncel ? guncel.access_token : null;
}

/* ---------- kayıt ve giriş ---------- */

export async function kodGonder({ eposta, kayit = false }) {
  await auth("otp", { email: eposta, create_user: kayit });
}

export async function kodDogrula({ eposta, kod }) {
  const veri = await auth("verify", { email: eposta, token: kod, type: "email" });
  oturumuYaz(oturumaCevir(veri));
  await hakYenile();
  return durum.oturum;
}

function oturumArayuzunuTemizle() {
  hakIstekSirasi++;
  durum.oturum = null;
  durum.hak = null;
  ciz();
}

export function cikis() {
  oturumuYaz(null);
  oturumArayuzunuTemizle();
}

window.addEventListener("storage", (olay) => {
  if (olay.storageArea !== localStorage || olay.newValue !== null) return;
  if ((olay.key === OTURUM_ANAHTARI || olay.key === null) && !oturumuOku()) {
    oturumArayuzunuTemizle();
    document.dispatchEvent(new Event("degerix-oturum-kapandi"));
  }
});

/* ---------- hak durumu ---------- */

export async function hakYenile() {
  if (!durum.acik) return null;
  const sira = ++hakIstekSirasi;
  const jetonDegeri = await jeton();
  const oturum = durum.oturum;
  if (sira !== hakIstekSirasi || (jetonDegeri && oturum?.access_token !== jetonDegeri)) return null;
  const yanıt = await fetch("/api/account", {
    headers: jetonDegeri ? { Authorization: `Bearer ${jetonDegeri}` } : {},
  }).catch(() => null);
  const hakDurumu = yanıt && yanıt.ok ? await yanıt.json().catch(() => null) : null;
  if (sira !== hakIstekSirasi || durum.oturum !== oturum) return null;
  durum.hak = hakDurumu;
  ciz();
  return durum.hak;
}

export function hak() {
  return durum.hak;
}

/* ---------- arayüz ---------- */

const planAdlari = new Map([["aylik", "Aylık plan"], ["yillik", "Yıllık plan"], ["paket", "Sorgu paketi"]]);

export function planAdi(plan) {
  return planAdlari.get(plan) ?? "Abonelik";
}

function kalanMetni() {
  const h = durum.hak;
  if (!h?.oturum) return null;
  if (h.abonelik) {
    return h.abonelik.kalan == null
      ? `${planAdi(h.abonelik.plan)} · sınırsız`
      : `${planAdi(h.abonelik.plan)} · ${h.abonelik.kalan} sorgu`;
  }
  const kalan = h.ucretsiz_kalan ?? 0;
  return kalan > 0 ? `${kalan} ücretsiz sorgu` : "Ücretsiz hak doldu";
}

function ciz() {
  const kutu = $("#hesapBar");
  if (!kutu) return;
  kutu.hidden = !durum.acik;
  if (!durum.acik) return;

  const girisli = Boolean(durum.hak?.oturum);
  $("#hesapKalan").textContent = kalanMetni() ?? "";
  $("#hesapKalan").hidden = !girisli;
  $("#hesapKimlik").textContent = durum.hak?.eposta ?? durum.hak?.telefon ?? "";
  $("#hesapKimlik").hidden = !girisli;
  $("#btnGiris").hidden = girisli;
  $("#btnCikis").hidden = !girisli;
  const hesabım = $("#btnHesabim");
  if (hesabım) hesabım.hidden = !girisli;
}

/* ---------- pencereler ---------- */
/* Bunlar aria-modal="true" diyor ama modal gibi davranmıyordu: açılınca odak
 * içeri girmiyor, Tab arkadaki sayfada geziniyor, Escape kapatmıyor ve
 * kapanınca odak hiçbir yere dönmüyordu. Ödeme duvarı klavyeyle kullanılamaz
 * hâldeydi — paranın istendiği ekran. Dördünü de burada kapatıyoruz. */

const ODAKLANABILIR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let acikPencere = null;
let odakDonusu = null;   // pencere açılmadan önce odakta olan öğe

function odaklar(kutu) {
  return Array.from(kutu.querySelectorAll(ODAKLANABILIR))
    .filter((e) => e.offsetParent !== null || e === document.activeElement);
}

function pencere(ad, acik) {
  const kutu = $(ad);
  if (!kutu) return;
  const degisiyor = kutu.hidden === acik;
  kutu.hidden = !acik;
  if (!degisiyor) return;

  if (acik) {
    // Bir pencereden diğerine geçerken ilk dönüş hedefini koru
    if (!acikPencere) odakDonusu = document.activeElement;
    acikPencere = kutu;
  } else if (acikPencere === kutu) {
    acikPencere = null;
    const hedef = odakDonusu;
    odakDonusu = null;
    // Odak hiçbir yere düşmesin: açan düğme hâlâ sayfadaysa oraya dönsün
    if (hedef && document.contains(hedef) && hedef.offsetParent !== null) hedef.focus();
  }
}

function pencereyeOdaklan(kutu, ilk) {
  const hedef = (ilk && ilk.offsetParent !== null) ? ilk : odaklar(kutu)[0];
  hedef?.focus();
}

document.addEventListener("keydown", (olay) => {
  if (!acikPencere) return;

  if (olay.key === "Escape") {
    olay.preventDefault();
    pencere(`#${acikPencere.id}`, false);
    return;
  }

  if (olay.key !== "Tab") return;
  // Odak tuzağı: Tab pencerenin içinde dönsün, arkadaki sayfaya geçmesin
  const liste = odaklar(acikPencere);
  if (liste.length === 0) return;
  const ilk = liste[0];
  const son = liste[liste.length - 1];
  const simdiki = document.activeElement;
  if (olay.shiftKey && (simdiki === ilk || !acikPencere.contains(simdiki))) {
    olay.preventDefault();
    son.focus();
  } else if (!olay.shiftKey && (simdiki === son || !acikPencere.contains(simdiki))) {
    olay.preventDefault();
    ilk.focus();
  }
});

export function girisAc() {
  pencere("#odemePenceresi", false);
  pencere("#girisPenceresi", true);
  $("#girisHata").hidden = true;
  const adim = $("#girisAdim2");
  pencereyeOdaklan($("#girisPenceresi"), adim?.hidden ? $("#girisEposta") : $("#girisKod"));
}

export function odemeDuvari() {
  pencere("#girisPenceresi", false);
  pencere("#odemePenceresi", true);
  pencereyeOdaklan($("#odemePenceresi"));
}

/* ---------- kurulum ---------- */

function baglantilariKur() {
  $("#btnGiris")?.addEventListener("click", girisAc);
  $("#btnCikis")?.addEventListener("click", cikis);
  document.querySelectorAll("[data-kapat]").forEach((düğme) =>
    düğme.addEventListener("click", () => pencere(`#${düğme.dataset.kapat}`, false)));

  const hata = (mesaj) => {
    const kutu = $("#girisHata");
    kutu.textContent = mesaj;
    kutu.hidden = false;
  };

  const doğrulamaAdımı = (doğrula) => {
    $("#girisBaslik").textContent = doğrula ? "E-postanızı doğrulayın" : "Hesabınıza giriş yapın";
    $("#formKod").hidden = doğrula;
    $("#formDogrula").hidden = !doğrula;
    $("#girisAdim2").hidden = !doğrula;
    $("#girisHata").hidden = true;
    $("#girisKod").value = "";
  };

  $("#girisEpostaDegistir")?.addEventListener("click", () => {
    doğrulamaAdımı(false);
    $("#girisEposta").focus();
  });

  $("#formKod")?.addEventListener("submit", async (olay) => {
    olay.preventDefault();
    const eposta = $("#girisEposta").value.trim();
    if (!eposta.includes("@")) return hata("Kodun gönderileceği e-postayı girin.");
    $("#girisHata").hidden = true;
    $("#btnKodGonder").disabled = true;
    try {
      await kodGonder({ eposta, kayit: false });
      doğrulamaAdımı(true);
      $("#girisKodBilgi").textContent = `${eposta} adresine doğrulama kodu gönderildi.`;
      $("#girisKod").focus();
    } catch (sorun) {
      hata(sorun.message);
    } finally {
      $("#btnKodGonder").disabled = false;
    }
  });

  $("#formDogrula")?.addEventListener("submit", async (olay) => {
    olay.preventDefault();
    const kod = $("#girisKod").value.trim();
    if (!GECERLI_KOD.test(kod)) return hata("E-postadaki rakamların tamamını girin.");
    $("#girisHata").hidden = true;
    $("#btnDogrula").disabled = true;
    try {
      await kodDogrula({
        eposta: $("#girisEposta").value.trim(),
        kod,
      });
      pencere("#girisPenceresi", false);
      doğrulamaAdımı(false);
    } catch (sorun) {
      hata(sorun.message);
    } finally {
      $("#btnDogrula").disabled = false;
    }
  });
}

export async function kur(veri) {
  if (veri === undefined) {
    const yanıt = await fetch("/api/account").catch(() => null);
    veri = yanıt && yanıt.ok ? await yanıt.json().catch(() => null) : null;
  }
  if (!veri?.uyelik) {
    ciz();                       // üyelik kapalı: çubuk gizli kalır
    return false;
  }
  durum.acik = true;
  durum.url = (veri.supabase_url || "").replace(/\/$/, "");
  durum.anonKey = veri.supabase_anon_key || "";
  durum.oturum = oturumuOku();
  durum.hak = veri;
  baglantilariKur();
  ciz();
  if (durum.oturum) await hakYenile();
  return true;
}
