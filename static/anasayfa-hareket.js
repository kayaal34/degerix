"use strict";

(() => {
  const rapor = document.querySelector(".report-sample");
  function paylasilanRaporuAc() {
    const hedef = document.getElementById(location.hash.slice(1));
    if (!rapor || !hedef || !(hedef.id === "ornek" || rapor.contains(hedef))) return;
    rapor.open = true;
    if (hedef.id !== "ornek") requestAnimationFrame(() => hedef.scrollIntoView());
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

      for (const [sira, oge] of [...target.children].entries()) {
        oge.style.setProperty("--belirme-sirasi", Math.min(sira, 3));
        oge.classList.add("home-belirme");
        const bitir = () => oge.classList.remove("home-belirme");
        oge.addEventListener("animationend", bitir, { once: true });
        setTimeout(bitir, 900);
      }
    }
  }, { rootMargin: "0px 0px -6%", threshold: 0 });

  document.querySelectorAll("[data-beliren], .home-example").forEach((oge) => gozlemci.observe(oge));
})();
