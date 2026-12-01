"use strict";

(() => {
  // Arama ve paylaşım bağlantılarının doğrudan hedeflerine ulaşmasını koru.
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (location.hash || location.search || motion.matches) return;
  try {
    if (sessionStorage.getItem("degerix.acilis")) return;
    sessionStorage.setItem("degerix.acilis", "1");
  } catch {
    return;
  }
  const root = document.documentElement;
  root.dataset.siteOpening = "loading";
  const limit = setTimeout(closeOpening, 1500);

  function closeOpening() {
    if (root.dataset.siteOpening !== "loading") return;
    clearTimeout(limit);
    window.removeEventListener("pointerdown", closeOpening, true);
    window.removeEventListener("keydown", closeOpening, true);
    root.dataset.siteOpening = "closing";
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
    Promise.resolve(assetReady).then(closeOpening);
  }, { once: true });
})();
