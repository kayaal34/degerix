/* Açılış perdesini kaldırır.
 *
 * Perdeyi KURMAZ: kurma kararı her sayfanın <head>'inde, ilk boyamadan
 * önce veriliyor ve işaret HTML'de hazır duruyor. Buradaki tek iş onu
 * vaktinde kaldırmak ve sabırsız kullanıcıyı beklememek.
 *
 * CSS'te de kendi kendine kaybolan bir animasyon var. İkisi birlikte:
 * bu dosya hiç yüklenmese bile perde kalkıyor.
 */

(() => {
  const perde = document.querySelector(".acilis");
  if (!perde || !document.documentElement.classList.contains("acilis-acik")) return;

  const kaldir = () => {
    if (!perde.isConnected) return;
    perde.classList.add("acilis-cikis");
    setTimeout(() => perde.remove(), 400);
  };

  setTimeout(kaldir, 1100);
  for (const olay of ["pointerdown", "keydown", "wheel", "touchstart"]) {
    window.addEventListener(olay, kaldir, { once: true, passive: true });
  }
  // Son güvenlik ağı: yukarıdakiler çalışmazsa bile düğüm gitsin
  setTimeout(() => perde.remove(), 2600);
})();
