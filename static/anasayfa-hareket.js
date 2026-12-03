"use strict";

(() => {
  const rapor = document.querySelector(".report-sample");
  function paylasilanRaporuAc() {
    const hedef = document.getElementById(location.hash.slice(1));
    if (!rapor || !hedef || !(hedef.id === "ornek" || rapor.contains(hedef))) return;
    rapor.open = true;
    if (hedef.id !== "ornek") {
      requestAnimationFrame(() => {
        hedef.tabIndex = -1;
        hedef.focus({ preventScroll: true });
        hedef.scrollIntoView();
      });
    }
  }
  paylasilanRaporuAc();
  window.addEventListener("hashchange", paylasilanRaporuAc);

  const tercih = matchMedia("(prefers-reduced-motion: reduce)");
  if (tercih.matches || !("IntersectionObserver" in window)) return;

  // İçerik baştan görünür. Gözlemci çalışmazsa yalnızca animasyon atlanır.
  const gozlemci = new IntersectionObserver((kayitlar) => {
    for (const { target, isIntersecting } of kayitlar) {
      if (!isIntersecting) continue;
      gozlemci.unobserve(target);
      if (tercih.matches || target.contains(document.activeElement)) continue;

      for (const [sira, oge] of Array.from(target.children).entries()) {
        oge.style.setProperty("--belirme-sirasi", Math.min(sira, 3));
        oge.classList.add("home-belirme");
        setTimeout(() => {
          oge.classList.remove("home-belirme");
          oge.style.removeProperty("--belirme-sirasi");
        }, 900);
      }
    }
  }, { rootMargin: "0px 0px -6%", threshold: 0 });

  document.querySelectorAll("[data-beliren], .home-example").forEach((oge) => gozlemci.observe(oge));
})();
