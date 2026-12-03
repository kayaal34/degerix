"use strict";

(() => {
  function unavailable() {
    document.querySelector("#mapUnavailable").hidden = false;
    for (const selector of [".tabs", "#tab-map", "#tab-explore", ".map-wrap", ".mobile-map-toolbar", "#btnBackToMap"]) {
      document.querySelector(selector).hidden = true;
    }
    document.documentElement.classList.add("map-unavailable");
  }

  function load(source) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = source;
      // Klasik betikler aynı kapsamı kullanır. İndirmeler paralel, yürütme sırayla.
      script.async = false;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }

  async function start() {
    if (!window.L) {
      unavailable();
      await load("app.js?v=2");
      await load("listings.js");
      return;
    }
    await Promise.all(["app.js?v=2", "explore.js", "listings.js"].map(load));
  }

  start().catch(() => {
    unavailable();
    document.querySelector("#mapUnavailableMessage").textContent =
      "Çalışma alanı yüklenemedi. Sayfayı yenileyin veya TKGM’nin parsel sorgusunu açın.";
  });
})();
