"use strict";

const TEMA_ANAHTARI = "degerix.tema";

function oturumKoyuMu() {
  try {
    return sessionStorage.getItem(TEMA_ANAHTARI) === "dark";
  } catch {
    return false;
  }
}

// İlk boyamadan önce uygula. Yeni sekmeler açık temayla başlar.
document.documentElement.dataset.theme = oturumKoyuMu() ? "dark" : "light";

function uygula(koyu) {
  document.documentElement.dataset.theme = koyu ? "dark" : "light";
  ciz(koyu);
  // Tarayıcı arayüzü (adres çubuğu) de temayla uyumlu olsun
  const meta = document.querySelector('meta[name="theme-color"]');
  const renk = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (meta && renk) meta.content = renk;
  // Haritanın karo katmanı temadan haberdar olsun
  document.dispatchEvent(new CustomEvent("tema-degisti", { detail: { koyu } }));
}

const GUNES = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg>';
const AY = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.4 8.4 0 1 0 20 14.2Z"/></svg>';

let dugme = null;

function ciz(koyu) {
  if (!dugme) return;
  dugme.innerHTML = koyu ? GUNES : AY;
  // Düğme ne YAPACAĞINI söyler, ne olduğunu değil: ekranda koyu tema
  // varken "koyu tema" yazan bir düğme, basınca ne olacağını saklıyor.
  const etiket = koyu ? "Açık temaya geç" : "Koyu temaya geç";
  dugme.setAttribute("aria-label", etiket);
  dugme.title = etiket;
}

function kur() {
  dugme = document.getElementById("temaDugmesi");
  if (!dugme) return;
  uygula(document.documentElement.dataset.theme === "dark");

  dugme.addEventListener("click", () => {
    const koyu = document.documentElement.dataset.theme !== "dark";
    try {
      if (window.Cerez?.izinli("islevsel")) {
        if (koyu) sessionStorage.setItem(TEMA_ANAHTARI, "dark");
        else sessionStorage.removeItem(TEMA_ANAHTARI);
      }
    } catch {
      // Depolama kapalıyken tema yine bu sayfada değişir.
    }
    uygula(koyu);
  });

  addEventListener("pageshow", (olay) => {
    if (olay.persisted) uygula(oturumKoyuMu());
  });
}

document.addEventListener("DOMContentLoaded", kur, { once: true });
