/* Çerez ve yerel depolama onayı.
 *
 * Bu dosya bir rıza KUTUSU değil, rıza MEKANİZMASI. Aradaki fark şu:
 * "Reddet" denince gerçekten yazmıyoruz ve daha önce yazılmışları
 * siliyoruz. Hiçbir şeyi değiştirmeyen bir onay kutusu, kullanıcıya
 * seçim yaptığını sanmasını sağladığı için hiç olmamasından kötüdür.
 *
 * İki kategori var ve ikisi de gerçek:
 *
 *   zorunlu  — oturum jetonu ve bu onay kaydının kendisi. Kapatılamaz,
 *              çünkü kapatılırsa hizmet çalışmaz. Mevzuat da bunlar için
 *              rıza aramaz (hizmetin verilmesi için zorunlu).
 *   islevsel  — tema tercihi, harita altlığı, karşılaştırma listesi,
 *              girdiğiniz emsaller, gezdiğiniz parseller. Site bunlarsız
 *              da çalışır; o yüzden sorulması gereken tam olarak bunlar.
 *
 * Reklam ya da izleme kategorisi YOK, çünkü sitede reklam ve izleme yok.
 * Boş bir "pazarlama" kategorisi koymak, olmayan bir şeyi varmış gibi
 * göstermek olurdu.
 */

const CEREZ_ANAHTARI = "degerix.cerez-onayi";
const CEREZ_SURUM = 1;

/* İşlevsel kategoriye giren anahtarlar. Reddedilince bunlar silinir ve
   yazanlar engellenir. Listeyi burada tutuyoruz ki yeni bir anahtar
   eklendiğinde tek yere bakılsın. */
const ISLEVSEL_ANAHTARLAR = [
  "degerix.tema",
  "degerix-basemap",
  "degerix-compare",
  "degerix-comparables",
  "degerix-parsel-gecmisi-v1",
];

let karar = null;
const dinleyiciler = [];

function kararOku() {
  try {
    const ham = localStorage.getItem(CEREZ_ANAHTARI);
    if (!ham) return null;
    const veri = JSON.parse(ham);
    // Kategoriler değişirse eski karar geçersiz: kullanıcıya yeniden soralım
    return veri && veri.surum === CEREZ_SURUM ? veri : null;
  } catch {
    return null;   // gizli sekme ya da bozuk kayıt
  }
}

function kararYaz(islevsel) {
  karar = { surum: CEREZ_SURUM, islevsel, tarih: new Date().toISOString() };
  try {
    localStorage.setItem(CEREZ_ANAHTARI, JSON.stringify(karar));
  } catch {
    /* saklanamadı: karar bu oturumda geçerli, kalıcı olmaz */
  }
  if (!islevsel) islevselleriSil();
  for (const fn of dinleyiciler) {
    try { fn(karar); } catch { /* bir dinleyici diğerlerini düşürmesin */ }
  }
}

function islevselleriSil() {
  try { sessionStorage.removeItem("degerix.tema"); } catch { /* yoksay */ }
  for (const anahtar of ISLEVSEL_ANAHTARLAR) {
    try { localStorage.removeItem(anahtar); } catch { /* yoksay */ }
  }
}

/* ---------- Dışarıya açılan arayüz ---------- */

window.Cerez = {
  /* Bir kategoriye izin var mı?
   *
   * Karar henüz verilmemişken islevsel için FALSE döner. Varsayılan izin
   * vermek, sormadan kabul etmiş saymak olurdu. */
  izinli(kategori) {
    if (kategori === "zorunlu") return true;
    return Boolean(karar?.islevsel);
  },
  karar: () => karar,
  ayarlariAc: () => pencereAc(),
  onDegisim(fn) { dinleyiciler.push(fn); },
};

/* ---------- Arayüz ---------- */

function el(etiket, sinif, metin) {
  const d = document.createElement(etiket);
  if (sinif) d.className = sinif;
  if (metin) d.textContent = metin;
  return d;
}

let bant = null;

/* Bant ekranın sol altına sabitlenmiş duruyor ve oradaki düğmelerin üstüne
   biniyordu: harita sayfasında "Bulunduğum yeri seç" ve altbilgi bağlantıları
   bandın altında kalıyordu. Yüksekliğini belirtece yazıyoruz ki o sayfalar
   bant açıkken kendilerine yer açabilsin. Karar verilince iz kalmıyor. */
function yerAc() {
  if (!bant) return;
  const kok = document.documentElement;
  kok.style.setProperty("--cerez-bant-h", `${Math.ceil(bant.offsetHeight)}px`);
  kok.dataset.cerezBant = "acik";
}

function bandiKapat() {
  bant?.remove();
  bant = null;
  document.documentElement.style.removeProperty("--cerez-bant-h");
  delete document.documentElement.dataset.cerezBant;
}

function bandiGoster() {
  if (bant) return;
  bant = el("div", "cerez-bant");
  bant.setAttribute("role", "dialog");
  bant.setAttribute("aria-label", "Çerez tercihleri");
  bant.setAttribute("aria-live", "polite");

  const metin = el("div", "cerez-bant-metin");
  const baslik = el("b", "", "Bu sitede neler saklanıyor?");
  const aciklama = el("p", "", "Reklam ve izleme çerezi kullanmıyoruz. "
    + "Zorunlu kayıtlar oturumunuzu açık tutar. İsteğe bağlı kayıtlar temanızı, "
    + "karşılaştırma listenizi ve gezdiğiniz parselleri hatırlar.");
  const ayrinti = el("a", "", "Çerez politikası");
  ayrinti.href = "cerez.html";
  aciklama.append(" ", ayrinti);
  metin.append(baslik, aciklama);

  const dugmeler = el("div", "cerez-bant-dugmeler");

  // Reddetmek kabul etmek kadar kolay olmalı: iki düğme aynı boyda ve
  // aynı belirginlikte. "Reddet"i küçültmek ya da gizlemek karanlık kalıp.
  const reddet = el("button", "btn btn-ghost", "Yalnızca zorunlu");
  reddet.type = "button";
  reddet.addEventListener("click", () => { kararYaz(false); bandiKapat(); });

  const kabul = el("button", "btn btn-primary", "Tümünü kabul et");
  kabul.type = "button";
  kabul.addEventListener("click", () => { kararYaz(true); bandiKapat(); });

  const ayarlar = el("button", "link-button", "Ayarlar");
  ayarlar.type = "button";
  ayarlar.addEventListener("click", () => pencereAc());

  dugmeler.append(reddet, kabul, ayarlar);
  bant.append(metin, dugmeler);
  document.body.append(bant);
  yerAc();
  // Yazı tipi geç gelirse bant büyüyebilir; ölçümü tazeleyelim.
  if ("ResizeObserver" in window) new ResizeObserver(yerAc).observe(bant);
}

let pencere = null;
let odakDonusu = null;

function pencereAc() {
  if (pencere) return;
  odakDonusu = document.activeElement;
  const simdiki = Boolean(karar?.islevsel);

  pencere = el("div", "cerez-pencere");
  pencere.setAttribute("role", "dialog");
  pencere.setAttribute("aria-modal", "true");
  pencere.setAttribute("aria-labelledby", "cerezBaslik");

  const ic = el("div", "cerez-pencere-ic");
  const baslik = el("h2", "", "Çerez tercihleri");
  baslik.id = "cerezBaslik";
  const giris = el("p", "cerez-giris",
    "Değerix reklam ve izleme çerezi kullanmaz. Tarayıcınızda tutulan her şey "
    + "aşağıda; isteğe bağlı olanı kapatırsanız kayıtlar hemen silinir.");

  const zorunlu = kategoriSatiri({
    ad: "Zorunlu",
    aciklama: "Oturum jetonunuz ve bu tercih kaydının kendisi. "
      + "Kapatılamaz; kapatılırsa giriş yapılamaz.",
    acik: true,
    kilitli: true,
  });

  const islevsel = kategoriSatiri({
    ad: "İşlevsel",
    aciklama: "Tema tercihi, harita altlığı, karşılaştırma listesi, "
      + "girdiğiniz emsaller ve gezdiğiniz parseller. Hepsi yalnızca bu "
      + "tarayıcıda kalır, sunucuya gönderilmez.",
    acik: simdiki,
    kilitli: false,
  });

  const alt = el("div", "cerez-pencere-alt");
  const kaydet = el("button", "btn btn-primary", "Tercihleri kaydet");
  kaydet.type = "button";
  kaydet.addEventListener("click", () => {
    kararYaz(islevsel.kutu.checked);
    pencereKapat();
    bandiKapat();
  });
  const vazgec = el("button", "btn btn-ghost", "Vazgeç");
  vazgec.type = "button";
  vazgec.addEventListener("click", pencereKapat);
  alt.append(vazgec, kaydet);

  ic.append(baslik, giris, zorunlu.satir, islevsel.satir, alt);
  pencere.append(ic);
  document.body.append(pencere);

  pencere.addEventListener("click", (olay) => { if (olay.target === pencere) pencereKapat(); });
  document.addEventListener("keydown", pencereTus);
  islevsel.kutu.focus();
}

function pencereTus(olay) {
  if (!pencere) return;
  if (olay.key === "Escape") { olay.preventDefault(); pencereKapat(); return; }
  if (olay.key !== "Tab") return;
  // Odak tuzağı: aria-modal diyorsak Tab pencerenin dışına çıkmamalı
  const odaklar = pencere.querySelectorAll("button, input");
  if (!odaklar.length) return;
  const ilk = odaklar[0];
  const son = odaklar[odaklar.length - 1];
  if (olay.shiftKey && document.activeElement === ilk) { olay.preventDefault(); son.focus(); }
  else if (!olay.shiftKey && document.activeElement === son) { olay.preventDefault(); ilk.focus(); }
}

function pencereKapat() {
  pencere?.remove();
  pencere = null;
  document.removeEventListener("keydown", pencereTus);
  if (odakDonusu && document.contains(odakDonusu)) odakDonusu.focus();
  odakDonusu = null;
}

function kategoriSatiri({ ad, aciklama, acik, kilitli }) {
  const satir = el("div", "cerez-kategori");
  const etiket = el("label", "cerez-anahtar");
  const kutu = document.createElement("input");
  kutu.type = "checkbox";
  kutu.checked = acik;
  kutu.disabled = kilitli;
  const yuva = el("span", "cerez-yuva");
  etiket.append(kutu, yuva);

  const metin = el("div", "cerez-kategori-metin");
  metin.append(el("b", "", ad), el("p", "", aciklama));
  if (kilitli) metin.append(el("span", "cerez-rozet", "Her zaman açık"));

  satir.append(metin, etiket);
  return { satir, kutu };
}

/* ---------- Başlat ---------- */

karar = kararOku();
if (!karar) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bandiGoster, { once: true });
  } else {
    bandiGoster();
  }
} else if (!karar.islevsel) {
  // Önceki ret kararı: araya başka bir yol anahtar yazmış olabilir
  islevselleriSil();
}

/* Alt bilgideki "Çerez tercihleri" bağlantısı. Kararı sonradan
   değiştirmenin bir yolu olmalı; tek seferlik bir bant yeterli değil. */
function tercihBaglantisiKur() {
  for (const bag of document.querySelectorAll('[data-cerez-ayar]')) {
    bag.addEventListener("click", (olay) => { olay.preventDefault(); pencereAc(); });
  }
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", tercihBaglantisiKur, { once: true });
} else {
  tercihBaglantisiKur();
}
