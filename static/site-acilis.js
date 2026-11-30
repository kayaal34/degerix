"use strict";

(() => {
  // Arama ve paylaşım bağlantılarının doğrudan hedeflerine ulaşmasını koru.
  if (location.hash || location.search) return;
  const root = document.documentElement;
  root.dataset.siteOpening = "loading";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const limit = setTimeout(closeOpening, 1500);

  function closeOpening() {
    if (root.dataset.siteOpening !== "loading") return;
    clearTimeout(limit);
    window.removeEventListener("pointerdown", closeOpening, true);
    window.removeEventListener("keydown", closeOpening, true);
    root.dataset.siteOpening = "closing";
    document.dispatchEvent(new Event("degerix:opening-ready"));
    setTimeout(() => { delete root.dataset.siteOpening; }, motion.matches ? 0 : 180);
  }

  window.addEventListener("pointerdown", closeOpening, { capture: true, once: true });
  window.addEventListener("keydown", closeOpening, { capture: true, once: true });
  window.addEventListener("pageshow", event => {
    if (event.persisted) closeOpening();
  });

  document.addEventListener("DOMContentLoaded", () => {
    const heroImage = document.querySelector(".home-visual-image");
    const assetReady = heroImage?.decode?.().catch(() => {});
    const firstPaint = new Promise(resolve => requestAnimationFrame(() => {
      if (motion.matches) resolve();
      else setTimeout(resolve, 360);
    }));
    Promise.all([assetReady, firstPaint]).then(closeOpening);
  }, { once: true });
})();
