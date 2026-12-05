/* Ayrı giriş ekranı.
 *
 * Haritadaki pencereyle aynı akışı kullanır ama kendi sayfasında: paylaşılan
 * bir bağlantı doğrudan buraya düşebilsin ve kullanıcı e-posta koduyla
 * doğrulama adımlarını tek ekranda tamamlayabilsin.
 *
 * hesap.js'in dışa açtığı işlevleri çağırır, kendi ağ kodunu yazmaz:
 * doğrulama akışı tek yerde kalsın, iki kopya birbirinden ayrı düşmesin.
 */

import * as Hesap from "./hesap.js?v=4";

const $ = (seçici) => document.querySelector(seçici);
$("#girisYedek").hidden = true;
$("#gBekleniyor").hidden = false;
const bağlantı = new URLSearchParams(location.search);
const kayıt = bağlantı.get("mod") === "kayit";

const kutular = {
  kapali: $("#uyelikKapali"),
  baglanti: $("#gBaglantiHatasi"),
  giris: $("#gIcerik"),
  girisli: $("#girisliyiz"),
};

const başlıklar = {
  kapali: kayıt ? "Hesap açma" : "Misafir olarak devam edin",
  baglanti: "Giriş şu anda kullanılamıyor",
  giris: kayıt ? "Değerix hesabı açın" : "Değerix’e giriş",
  girisli: "Oturumunuz açık",
};
const yenidenİste = $("#btnYeniKod");
let yenidenİstemeZamanı = 0;
let geriSayım;

$("#girisKosullar").hidden = !kayıt;
$("#gUstNot").textContent = kayıt
  ? "E-posta adresinizi doğrulayarak hesabınızı oluşturun."
  : "E-postanıza tek kullanımlık giriş kodu gönderelim.";
if (kayıt) $("#girisKapaliNot").textContent = "Yeni hesaplar şu anda açılmıyor. Parsel arama ve değerlemeyi misafir olarak kullanabilirsiniz.";
for (const [seçici, mod] of [["#girisModGiris", false], ["#girisModKayit", true]]) {
  const link = $(seçici);
  const parametreler = new URLSearchParams();
  if (mod) parametreler.set("mod", "kayit");
  if (bağlantı.has("devam")) parametreler.set("devam", bağlantı.get("devam"));
  link.href = parametreler.size ? `giris.html?${parametreler}` : "giris.html";
  if (mod === kayıt) link.setAttribute("aria-current", "page");
}

function göster(hangi) {
  $("#gBekleniyor").hidden = true;
  $("#girisBaslikSayfa").textContent = başlıklar[hangi];
  $("#gMisafir").hidden = hangi !== "giris" && hangi !== "baglanti";
  for (const [ad, kutu] of Object.entries(kutular)) {
    if (kutu) kutu.hidden = ad !== hangi;
  }
}

function hata(mesaj) {
  const kutu = $("#gHata");
  kutu.textContent = mesaj;
  kutu.hidden = !mesaj;
}

function meşgul(düğme, çalışıyor, etiket) {
  const etiketAlanı = düğme.querySelector(".giris-button-label");
  if (!etiketAlanı.dataset.label) etiketAlanı.dataset.label = etiketAlanı.textContent;
  düğme.disabled = çalışıyor;
  düğme.dataset.loading = String(çalışıyor);
  etiketAlanı.textContent = çalışıyor ? etiket : etiketAlanı.dataset.label;
}

function doğrulamaAdımı(doğrulama) {
  $("#gFormKod").hidden = doğrulama;
  $("#gFormDogrula").hidden = !doğrulama;
  $("#adim2").hidden = !doğrulama;
  $("#gUstNot").hidden = doğrulama;
  $("#girisBaslikSayfa").textContent = doğrulama ? "E-postanızı doğrulayın" : başlıklar.giris;
  const aktif = doğrulama ? "#gAdimKod" : "#gAdimBilgi";
  const pasif = doğrulama ? "#gAdimBilgi" : "#gAdimKod";
  $(aktif).setAttribute("aria-current", "step");
  $(pasif).removeAttribute("aria-current");
}

function yenidenİstemeDurumu() {
  clearTimeout(geriSayım);
  const kalan = Math.max(0, Math.ceil((yenidenİstemeZamanı - Date.now()) / 1000));
  yenidenİste.disabled = kalan > 0;
  yenidenİste.textContent = kalan ? `Yeni kod (${kalan} sn)` : "Yeni kod iste";
  if (kalan && !$("#gFormDogrula").hidden) geriSayım = setTimeout(yenidenİstemeDurumu, 1000);
}

async function kodİste(eposta) {
  await Hesap.kodGonder({ eposta, kayit: kayıt });
  $("#kodBilgi").textContent = `${eposta} adresine gönderilen sekiz haneli kodu girin. Gelmediyse istenmeyen posta klasörüne bakın.`;
  yenidenİstemeZamanı = Date.now() + 60_000;
  doğrulamaAdımı(true);
  yenidenİstemeDurumu();
  $("#gKod").focus();
}

/* Giriş sonrası nereye? Sayfaya ?devam=... ile gelinmişse oraya, yoksa
   haritaya. Açık yönlendirme açığı olmasın diye yalnızca kendi sayfalarımız
   kabul ediliyor: dışarıdan gelen bir adres buraya yazılıp kullanıcı başka
   bir siteye atılamasın. */
const İZİNLİ_DEVAM = new Set([
  "harita.html", "hesabim.html", "abonelik.html", "index.html", "./", "",
]);

function devamAdresi() {
  const istenen = bağlantı.get("devam") || "";
  const temiz = istenen.replace(/^\/+/, "");
  return İZİNLİ_DEVAM.has(temiz) ? (temiz || "harita.html") : "harita.html";
}

function girişliÇiz() {
  const hak = Hesap.hak();
  const kimlik = hak?.kimlik || hak?.eposta || "";
  $("#kimlikSatiri").textContent = kimlik
    ? `${kimlik} olarak giriş yaptınız.`
    : "Bu tarayıcıda açık bir oturumunuz var.";
  göster("girisli");
}

async function kur() {
  const yanıt = await fetch("/api/account");
  const ayar = yanıt.ok ? await yanıt.json() : null;
  if (ayar?.uyelik === false) {
    göster("kapali");
    return;
  }
  if (ayar?.uyelik !== true) {
    göster("baglanti");
    return;
  }
  await Hesap.kur(ayar);
  if (!Hesap.hak()) {
    göster("baglanti");
    return;
  }
  if (Hesap.hak()?.oturum && await Hesap.jeton()) {
    girişliÇiz();
    return;
  }
  göster("giris");
}

$("#gFormKod").addEventListener("submit", async (olay) => {
  olay.preventDefault();
  hata("");
  const eposta = $("#gEposta").value.trim();
  if (!eposta) {
    hata("E-posta adresinizi girin.");
    return;
  }
  const düğme = $("#btnKodGonder");
  meşgul(düğme, true, "Kod gönderiliyor…");
  try {
    await kodİste(eposta);
  } catch (sorun) {
    hata(sorun?.message || "Kod gönderilemedi. Birazdan tekrar deneyin.");
  } finally {
    meşgul(düğme, false);
  }
});

$("#gFormDogrula").addEventListener("submit", async (olay) => {
  olay.preventDefault();
  hata("");
  const kod = $("#gKod").value.trim();
  if (!kod) {
    hata("Kodu girin.");
    return;
  }
  const düğme = $("#btnDogrula");
  meşgul(düğme, true, "Kod doğrulanıyor…");
  try {
    await Hesap.kodDogrula({
      eposta: $("#gEposta").value.trim(),
      kod,
    });
    window.location.href = devamAdresi();
  } catch (sorun) {
    hata(sorun?.message || "Kod doğrulanamadı. Kodu kontrol edip tekrar deneyin.");
    meşgul(düğme, false);
  }
});

$("#btnGeri").addEventListener("click", () => {
  hata("");
  $("#gKod").value = "";
  doğrulamaAdımı(false);
  clearTimeout(geriSayım);
  $("#gEposta").focus();
});

yenidenİste.addEventListener("click", async () => {
  const geri = $("#btnGeri");
  yenidenİste.disabled = true;
  geri.disabled = true;
  hata("");
  try {
    await kodİste($("#gEposta").value.trim());
    $("#gKod").value = "";
  } catch (sorun) {
    hata(sorun?.message || "Yeni kod gönderilemedi.");
    yenidenİstemeDurumu();
  } finally {
    geri.disabled = false;
  }
});

$("#btnCikisYap").addEventListener("click", () => {
  Hesap.cikis();
  göster("giris");
  $("#gEposta").focus();
});

document.addEventListener("degerix-oturum-kapandi", () => {
  if (!kutular.girisli.hidden) göster("giris");
});

kur().catch(() => göster("baglanti"));
