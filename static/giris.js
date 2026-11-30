/* Ayrı giriş ekranı.
 *
 * Haritadaki pencereyle aynı akışı kullanır ama kendi sayfasında: paylaşılan
 * bir bağlantı doğrudan buraya düşebilsin ve kullanıcı e-posta koduyla
 * doğrulama adımlarını tek ekranda tamamlayabilsin.
 *
 * hesap.js'in dışa açtığı işlevleri çağırır, kendi ağ kodunu yazmaz:
 * doğrulama akışı tek yerde kalsın, iki kopya birbirinden ayrı düşmesin.
 */

import * as Hesap from "./hesap.js";

const $ = (seçici) => document.querySelector(seçici);

const kutular = {
  kapali: $("#uyelikKapali"),
  giris: $("#gIcerik"),
  girisli: $("#girisliyiz"),
};

function göster(hangi) {
  $("#gBekleniyor").hidden = true;
  $("#gMisafir").hidden = hangi !== "giris";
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
  $("#adim1").hidden = doğrulama;
  $("#adim2").hidden = !doğrulama;
  $("#gUstNot").hidden = doğrulama;
  const aktif = doğrulama ? "#gAdimKod" : "#gAdimBilgi";
  const pasif = doğrulama ? "#gAdimBilgi" : "#gAdimKod";
  $(aktif).setAttribute("aria-current", "step");
  $(pasif).removeAttribute("aria-current");
}

/* Giriş sonrası nereye? Sayfaya ?devam=... ile gelinmişse oraya, yoksa
   haritaya. Açık yönlendirme açığı olmasın diye yalnızca kendi sayfalarımız
   kabul ediliyor: dışarıdan gelen bir adres buraya yazılıp kullanıcı başka
   bir siteye atılamasın. */
const İZİNLİ_DEVAM = new Set([
  "harita.html", "hesabim.html", "abonelik.html", "index.html", "./", "",
]);

function devamAdresi() {
  const istenen = new URLSearchParams(location.search).get("devam") || "";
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
  const açık = await Hesap.kur();
  if (!açık) {
    göster("kapali");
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
  const telefon = $("#gTelefon").value.trim();
  const eposta = $("#gEposta").value.trim();
  if (!telefon || !eposta) {
    hata("Telefon ve e-posta gerekli.");
    return;
  }
  const düğme = $("#btnKodGonder");
  meşgul(düğme, true, "Kod gönderiliyor…");
  try {
    await Hesap.kodGonder({ telefon, eposta });
    $("#kodBilgi").textContent = `${eposta} adresine altı haneli bir kod gönderdik. ` +
      "Gelmezse istenmeyen klasörüne bakın.";
    doğrulamaAdımı(true);
    $("#gKod").focus();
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
      telefon: $("#gTelefon").value.trim(),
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
  $("#gEposta").focus();
});

$("#btnCikisYap").addEventListener("click", () => {
  Hesap.cikis();
  göster("giris");
  $("#gEposta").focus();
});

kur().catch((sorun) => {
  göster("giris");
  hata("Hesap servisine ulaşılamadı. Birazdan tekrar deneyin.");
  console.warn("Giriş ekranı:", sorun);
});
