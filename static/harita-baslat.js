"use strict";

(() => {
  function unavailable() {
    document.querySelector("#mapUnavailable").hidden = false;
    for (const selector of [".tabs", "#tab-map", "#tab-number", "#tab-explore", "#emptyState", ".map-wrap", ".mobile-map-toolbar"]) {
      document.querySelector(selector).hidden = true;
    }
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
      return;
    }
    await Promise.all(["app.js", "explore.js", "listings.js"].map(load));
  }

  start().catch(unavailable);
})();
