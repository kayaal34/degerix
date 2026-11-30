/* Hukuki ve içerik sayfaları: kaydırınca beliren bölümler ve içindekilerde
   okunan bölümün vurgusu. Ana sayfanın landing.js'inden bağımsızdır. */
(function () {
  "use strict";
  if (!("IntersectionObserver" in window)) return;
  var azalt = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!azalt) document.documentElement.classList.add("sy-js");

  function basla() {
    var bolumler = Array.prototype.slice.call(document.querySelectorAll(".sayfa .kutu[id]"));

    if (!azalt) {
      var gozlem = new IntersectionObserver(function (kayitlar) {
        kayitlar.forEach(function (k) {
          if (k.isIntersecting) { k.target.classList.add("sy-goster"); gozlem.unobserve(k.target); }
        });
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
      bolumler.forEach(function (b) { b.setAttribute("data-sy", ""); gozlem.observe(b); });
      /* Güvenlik: gözlemci bir nedenle çalışmazsa içerik gizli kalmasın. */
      setTimeout(function () {
        bolumler.forEach(function (b) { b.classList.add("sy-goster"); });
      }, 2500);
    }

    var linkler = {};
    document.querySelectorAll(".icindekiler a[href^='#']").forEach(function (a) {
      linkler[a.getAttribute("href").slice(1)] = a;
    });
    function isaretle(id) {
      Object.keys(linkler).forEach(function (k) {
        if (k === id) linkler[k].setAttribute("aria-current", "true");
        else linkler[k].removeAttribute("aria-current");
      });
    }
    if (!bolumler.length || !Object.keys(linkler).length) return;
    var gorunen = {};
    var okuma = new IntersectionObserver(function (kayitlar) {
      kayitlar.forEach(function (k) { gorunen[k.target.id] = k.isIntersecting; });
      for (var i = 0; i < bolumler.length; i++) {
        if (gorunen[bolumler[i].id]) { isaretle(bolumler[i].id); return; }
      }
    }, { rootMargin: "-15% 0px -55% 0px" });
    bolumler.forEach(function (b) { okuma.observe(b); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", basla);
  else basla();
})();
