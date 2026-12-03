"use strict";

(() => {
  // Arama ve paylaşım bağlantılarının doğrudan hedeflerine ulaşmasını koru.
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (location.hash || new URLSearchParams(location.search).has("lat") || motion.matches) return;
  try {
    const navigation = performance.getEntriesByType("navigation")[0];
    if (navigation?.type === "back_forward" || (navigation?.type !== "reload" && sessionStorage.getItem("degerix.acilis"))) return;
    sessionStorage.setItem("degerix.acilis", "1");
  } catch {
    // Depolama kapalı olsa da açılış animasyonu çalışır.
  }
  const root = document.documentElement;
  const listeners = new AbortController();
  const { signal } = listeners;
  root.dataset.siteOpening = "loading";
  const started = performance.now();
  const limit = setTimeout(closeOpening, 1500);
  let readyTimer;
  let exitTimer;

  function closeOpening(immediate = false) {
    if (immediate || motion.matches) {
      finishOpening();
      return;
    }
    if (root.dataset.siteOpening !== "loading") return;
    clearTimeout(limit);
    clearTimeout(readyTimer);
    root.dataset.siteOpening = "closing";
    exitTimer = setTimeout(finishOpening, 180);
  }

  function finishOpening() {
    clearTimeout(limit);
    clearTimeout(readyTimer);
    clearTimeout(exitTimer);
    listeners.abort();
    delete root.dataset.siteOpening;
  }

  function dismissOpening() {
    closeOpening(true);
  }

  for (const event of ["pointerdown", "keydown", "focusin"]) {
    window.addEventListener(event, dismissOpening, { capture: true, signal });
  }
  window.addEventListener("pageshow", event => {
    if (event.persisted) dismissOpening();
  }, { signal });
  motion.addEventListener("change", event => {
    if (event.matches) dismissOpening();
  }, { signal });

  document.addEventListener("DOMContentLoaded", () => {
    const heroImage = document.querySelector(".home-visual-image");
    const assetReady = heroImage?.decode?.().catch(() => {});
    Promise.resolve(assetReady).then(() => {
      if (!signal.aborted && root.dataset.siteOpening === "loading") {
        readyTimer = setTimeout(closeOpening, Math.max(0, 620 - (performance.now() - started)));
      }
    });
  }, { once: true, signal });
})();
