/* Değerix — harita, parsel seçimi ve değer tahmini */
"use strict";

const $ = (selector) => document.querySelector(selector);

const TURKEY = window.L?.latLngBounds([35.8, 25.6], [42.2, 44.9]);
const MAX_AREA = 10_000_000;
const MOBILE = window.matchMedia("(max-width: 860px)");
const SVG_NS = "http://www.w3.org/2000/svg";
const BASEMAP_KEY = "degerix-basemap";
const COMPARE_KEY = "degerix-compare";
const COMPARE_LIMIT = 2;
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)");
const LEAVE_MS = 120; // --dur-1 ile aynı tut
// Harita renkleri arayüz temasına değil altlığa (açık OSM / uydu) göre seçilir; Leaflet
// onları katman oluşturulurken bir kez alır, bu yüzden CSS'ten okunmaz.
const MAP_COLORS = {
  halo: "#fff",
  parcel: "#e8590c", // style.css --parcel ile aynı tut
  auction: "#a74816",
  offerActive: "#146444",
  offerRemoved: "#585d65",
  feed: "#385887",
  border: "#205746",
  regions: ["#1b7460", "#83631d", "#4e66a5", "#8a5672", "#28768c", "#968443", "#805e9d"],
};
const PARCEL_CASING = { color: MAP_COLORS.halo, weight: 7, opacity: 0.9, fill: false };
const PARCEL_STYLE = { color: MAP_COLORS.parcel, weight: 3, fillColor: MAP_COLORS.parcel, fillOpacity: 0.18 };
const POINT_STYLE = { radius: 7, color: MAP_COLORS.halo, weight: 2, fillColor: MAP_COLORS.parcel, fillOpacity: 1, interactive: false };

// Paylaşım bağlantısında seçmeli soruların parametre adları
const RADIO_PARAMS = { tapu: "deed", yol: "road", altyapi: "utilities", manzara: "view", kose: "corner", sulama: "irrigation" };

const money = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const integer = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const upToOneDecimal = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Tapu alanı için: 122,23 m² yuvarlanmadan, 1.000 m² ise "1.000,00" olmadan.
// Türetilmiş alanlar (inşaat hakkı, satılabilir) yuvarlanmaya devam ediyor;
// orada ondalık bir kesinlik vaadi olur. Tapudaki sayı ise olduğu gibi yazılır.
const upToTwoDecimals = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

const state = {
  parcel: null,             // son seçilen parsel (API yanıtı)
  sharePoint: null,         // paylaşım bağlantısına yazılan [enlem, boylam]
  selection: null,          // haritadaki parsel poligonu ya da nokta
  pending: null,            // sorgu sürerken tıklanan noktanın işareti
  zonedUsages: new Set(),   // emsal ve köşe parsel sorulan (imarlı) imar durumları
  analysisProvince: null,   // bölge analizi gösterilen il
  basemapChosen: false,     // kullanıcı altlığı kendisi seçtiyse parsel seçiminde değiştirilmez
  estimatePending: false,
  comparables: [],          // kullanıcının girdiği emsaller; yalnızca tarayıcıda saklanır
  lastResult: null,         // ekrandaki son tahmin; rapor ve karşılaştırma bunu kullanır
  presetAnswers: null,      // paylaşılan bağlantıdan gelen yanıtlar; parsel yüklenince uygulanır
  lookupSeq: 0,             // geç gelen eski yanıtların yenisini ezmesini önler
  estimateSeq: 0,
  searchSeq: 0,
  analysisSeq: 0,
};

/* ---------- Yardımcılar ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// İhale, ilan ve Tapusor kartlarının ortak iskeleti. Boş kalan parça hiç üretilmez.
// Çağıran taraf bağlantı ve düğmeleri card.querySelector(".archive-actions") içine ekler.
function recordCard({ status, badge, title, place, amount, unit, delta, trend, meta } = {}) {
  const card = el("article", "archive-item");
  if (status) card.dataset.status = status;

  const head = el("div", "archive-head");
  head.append(el("strong", "archive-title", title ?? ""));
  if (badge) {
    const chip = el("span", "status-badge", badge);
    if (status) chip.dataset.status = status;
    head.append(chip);
  }
  card.append(head);

  if (place) card.append(el("p", "archive-place", place));

  if (amount) {
    const price = el("p", "archive-price");
    price.append(el("b", "archive-amount", amount));
    if (unit) price.append(el("span", "archive-unit", unit));
    if (delta) {
      const chip = el("span", "archive-delta", delta);
      if (trend) chip.dataset.trend = trend;
      price.append(chip);
    }
    card.append(price);
  }

  for (const line of meta ?? []) {
    if (line) card.append(el("p", "archive-meta", line));
  }

  card.append(el("div", "archive-actions"));
  return card;
}

// Yönlendirici boş durum kartı; çağıran isterse sonuna düğme ekler
function emptyCard(title, text) {
  const box = el("div", "empty-card");
  box.append(el("b", "", title), el("p", "", text));
  return box;
}

// 7,9 milyon ₺ · 264 milyon ₺ · 1,2 milyar ₺
function shortMoney(value) {
  if (value >= 1e9) return `${upToOneDecimal.format(value / 1e9)} milyar ₺`;
  if (value >= 1e6) return `${upToOneDecimal.format(value / 1e6)} milyon ₺`;
  return money.format(value);
}

// 7,3 – 8,6 milyon ₺
function shortRange(low, high) {
  for (const [size, unit] of [[1e9, "milyar"], [1e6, "milyon"]]) {
    if (low >= size) return `${upToOneDecimal.format(low / size)} – ${upToOneDecimal.format(high / size)} ${unit} ₺`;
  }
  return `${money.format(low)} – ${money.format(high)}`;
}

// +%28,4 · −%3,1
function signedPercent(value) {
  if (value == null) return "—";
  return `${value < 0 ? "−" : "+"}%${upToOneDecimal.format(Math.abs(value))}`;
}

// "1,5" ve "1.5" ikisi de kabul edilir; boş metin 0 döner
function parseDecimal(text) {
  return Number(text.trim().replace(",", "."));
}

function radioValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

async function api(path, options) {
  const settings = { ...options };
  // Üyelik açıksa oturum jetonu her isteğe eklenir; kapalıysa Hesap modülü yok
  // sayılır ve uygulama bugünkü gibi üyeliksiz çalışır.
  let token = null;
  try {
    token = (await window.Hesap?.jeton?.()) ?? null;
  } catch {
    token = null;
  }
  if (token) settings.headers = { ...(settings.headers ?? {}), Authorization: `Bearer ${token}` };

  let response;
  try {
    response = await fetch(path, settings);
  } catch {
    throw new Error("Sunucuya bağlanılamadı. Bağlantınızı kontrol edip tekrar deneyin.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const error = new Error(
      typeof detail === "string" ? detail
        : detail?.mesaj ?? "İstek işlenemedi, girilen bilgileri kontrol edin.");
    if (detail && typeof detail === "object") error.kod = detail.kod;
    error.durum = response.status;
    throw error;
  }
  return body;
}

function showAlert(message) {
  const box = $("#alert");
  box.textContent = message;
  box.hidden = false;
}

function hideAlert() {
  $("#alert").hidden = true;
}

// display:none'dan geçmeyen bir öğede animasyonu yeniden oynatır.
function replay(element, className) {
  if (!element || REDUCED_MOTION.matches) return;
  element.classList.remove(className);
  void element.offsetWidth; // reflow: animasyonu sıfırlar
  element.classList.add(className);
}

let statusTimer;
let leaveTimer;
function hideMapStatus(box) {
  clearTimeout(leaveTimer);
  if (box.hidden) return;
  if (REDUCED_MOTION.matches) {
    box.hidden = true;
    box.classList.remove("is-leaving");
    return;
  }
  box.classList.add("is-leaving");
  leaveTimer = setTimeout(() => {
    box.hidden = true;
    box.classList.remove("is-leaving");
  }, LEAVE_MS);
}

function setMapStatus(text, tone = "loading") {
  const box = $("#mapStatus");
  clearTimeout(statusTimer);
  if (!text) {
    hideMapStatus(box);
    return;
  }
  clearTimeout(leaveTimer);
  box.classList.remove("is-leaving");
  box.dataset.tone = tone;
  $("#mapStatusText").textContent = text;
  box.hidden = false;
  if (tone !== "loading") statusTimer = setTimeout(() => hideMapStatus(box), 4500);
}

/* ---------- Harita ---------- */

const map = TURKEY ? L.map("map", {
  zoomControl: false,
  minZoom: 5,
  maxBounds: TURKEY.pad(0.2),
  fadeAnimation: !REDUCED_MOTION.matches,
  zoomAnimation: !REDUCED_MOTION.matches,
}) : null;

if (map) {
  map.fitBounds(TURKEY);
  L.control.zoom({ position: "bottomright" }).addTo(map);
}

// Mobilde harita yüksekliği CSS ile değişir (yapışkan harita); Leaflet'in karoları eksik kalmasın
if (map && typeof ResizeObserver !== "undefined") {
  new ResizeObserver(() => map.invalidateSize()).observe($("#map"));
}

// API anahtarı gerektirmeyen altlıklar. OSM karoları düşük trafikli kullanım içindir:
// https://operations.osmfoundation.org/policies/tiles/
// Koyu temada karolar: CSS filtresiyle.
//
// Önce CARTO'nun dark_all karolarını denedim; artık anahtar istiyor ve
// karolar "API KEY REQUIRED" damgasıyla geliyor. Anahtar gerektiren bir
// servise bağlanmak bu projenin kuralına aykırı (bütün veri kaynakları
// açık ve anahtarsız), damgalı karo göndermek ise bozuk ürün demek.
//
// Kalan seçenek filtre. İdeal değil — yollar hafif morarıyor — ama koyu
// bir sayfanın ortasındaki bembeyaz haritadan iyi. Filtre style.css'te,
// yalnızca sokak katmanına uygulanıyor: uydu görüntüsü gerçek bir
// fotoğraf, ters çevrilince anlamını kaybeder.
const basemaps = map ? {
  streets: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> katkıcıları',
  }),
  satellite: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19,
    attribution: "Görüntü &copy; Esri, Maxar, Earthstar Geographics",
  }),
} : {};

const basemapNotice = $("#basemapNotice");
for (const layer of Object.values(basemaps)) {
  layer.on("loading", () => { basemapNotice.hidden = true; });
  layer.on("tileerror", () => {
    if (map.hasLayer(layer)) basemapNotice.hidden = false;
  });
}

function setBasemap(name) {
  const retry = !basemapNotice.hidden && map.hasLayer(basemaps[name]);
  basemapNotice.hidden = true;
  for (const [key, layer] of Object.entries(basemaps)) {
    if (key === name) layer.addTo(map);
    else layer.remove();
  }
  if (retry) basemaps[name].redraw();
  document.querySelectorAll("[data-basemap]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.basemap === name));
  });
}

const BasemapToggle = map ? L.Control.extend({
  onAdd() {
    const container = L.DomUtil.create("div", "basemap-toggle");
    container.setAttribute("role", "group");
    container.setAttribute("aria-label", "Harita görünümü");
    for (const [key, label] of [["streets", "Harita"], ["satellite", "Uydu"]]) {
      const button = L.DomUtil.create("button", "", container);
      button.type = "button";
      button.textContent = label;
      button.dataset.basemap = key;
      L.DomEvent.on(button, "click", () => {
        state.basemapChosen = true;
        setBasemap(key);
        try {
          // İşlevsel depolama reddedildiyse tercih bu oturumda kalır.
          if (window.Cerez?.izinli("islevsel")) localStorage.setItem(BASEMAP_KEY, key);
        } catch {
          // depolama kapalıysa tercih yalnızca bu oturumda geçerli
        }
      });
    }
    L.DomEvent.disableClickPropagation(container); // düğmeye basmak parsel sorgulamasın
    return container;
  },
}) : null;

let storedBasemap = null;
try {
  storedBasemap = localStorage.getItem(BASEMAP_KEY);
} catch {
  // depolamaya erişilemiyor
}
if (map) {
  new BasemapToggle({ position: "topright" }).addTo(map);
  state.basemapChosen = Object.hasOwn(basemaps, storedBasemap);
  setBasemap(state.basemapChosen ? storedBasemap : "streets");
  map.on("click", (event) => lookupPoint(event.latlng.lat, event.latlng.lng));
}

function clearLayer(key) {
  if (state[key]) {
    state[key].remove();
    state[key] = null;
  }
}

function drawSelection(parcel, point, fit) {
  if (!map) return;
  clearLayer("selection");
  if (parcel.geometry) {
    // Arsaya bakan çoğu kişi uyduyu görmek ister; kullanıcı tercih yaptıysa ona dokunulmaz
    if (!state.basemapChosen) setBasemap("satellite");
    // Beyaz kontur, turuncu çizgiyi hem sokak haritasında hem uyduda seçilir kılar
    state.selection = L.featureGroup([
      L.geoJSON(parcel.geometry, { style: PARCEL_CASING, interactive: false }),
      L.geoJSON(parcel.geometry, { style: PARCEL_STYLE, interactive: false }),
    ]).addTo(map);
    const bounds = state.selection.getBounds();
    if (fit || !map.getBounds().contains(bounds)) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 18, animate: !REDUCED_MOTION.matches });
    }
  } else {
    const latlng = point ?? [parcel.lat, parcel.lng];
    state.selection = L.circleMarker(latlng, POINT_STYLE).addTo(map);
    if (fit) map.setView(latlng, Math.max(map.getZoom(), 16), { animate: !REDUCED_MOTION.matches });
  }
}

/* ---------- Parsel sorgusu ---------- */

async function lookup(url, { point = null, fit = false } = {}) {
  const seq = ++state.lookupSeq;
  hideAlert();
  clearLayer("pending");
  if (map && point) state.pending = L.circleMarker(point, POINT_STYLE).addTo(map);
  const numberStatus = $("#numberStatus");
  if (map) setMapStatus("Parsel sorgulanıyor…");
  else {
    numberStatus.textContent = "Parsel sorgulanıyor…";
    numberStatus.hidden = false;
  }

  try {
    const parcel = await api(url);
    if (seq !== state.lookupSeq) return;
    if (map) setMapStatus(null);
    showParcel(parcel, point, fit);
  } catch (error) {
    if (seq !== state.lookupSeq) return;
    state.presetAnswers = null; // paylaşılan yanıtlar yanlış parsele uygulanmasın
    // Haritaya tıklayan kullanıcı panele değil haritaya bakıyor
    if (map && point) setMapStatus(error.message, "error");
    else {
      if (map) setMapStatus(null);
      showAlert(error.message);
    }
  } finally {
    if (seq === state.lookupSeq) {
      clearLayer("pending");
      numberStatus.hidden = true;
    }
  }
}

function lookupPoint(lat, lng) {
  lookup(`/api/parcels/at?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}`, { point: [lat, lng] });
}

function showParcel(parcel, point, fit) {
  state.parcel = parcel;
  document.dispatchEvent(new CustomEvent("parcel-selected", { detail: parcel }));
  $("#mapLocation").textContent = ["Türkiye", parcel.province, parcel.district, parcel.neighborhood,
    parcel.parsel && `Parsel ${parcel.parsel}`].filter(Boolean).join(" › ");
  state.sharePoint = point ?? [parcel.lat, parcel.lng];
  drawSelection(parcel, point, fit);

  const hasNumber = parcel.ada && parcel.parsel;
  $("#parcelTitle").textContent = hasNumber
    ? `${parcel.ada} ada, ${parcel.parsel} parsel`
    : parcel.parsel ? parcel.parsel + " parsel" : parcel.neighborhood || "Seçilen konum";
  $("#parcelPlace").textContent = [parcel.parsel ? parcel.neighborhood : null, `${parcel.district} / ${parcel.province}`]
    .filter(Boolean)
    .join(" · ");

  const badge = $("#parcelSource");
  badge.textContent = parcel.source === "tkgm" ? "TKGM kaydı" : "Yaklaşık konum";
  badge.dataset.source = parcel.source;
  const note = $("#parcelNote");
  note.hidden = parcel.source === "tkgm";
  note.textContent = note.hidden ? "" : parcel.parcel_lookup === "unavailable"
    ? "TKGM kaydı şu anda alınamadı. Gösterilen adres OpenStreetMap’ten gelir. Değerleme için alanı kendiniz girin."
    : "Bu noktada TKGM parsel kaydı bulunamadı. Gösterilen adres OpenStreetMap’ten gelir. Değerleme için alanı kendiniz girin.";

  const meta = [
    ["Tapu alanı", parcel.area_m2 ? `${upToTwoDecimals.format(parcel.area_m2)} m²` : "—"],
    ["Nitelik", parcel.nitelik || "—"],
  ];
  $("#parcelMeta").replaceChildren(
    ...meta.map(([term, value]) => {
      const row = el("div");
      row.append(el("dt", "", term), el("dd", "", value));
      return row;
    }),
  );

  // Sorular parsele özgüdür; yeni parselde baştan başlanır
  resetQuestions();
  loadComparables(parcel);
  $("#inpArea").value = parcel.area_m2 ?? "";
  const rural = parcel.source === "tkgm" && ["tarla", "bag_bahce", "zeytinlik"].includes(parcel.usage);
  $("#selUsage").value = rural ? parcel.usage : "";
  const irrigation = (parcel.nitelik || "").toLocaleLowerCase("tr").trim().match(/^(sulu|kuru) tarla$/);
  if (irrigation) {
    $("#selUsage").value = "tarla";
    document.querySelector('#questions input[name="irrigation"][value="' + irrigation[1] + '"]').checked = true;
  }
  const sharedAnswers = state.presetAnswers !== null;
  if (sharedAnswers) {
    applyAnswers(state.presetAnswers);
    state.presetAnswers = null;
  }
  updateQuestions();

  $("#emptyState").hidden = true;
  $("#mapHint").hidden = true;
  $("#result").hidden = false;
  updateShareUrl(sharedAnswers);
  // Gösterilen ile eşit olsa bile yükle: B'ye geçip A'ya dönüldüğünde
  // state.analysisProvince hâlâ A'yı gösterirken B'nin uçuştaki yanıtı
  // seq eşleştiği için A'nın ekranına yazılabiliyordu. Yeni istek açmak
  // sırayı artırır ve o yanıtı sahipsiz bırakır.
  loadAnalysis(parcel.province);

  if (MOBILE.matches) {
    setMobileMap(false);
    $("#result").scrollIntoView({ behavior: REDUCED_MOTION.matches ? "auto" : "smooth", block: "start" });
  }
}

/* ---------- Arsa soruları ---------- */

function resetQuestions() {
  // Yeni parselde önce bilgiler tamamlanır, sonra fiyat hesaplanır
  invalidateEstimate();
  $("#inpKaks").value = "";
  $("#inpShare").value = "";
  document.querySelectorAll('#questions input[value="bilinmiyor"]').forEach((radio) => (radio.checked = true));
  document.querySelectorAll(".is-invalid").forEach((input) => input.classList.remove("is-invalid"));
}

// Emsal ve köşe parsel imarlı arsada, sulama imarsız arazide, hisse payı hisseli tapuda sorulur
function updateQuestions() {
  const usage = $("#selUsage").value;
  if (state.parcel) {
    const area = $("#inpArea").value;
    $("#areaOrigin").textContent = !area ? "Tapu alanını girin." :
      Number(area) === state.parcel.area_m2 && state.parcel.source === "tkgm" ? "TKGM tapu alanı" : "Girilen alan";
    $("#usageOrigin").textContent = !usage ? "İmar belgesindeki kullanım türünü seçin." :
      usage === state.parcel.usage && state.parcel.nitelik ? "Tapu niteliği: " + state.parcel.nitelik + ". İmar belgesiyle kontrol edin." : "Seçilen kullanım türü";
  }
  const zoned = state.zonedUsages.has(usage);
  $("#kaksQuestion").hidden = !zoned;
  $("#cornerQuestion").hidden = !zoned;
  $("#irrigationQuestion").hidden = !usage || zoned;
  $("#oliveNote").hidden = usage !== "zeytinlik";
  $("#shareField").hidden = radioValue("deed") !== "hisseli";

  const kaks = parseDecimal($("#inpKaks").value);
  const area = Number($("#inpArea").value);
  $("#kaksResult").textContent =
    kaks > 0 && area > 0 ? `≈ ${integer.format(area * kaks)} m² inşaat alanı` : "Boş bırakırsanız 1,00 varsayılır.";

  yanitSayaciniGuncelle();
}

/* Kaç soru gerçekten yanıtlandı.
 *
 * Her soru "Bilmiyorum" seçili geliyor, yani ekranda hepsi yanıtlanmış gibi
 * duruyor. Oysa yanıtlanmamış her soru değer aralığını genişletiyor
 * (app/valuation.py, spread += …). Kullanıcı bu bedeli göremiyordu.
 *
 * Gizli sorular sayılmıyor: imarsız arazide emsal ve köşe parsel sorulmuyor,
 * onları paydaya katmak "hiç yanıtlamadın" demek olurdu.
 */
function yanitSayaciniGuncelle() {
  const sayac = $("#questionsSayac");
  const cubuk = $("#questionsCubuk");
  if (!sayac) return;

  const gorunur = (oge) => oge && !oge.closest("[hidden]") && oge.offsetParent !== null;
  let toplam = 0;
  let yanitli = 0;

  for (const soru of document.querySelectorAll("#questions .question")) {
    if (!gorunur(soru)) continue;
    const radyolar = soru.querySelectorAll('input[type="radio"]');
    if (radyolar.length) {
      toplam += 1;
      const secili = [...radyolar].find((r) => r.checked);
      const yanit = secili && secili.value !== "bilinmiyor";
      if (yanit) yanitli += 1;
      soru.dataset.yanit = yanit ? "var" : "yok";
    } else {
      const metin = soru.querySelector('input[type="text"]');
      if (!metin) continue;
      toplam += 1;
      const yanit = metin.value.trim() !== "";
      if (yanit) yanitli += 1;
      soru.dataset.yanit = yanit ? "var" : "yok";
    }
  }

  sayac.textContent = toplam ? `${yanitli} / ${toplam} yanıtlandı` : "";
  if (cubuk) cubuk.style.width = toplam ? `${(yanitli / toplam) * 100}%` : "0%";
  sayac.dataset.tam = String(toplam > 0 && yanitli === toplam);
}

// Formu API alanlarına çevirir; geçersiz bir alan varsa { error, field } döner
function readInputs() {
  const area = Number($("#inpArea").value);
  if (!(area > 0 && area <= MAX_AREA)) return { error: "Alan 1 ile 10.000.000 m² arasında olmalı", field: $("#inpArea") };

  const usage = $("#selUsage").value;
  if (!usage) return {error: "İmar veya kullanım türünü seçin.", field: $("#selUsage")};
  const zoned = state.zonedUsages.has(usage);
  let kaks = null;
  if (zoned && $("#inpKaks").value.trim()) {
    kaks = parseDecimal($("#inpKaks").value);
    if (!(kaks >= 0.05 && kaks <= 10)) return { error: "Emsal 0,05 ile 10 arasında olmalı (ör. 1,50)", field: $("#inpKaks") };
  }

  const deed = radioValue("deed");
  let sharePct = null;
  if (deed === "hisseli" && $("#inpShare").value.trim()) {
    sharePct = parseDecimal($("#inpShare").value);
    if (!(sharePct > 0 && sharePct <= 100)) return { error: "Hisse payı 0 ile 100 arasında olmalı", field: $("#inpShare") };
  }

  return {
    area,
    usage,
    kaks,
    deed,
    sharePct,
    road: radioValue("road"),
    utilities: radioValue("utilities"),
    view: radioValue("view"),
    corner: zoned ? radioValue("corner") : "bilinmiyor",
    irrigation: zoned ? "bilinmiyor" : radioValue("irrigation"),
  };
}

// Formdaki yanıtlar → paylaşım bağlantısı parametreleri ("bilmiyorum" yanıtları yazılmaz)
function answerParams() {
  const params = new URLSearchParams({ alan: $("#inpArea").value, imar: $("#selUsage").value });
  if ($("#inpKaks").value.trim()) params.set("emsal", $("#inpKaks").value.trim());
  if ($("#inpShare").value.trim()) params.set("pay", $("#inpShare").value.trim());
  for (const [param, name] of Object.entries(RADIO_PARAMS)) {
    const value = radioValue(name);
    if (value !== "bilinmiyor") params.set(param, value);
  }
  return params;
}

// Paylaşım bağlantısı parametreleri → form; tanınmayan değerler yok sayılır
function applyAnswers(params) {
  if (Number(params.get("alan")) > 0) $("#inpArea").value = params.get("alan");
  if ([...$("#selUsage").options].some((option) => option.value === params.get("imar"))) {
    $("#selUsage").value = params.get("imar");
  }
  if (params.has("emsal")) $("#inpKaks").value = params.get("emsal");
  if (params.has("pay")) $("#inpShare").value = params.get("pay");
  for (const [param, name] of Object.entries(RADIO_PARAMS)) {
    if (!params.has(param)) continue;
    const radio = document.querySelector(`input[name="${name}"][value="${CSS.escape(params.get(param))}"]`);
    if (radio) radio.checked = true;
  }
}

/* ---------- Değer tahmini ---------- */

function inputsChanged() {
  updateQuestions();
  invalidateEstimate();
}

["#inpArea", "#inpKaks", "#inpShare"].forEach((selector) =>
  $(selector).addEventListener("input", inputsChanged),
);
$("#selUsage").addEventListener("change", inputsChanged);
$("#questions").addEventListener("change", (event) => {
  if (event.target.type === "radio") inputsChanged();
});

function showOutput(visible) {
  // Sayaç görünürlüğe bakarak sayıyor; bölüm henüz gizliyken hesaplanırsa
  // sıfır çıkıyor ve kullanıcı ilk değişiklik yapana kadar boş kalıyordu.
  // Bir kare sonra yeniden say: o ana kadar yerleşim oturmuş olur.
  requestAnimationFrame(yanitSayaciniGuncelle);
  $("#resultOutput").hidden = !visible;
  $("#calcActions").hidden = visible;
}

// Rapor ve karşılaştırma yalnızca ekrandaki değer güncelken kullanılabilir
function setResultActions(enabled) {
  $("#btnPrint").disabled = !enabled;
  $("#btnCompare").disabled = !enabled;
  $("#btnShare").disabled = !enabled;
}

function invalidateEstimate() {
  state.estimateSeq++;
  state.lastResult = null;
  setResultActions(false);
  $("#comparableSummary").hidden = true;
  $("#comparableWarning").hidden = true;
  showOutput(false);
}

function postEstimate(parcel, inputs) {
  return api("/api/estimate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      province: parcel.province,
      lat: parcel.lat,
      lng: parcel.lng,
      area_m2: inputs.area,
      usage: inputs.usage,
      kaks: inputs.kaks,
      deed: inputs.deed,
      share_pct: inputs.sharePct,
      road: inputs.road,
      utilities: inputs.utilities,
      view: inputs.view,
      corner: inputs.corner,
      irrigation: inputs.irrigation,
      comparables: state.comparables.map(({ price_tl, area_m2, kind }) => ({ price_tl, area_m2, kind })),
      district: parcel.district ?? null,
      parcel: [parcel.ada, parcel.parsel].filter(Boolean).join("/") || null,
    }),
  });
}

$("#btnCalculate").addEventListener("click", calculateEstimate);

async function calculateEstimate() {
  const parcel = state.parcel;
  if (!parcel || state.estimatePending || state.lastResult) return;

  document.querySelectorAll(".is-invalid").forEach((input) => input.classList.remove("is-invalid"));
  const inputs = readInputs();
  if (inputs.error) {
    inputs.field.classList.add("is-invalid");
    showAlert(inputs.error);
    inputs.field.focus();
    return;
  }

  const seq = ++state.estimateSeq;
  const button = $("#btnCalculate");
  hideAlert();
  state.estimatePending = true;
  button.disabled = true;
  button.textContent = "Hesaplanıyor…";
  try {
    const result = await postEstimate(parcel, inputs);
    window.Hesap?.hakYenile?.();
    if (seq !== state.estimateSeq || state.parcel !== parcel) return;
    renderEstimate(result, parcel);
    updateShareUrl(true);
    showOutput(true);
    $("#resultOutput").scrollIntoView({ behavior: REDUCED_MOTION.matches ? "auto" : "smooth", block: "start" });
  } catch (error) {
    if (seq !== state.estimateSeq) {
      // başka bir hesap devraldı
    } else if (error.kod === "oturum_yok") {
      window.Hesap?.girisAc?.();
    } else if (error.kod === "hak_bitti") {
      window.Hesap?.odemeDuvari?.();
      window.Hesap?.hakYenile?.();
    } else {
      showAlert(error.message);
    }
  } finally {
    state.estimatePending = false;
    button.disabled = false;
    button.textContent = "Değeri hesapla";
  }
}

let lastRenderedUnitPrice = null;
let estimateAnimation;
function renderTotal(value) {
  const total = $("#valTotal");
  const visual = $("#valCount");
  const previous = Number(total.dataset.amount);
  total.dataset.amount = value;
  total.textContent = money.format(value);
  cancelAnimationFrame(estimateAnimation);
  visual.hidden = true;
  if (REDUCED_MOTION.matches || previous === value) return;

  const start = Number.isFinite(previous) ? previous : value * 0.9;
  const started = performance.now();
  function frame(now) {
    const progress = Math.min(1, (now - started) / 360);
    if (progress === 1 || REDUCED_MOTION.matches || document.hidden) {
      visual.hidden = true;
      return;
    }
    visual.textContent = money.format(start + (value - start) * (1 - (1 - progress) ** 3));
    visual.hidden = false;
    estimateAnimation = requestAnimationFrame(frame);
  }
  estimateAnimation = requestAnimationFrame(frame);
}

function renderEstimate(result, parcel) {
  state.lastResult = result;
  renderTotal(result.total);
  $("#valRange").textContent = `Model aralığı: ${shortRange(result.low, result.high)}`;
  // Aralığı yazıyla söylemek yetmiyor: tek rakam sanılan şeyin aslında bir
  // bant olduğunu şerit bir bakışta anlatıyor. İşaretçi yanıt değişince kayar.
  const yayilim = result.high - result.low;
  const oran = yayilim > 0 ? (result.total - result.low) / yayilim : 0.5;
  $("#valMark").style.left = `${Math.min(Math.max(oran, 0), 1) * 100}%`;
  $("#valueCard").classList.add("has-bar");
  $("#valUnit").textContent = money.format(result.unit_price);
  const confidence = $("#valConfidence");
  // "Veri tamlığı" değil: güven artık yalnızca yanıtların eksiksizliğini değil,
  // kullanılan yöntemin ölçülmüş isabetini de taşıyor. Her sorusu yanıtlanmış bir
  // tarla da "düşük" çıkabiliyor ve eski etiket kullanıcıyı eksik veri aramaya itiyordu.
  // Boşsa hiç görünmez (.confidence:empty gizli). Sunucu yalnızca aralık
  // alışılmışın üstündeyken bir şey söylüyor; "tipik" demek bilgi değil gürültü.
  confidence.textContent = result.confidence || "";
  confidence.dataset.level = result.confidence ? "genis" : "";

  const share = $("#valShare");
  share.hidden = result.share_value == null;
  if (!share.hidden) {
    share.textContent = `%${upToOneDecimal.format(result.share_pct)} payınızın değeri: ${money.format(result.share_value)}`;
  }

  $("#scenarioList").replaceChildren(
    ...result.scenarios.map((scenario) => {
      const row = el("li", scenario.key === "piyasa" ? "scenario is-market" : "scenario");
      const text = el("div", "scenario-text");
      text.append(el("b", "", scenario.label), el("span", "", scenario.timeframe));
      const numbers = el("div", "scenario-numbers");
      numbers.append(el("b", "", shortMoney(scenario.value)), el("span", "", shortRange(scenario.low, scenario.high)));
      row.append(text, numbers);
      return row;
    }),
  );

  renderComparableSummary(result.comparables);
  $("#settlementNote").hidden = result.settlement !== "yerleşim bilinmiyor";

  const housing = result.housing;
  const rows = [
    factorRow(result.base_label, result.base_detail, `${money.format(result.base_price)}/m²`),
    factorRow(
      "Bölgedeki konut fiyatı",
      `${housing.province} · ${housing.period} · ${housing.live ? "TCMB EVDS" : "TCMB kopyası"}${housing.estimated ? " (bölge ortalaması)" : ""}`,
      `${money.format(housing.value)}/m²`,
    ),
    factorRow("Yerleşim", result.settlement, ""),
  ];

  if (result.development) {
    const build = result.development;
    rows.push(
      factorRow(
        "İnşaat hakkı",
        `Emsal ${twoDecimals.format(build.kaks)}${build.kaks_assumed ? " (varsayıldı)" : ""} · satılabilir ${integer.format(build.sellable_m2)} m²`,
        `${integer.format(build.buildable_m2)} m²`,
      ),
      factorRow(
        "İnşaat maliyeti",
        `${build.construction_class} sınıfı · Bakanlık 2026 tebliği`,
        `${money.format(build.construction_cost)}/m²`,
      ),
    );
  }

  rows.push(
    ...result.factors.map((factor) =>
      factorRow(
        factor.label,
        factor.detail,
        `× ${twoDecimals.format(factor.multiplier)}`,
        factor.multiplier > 1.001 ? "up" : factor.multiplier < 0.999 ? "down" : "",
        factor.multiplier,
      ),
    ),
    factorRow("m² fiyatı", "Çarpımın yuvarlanmış sonucu", `${money.format(result.unit_price)}/m²`, "total"),
  );

  $("#factorList").replaceChildren(...rows);

  updateShareUrl();
  prepareReport(); // tarayıcının kendi yazdır menüsünden basılsa da rapor hazır olsun
  setResultActions(true);

  if (result.unit_price !== lastRenderedUnitPrice) replay($("#valueCard"), "is-updated");
  lastRenderedUnitPrice = result.unit_price;
}

/* Döküm satırı.
 *
 * `carpan` verilirse satır bir ÇARPAN satırıdır: yanına 1,00'de ortalanan
 * küçük bir çubuk çizilir, sağa taşarsa fiyatı artırmış, sola taşarsa
 * azaltmış demektir. Çubuk olmadan on üç satırın hepsi aynı görünüyordu
 * ve hangi etkenin fiyatı gerçekten oynattığı ancak yedi sayıyı tek tek
 * okuyup karşılaştırarak anlaşılıyordu.
 *
 * `tur` satırın ne olduğunu söyler: "giris" (hesaba giren veri),
 * "carpan", "toplam". Girdiyle çarpanı aynı biçimde göstermek, ₺42.656/m²
 * ile ×1,19'u aynı şey sanmaya yol açıyordu.
 */
function factorRow(title, detail, value, tone = "", carpan = null) {
  const row = el("li", tone === "total" ? "factor factor-total" : "factor");
  row.dataset.tur = tone === "total" ? "toplam" : carpan == null ? "giris" : "carpan";
  const text = el("div", "factor-text");
  text.append(el("b", "", title), el("span", "", detail));

  const deger = el("span", `factor-value ${tone}`.trim(), value);
  if (carpan != null) {
    // Çubuğun yarısı 1,00; ×2 ve ×0,5 uçlara denk gelsin diye log ölçek.
    // Doğrusal ölçekte ×0,5 ile ×2 aynı uzaklıkta görünmüyor, oysa
    // değerlemede ikisi aynı büyüklükte sapma.
    const sinir = Math.log2(2);
    const oran = Math.max(-1, Math.min(1, Math.log2(carpan) / sinir));
    row.style.setProperty("--carpan", oran.toFixed(3));
    row.dataset.yon = oran > 0.004 ? "yukari" : oran < -0.004 ? "asagi" : "yok";
  }
  row.append(text, deger);
  return row;
}

/* ---------- Yazdırılabilir rapor ---------- */

function answerText(name) {
  return document.querySelector(`input[name="${name}"]:checked + span`)?.textContent ?? "—";
}

function reportAnswers() {
  const zoned = state.zonedUsages.has($("#selUsage").value);
  const rows = [
    ["Alan", `${upToTwoDecimals.format(Number($("#inpArea").value) || 0)} m²`],
    ["İmar durumu", $("#selUsage").selectedOptions[0]?.textContent ?? "—"],
  ];
  if (zoned) rows.push(["Emsal (KAKS)", $("#inpKaks").value.trim() || "Bilmiyorum"], ["Köşe parsel", answerText("corner")]);
  else rows.push(["Sulama", answerText("irrigation")]);
  rows.push(
    ["Manzara", answerText("view")],
    ["Tapu", answerText("deed")],
    ["Yol cephesi", answerText("road")],
    ["Elektrik ve su", answerText("utilities")],
  );
  if (radioValue("deed") === "hisseli" && $("#inpShare").value.trim()) rows.push(["Hisse payı", `%${$("#inpShare").value.trim()}`]);
  return rows;
}

// Harita karosu gerektirmeyen kroki: TKGM poligonu 200×140'lık kutuya ortalanır
function drawSketch(geometry) {
  const svg = $("#printSketch");
  const rings = geometry?.type === "Polygon" ? [geometry.coordinates[0]]
    : geometry?.type === "MultiPolygon" ? geometry.coordinates.map((polygon) => polygon[0]) : [];
  const points = rings.flat();
  if (points.length < 3) {
    svg.replaceChildren();
    svg.toggleAttribute("hidden", true);
    return;
  }
  const kx = Math.cos((points[0][1] * Math.PI) / 180); // boylam derecesi enlemde kısalır
  const xs = points.map(([lng]) => lng * kx);
  const ys = points.map(([, lat]) => lat);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(...xs) - minX || 1e-9;
  const height = Math.max(...ys) - minY || 1e-9;
  const scale = Math.min(180 / width, 120 / height);
  const offsetX = (200 - width * scale) / 2;
  const offsetY = (140 - height * scale) / 2;
  const d = rings
    .map((ring) => `${ring.map(([lng, lat], i) => `${i ? "L" : "M"}${(offsetX + (lng * kx - minX) * scale).toFixed(1)},${(offsetY + (minY + height - lat) * scale).toFixed(1)}`).join(" ")} Z`)
    .join(" ");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  const north = document.createElementNS(SVG_NS, "text"); // kâğıtta yön anlaşılsın
  north.setAttribute("x", "194");
  north.setAttribute("y", "13");
  north.setAttribute("text-anchor", "end");
  north.textContent = "Kuzey ↑";
  svg.replaceChildren(path, north);
  svg.toggleAttribute("hidden", false);
}

function prepareReport() {
  if (!state.parcel) return;
  const date = new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
  // Antette kimlik ve tarih; "Rapor bilgileri"nde bağlantı. Bağlantı uzun ve
  // antette satır kırıp belgeyi dağıtıyordu, aşağı aldım.
  $("#printHeadMeta").textContent = [$("#parcelTitle").textContent, $("#parcelPlace").textContent, date]
    .filter(Boolean).join(" · ");
  $("#printMeta").textContent = `Düzenlenme: ${date} · Bağlantı: ${location.href}`;
  drawSketch(state.parcel.geometry);
  $("#printAnswers").replaceChildren(...reportAnswers().flatMap(([term, value]) => [el("dt", "", term), el("dd", "", value)]));
}

let breakdownWasOpen = false;
let accuracyWasOpen = false;
window.addEventListener("beforeprint", () => {
  prepareReport();
  const breakdown = $(".breakdown");
  breakdownWasOpen = breakdown.open;
  breakdown.open = true; // raporda dökümün tamamı görünsün
  const accuracy = $("#accuracy");
  accuracyWasOpen = accuracy.open;
  accuracy.open = true; // raporda doğruluk açıklaması da görünsün
});
window.addEventListener("afterprint", () => {
  $(".breakdown").open = breakdownWasOpen;
  $("#accuracy").open = accuracyWasOpen;
});
$("#btnPrint").addEventListener("click", () => window.print());

/* ---------- İki parseli karşılaştırma ---------- */

function loadComparisons() {
  try {
    return JSON.parse(localStorage.getItem(COMPARE_KEY)) || [];
  } catch {
    return [];
  }
}

function saveComparisons() {
  try {
    if (window.Cerez?.izinli("islevsel")) localStorage.setItem(COMPARE_KEY, JSON.stringify(comparisons));
  } catch {
    // depolama kapalıysa liste yalnızca bu sayfa açıkken tutulur
  }
}

let comparisons = loadComparisons();

$("#btnCompare").addEventListener("click", () => {
  const parcel = state.parcel;
  const result = state.lastResult;
  if (!parcel || !result) return;
  const scenario = (key) => result.scenarios.find((item) => item.key === key)?.value ?? null;
  const entry = {
    id: `${parcel.lat.toFixed(5)},${parcel.lng.toFixed(5)}`,
    query: location.search, // yanıtlarla birlikte yeniden açmak için
    title: $("#parcelTitle").textContent,
    place: $("#parcelPlace").textContent,
    point: state.sharePoint,
    area: Number($("#inpArea").value),
    usage: $("#selUsage").selectedOptions[0]?.textContent ?? "",
    total: result.total,
    unitPrice: result.unit_price,
    low: result.low,
    high: result.high,
    confidence: result.confidence,
    urgent: scenario("acil"),
    patient: scenario("tok"),
  };
  // Aynı parsel yeniden eklenirse güncellenir; sınır aşılırsa en eskisi çıkar
  comparisons = [...comparisons.filter((item) => item.id !== entry.id), entry].slice(-COMPARE_LIMIT);
  saveComparisons();
  renderComparisons();

  const button = $("#btnCompare");
  button.textContent = "Eklendi";
  setTimeout(() => (button.textContent = "Karşılaştırmaya ekle"), 1500);
  $("#compareTray").scrollIntoView({ behavior: REDUCED_MOTION.matches ? "auto" : "smooth", block: "nearest" });
});

$("#btnCompareClear").addEventListener("click", () => {
  comparisons = [];
  saveComparisons();
  renderComparisons();
});

function renderComparisons() {
  const tray = $("#compareTray");
  tray.hidden = comparisons.length === 0;
  if (tray.hidden) return;

  const lowestUnitPrice = Math.min(...comparisons.map((item) => item.unitPrice));
  const rows = [
    ["Parsel", (item) => item.title],
    ["Yer", (item) => item.place],
    ["Alan", (item) => `${integer.format(item.area)} m²`],
    ["İmar", (item) => item.usage],
    ["Piyasa değeri", (item) => money.format(item.total)],
    ["m² fiyatı", (item) => money.format(item.unitPrice), (item) => comparisons.length > 1 && item.unitPrice === lowestUnitPrice],
    ["Aralık", (item) => shortRange(item.low, item.high)],
    ["Acil satış", (item) => (item.urgent ? shortMoney(item.urgent) : "—")],
    ["Tok satıcı", (item) => (item.patient ? shortMoney(item.patient) : "—")],
    ["Aralık uyarısı", (item) => item.confidence || "—"],
  ];

  const tableRows = rows.map(([label, value, highlight]) => {
    const row = el("tr");
    const heading = el("th", "", label);
    heading.scope = "row";
    row.append(heading, ...comparisons.map((item) => el("td", highlight?.(item) ? "is-better" : "", value(item))));
    return row;
  });

  const actions = el("tr");
  actions.append(
    el("th"),
    ...comparisons.map((item) => {
      const cell = el("td");
      const show = el("button", "link-button", "Haritada göster");
      show.type = "button";
      show.addEventListener("click", () => {
        state.presetAnswers = new URLSearchParams(item.query ?? "");
        map?.setView(item.point, 17, { animate: !REDUCED_MOTION.matches });
        lookupPoint(...item.point);
      });
      const remove = el("button", "link-button", "Çıkar");
      remove.type = "button";
      remove.addEventListener("click", () => {
        comparisons = comparisons.filter((other) => other.id !== item.id);
        saveComparisons();
        renderComparisons();
      });
      cell.append(show, " · ", remove);
      return cell;
    }),
  );

  $("#compareTable").replaceChildren(...tableRows, actions);
  $("#compareNote").textContent = comparisons.length < COMPARE_LIMIT
    ? "Başka bir parsel seçip hesapladıktan sonra onu da ekleyin."
    : "Yeşil: m² fiyatı daha düşük olan. Yeni eklenen parsel en eskisinin yerine geçer.";
}

renderComparisons();

/* ---------- Bölge analizi (TCMB EVDS) ---------- */

let statsEnabled; // /api/health "stats" alanı: sunucuda EVDS anahtarı yoksa analiz hiç istenmez

async function loadAnalysis(province) {
  statsEnabled ??= await api("/api/health").then((health) => health.stats === true, () => false);
  if (!statsEnabled) return;
  const seq = ++state.analysisSeq;
  $("#analysis").hidden = true;
  try {
    const stats = await api(`/api/stats/${encodeURIComponent(province)}`);
    // Kimlik kontrolü sıra numarasının yanında: yanıt döndüğünde ekrandaki
    // parsel başka bir ile geçmiş olabilir.
    if (seq !== state.analysisSeq || state.parcel?.province !== province) return;
    state.analysisProvince = province;
    renderAnalysis(stats);
  } catch {
    // Bölge analizi ek bilgidir; alınamazsa (anahtar yok, veri yok) kart gizli kalır
  }
}

function renderAnalysis(stats) {
  const rows = [];
  if (stats.unit_price) {
    const { value, period, change_pct } = stats.unit_price;
    rows.push(["Konut m² fiyatı", money.format(value), `${period} · geçen yıla göre ${signedPercent(change_pct)}`]);
  }
  if (stats.price_index) {
    const { region, period, change_pct } = stats.price_index;
    rows.push(["Konut fiyatlarındaki değişim", signedPercent(change_pct), `son 12 ay (${period}) · ${region}`]);
  }
  if (stats.sales) {
    const { last_12_months, period, change_pct } = stats.sales;
    rows.push(["Konut satışı", `${integer.format(last_12_months)} adet`, `son 12 ay (${period}) · önceki yıla göre ${signedPercent(change_pct)}`]);
  }
  if (rows.length === 0) return;

  $("#analysisTitle").textContent = `Bölge analizi · ${stats.province}`;
  $("#analysisStats").replaceChildren(
    ...rows.map(([term, value, detail]) => {
      const row = el("div");
      row.append(el("dt", "", term), el("dd", "", value), el("span", "analysis-detail", detail));
      return row;
    }),
  );
  drawSparkline(stats.price_index?.history ?? []);
  $("#analysis").hidden = false;
}

function drawSparkline(points, svg = $("#analysisChart")) {
  if (points.length < 2) {
    svg.replaceChildren();
    svg.toggleAttribute("hidden", true);
    return;
  }
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const d = points
    .map((point, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * 300).toFixed(1)},${(56 - ((point.value - min) / range) * 52).toFixed(1)}`)
    .join(" ");

  const area = document.createElementNS(SVG_NS, "path");
  area.setAttribute("class", "sparkline-area");
  area.setAttribute("d", `${d} L300,60 L0,60 Z`);
  const line = document.createElementNS(SVG_NS, "path");
  line.setAttribute("class", "sparkline-line");
  line.setAttribute("pathLength", "1");
  line.setAttribute("d", d);

  svg.replaceChildren(area, line);
  svg.setAttribute("aria-label", `Konut fiyat endeksi, ${points[0].period} – ${points.at(-1).period}`);
  svg.toggleAttribute("hidden", false);
}

/* ---------- Emsaller ---------- */

const COMPARABLE_KEY = "degerix-comparables";
const sessionComparables = new Map();

// "2.500.000" ve "2500000" kabul edilir; ondalık ayırıcı virgüldür
function parseAmount(text) {
  const cleaned = text.replace(/[^\d.,]/g, "");
  if (!cleaned) return NaN;
  const lastComma = cleaned.lastIndexOf(",");
  if (lastComma === -1) return Number(cleaned.replace(/\./g, ""));
  return Number(cleaned.slice(0, lastComma).replace(/[.,]/g, "") + "." + cleaned.slice(lastComma + 1));
}

function comparableKey(parcel) {
  return `${parcel.lat.toFixed(5)},${parcel.lng.toFixed(5)}`;
}

function readComparableStore() {
  try {
    return JSON.parse(localStorage.getItem(COMPARABLE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveComparables() {
  if (!state.parcel) return;
  invalidateEstimate();
  const key = comparableKey(state.parcel);
  const comparables = state.comparables.slice();
  sessionComparables.set(key, comparables);
  if (!window.Cerez?.izinli("islevsel")) return;

  const store = readComparableStore();
  if (comparables.length) store[key] = comparables;
  else delete store[key];
  try {
    localStorage.setItem(COMPARABLE_KEY, JSON.stringify(store));
  } catch {
    // depolama kapalıysa emsaller yalnızca bu oturumda geçerli olur
  }
}

function loadComparables(parcel) {
  const key = comparableKey(parcel);
  const stored = sessionComparables.get(key)
    ?? (window.Cerez?.izinli("islevsel") ? readComparableStore()[key] : null);
  state.comparables = Array.isArray(stored) ? stored.slice() : [];
  renderComparables();
}

function renderComparables() {
  $("#comparableList").replaceChildren(
    ...state.comparables.map((comparable, index) => {
      const item = el("li", "comparable");
      const text = el("div", "comparable-text");
      text.append(
        el("b", "", `${money.format(Math.round(comparable.price_tl / comparable.area_m2))}/m²`),
        el("span", "", `${money.format(comparable.price_tl)} · ${integer.format(comparable.area_m2)} m² · ${comparable.kind === "ilan" ? "ilan" : "satış"}`),
      );
      const remove = el("button", "link-button", "Çıkar");
      remove.type = "button";
      remove.addEventListener("click", () => {
        state.comparables.splice(index, 1);
        saveComparables();
        renderComparables();
      });
      item.append(text, remove);
      return item;
    }),
  );
  $("#btnComparableCsv").hidden = state.comparables.length === 0;
  if (state.comparables.length === 0) {
    $("#comparableSummary").hidden = true;
    $("#comparableWarning").hidden = true;
  }
}

function renderComparableSummary(summary) {
  const box = $("#comparableSummary");
  box.hidden = !summary;
  // Backend'in kendi eşiği: dağılım ortancanın %50'sini geçerse aralık genişletilir
  const warning = $("#comparableWarning");
  warning.hidden = !(summary && summary.count > 1 && summary.spread_pct > 50);
  if (!warning.hidden) {
    warning.textContent =
      "Emsalleriniz birbirini tutmuyor: en düşük ile en yüksek m² fiyatı arasındaki fark, " +
      `ortancanın %${upToOneDecimal.format(summary.spread_pct)} kadarı. ` +
      "Yanlış girilmiş tek bir fiyat ya da alan sonucu belirgin biçimde saptırır; listeyi kontrol edin.";
  }
  if (!summary) return;
  box.textContent =
    `${summary.count} emsalin ortancası ${money.format(summary.market_unit_price)}/m² · ` +
    `modelin değeri ${money.format(summary.model_unit_price)}/m² · ` +
    `sonuç %${Math.round(summary.weight * 100)} ağırlıkla emsallere göre düzeltildi`;
}

$("#comparableForm").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!state.parcel) return;
  const price = parseAmount($("#cmpPrice").value);
  const area = parseAmount($("#cmpArea").value);
  if (!(price > 0) || !(area > 0)) {
    showAlert("Emsal için geçerli bir fiyat ve alan girin.");
    return;
  }
  if (state.comparables.length >= 10) {
    showAlert("En fazla 10 emsal eklenebilir.");
    return;
  }
  state.comparables.push({ price_tl: price, area_m2: area, kind: $("#cmpKind").value });
  saveComparables();
  renderComparables();
  $("#cmpPrice").value = "";
  $("#cmpArea").value = "";
  hideAlert();
});

// Kalibrasyon betiğinin beklediği sütunlarla dışa aktarır
$("#btnComparableCsv").addEventListener("click", () => {
  const parcel = state.parcel;
  if (!parcel || state.comparables.length === 0) return;
  const header = "il,ilce,mahalle,lat,lng,alan_m2,imar,deger_tl,deger_turu,not";
  const rows = state.comparables.map((comparable) => [
    parcel.province, parcel.district, parcel.neighborhood || "", parcel.lat, parcel.lng,
    comparable.area_m2, $("#selUsage").value, comparable.price_tl, comparable.kind,
    `${parcel.ada || ""} ada ${parcel.parsel || ""} parsel yakını`,
  ].join(","));
  const blob = new Blob(["﻿" + [header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
  const link = el("a");
  link.href = URL.createObjectURL(blob);
  link.download = `degerix-emsaller-${parcel.ada || "parsel"}-${parcel.parsel || ""}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
});

/* ---------- Paylaşım ---------- */

// Bağlantı parseli ve yanıtları taşır. Değerleme kullanıcı isteğiyle başlar.
function updateShareUrl(includeAnswers = false) {
  const [lat, lng] = state.sharePoint;
  const params = new URLSearchParams({ lat: lat.toFixed(6), lng: lng.toFixed(6) });
  const parcel = state.parcel;
  if (parcel.neighborhood_id && parcel.ada != null && parcel.parsel) {
    params.set("mahalle", parcel.neighborhood_id);
    params.set("ada", parcel.ada);
    params.set("parsel", parcel.parsel);
  }
  if (includeAnswers) {
    for (const [key, value] of answerParams()) {
      if (value) params.set(key, value);
    }
  }
  const url = new URL(location.href);
  url.search = params.toString();
  url.hash = "";
  history.replaceState(null, "", url);
}

$("#btnShare").addEventListener("click", async () => {
  const button = $("#btnShare");
  try {
    await navigator.clipboard.writeText(location.href);
    button.textContent = "Bağlantı kopyalandı";
  } catch {
    button.textContent = "Kopyalanamadı";
  }
  setTimeout(() => (button.textContent = "Bağlantıyı kopyala"), 2000);
});

/* ---------- Sekmeler ---------- */

document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => selectTab(tab.dataset.tab)));

function selectTab(name) {
  if (!map) name = "number";
  document.querySelectorAll(".tab").forEach((tab) => {
    const active = tab.dataset.tab === name;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
    // Gezinen tabindex: role="tablist" içinde Tab bütün sekmelere tek tek
    // uğramaz, yalnızca seçili olana gelir; sekmeler arasında ok tuşlarıyla
    // gezilir. Üçü de tabindex=0 iken klavye kullanıcısı içeriğe varmak için
    // üç durak fazladan geçiyordu.
    tab.tabIndex = active ? 0 : -1;
  });
  $("#tab-explore").hidden = name !== "explore";
  document.dispatchEvent(new CustomEvent("map-tab", { detail: name }));
  $("#tab-map").hidden = name !== "map";
  $("#tab-number").hidden = name !== "number";
  if (name === "number") {
    if (MOBILE.matches) setMobileMap(false);
    loadProvinces();
  } else if (MOBILE.matches) {
    setMobileMap(true);
  }
}

/* Sekmelerde ok tuşları: WAI-ARIA tablist davranışı. Ok tuşu hem seçer hem
   odaklar, Home/End uçlara gider, liste başa sarar. */
(function sekmeOklari() {
  const sekmeler = Array.from(document.querySelectorAll(".tab"));
  if (sekmeler.length === 0) return;
  for (const sekme of sekmeler) {
    sekme.addEventListener("keydown", (olay) => {
      const yon = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[olay.key];
      let hedef = null;
      if (yon) {
        const simdi = sekmeler.indexOf(sekme);
        hedef = sekmeler[(simdi + yon + sekmeler.length) % sekmeler.length];
      } else if (olay.key === "Home") {
        hedef = sekmeler[0];
      } else if (olay.key === "End") {
        hedef = sekmeler[sekmeler.length - 1];
      }
      if (!hedef) return;
      olay.preventDefault();
      selectTab(hedef.dataset.tab);
      hedef.focus();
    });
  }
})();

// Adres çubuğundaki bağlantı → sekme adı; tanınmayan hash için null
function tabFromHash() {
  if (location.hash === "#ada-parsel") return "number";
  if (location.hash === "#turkiye") return "explore";
  if (location.hash === "#harita") return "map";
  // Hash yoksa varsayılan sekme. Bu satır olmadan geri tuşu çalışmıyordu:
  // #turkiye'den hash'siz adrese dönünce hashchange tetikleniyor, null
  // dönüyor, selectTab atlanıyor ve kullanıcı geldiği sekmede kalıyordu.
  if (!location.hash) return "map";
  return null;
}

window.addEventListener("hashchange", () => {
  const name = tabFromHash();
  if (name) selectTab(name);
});

/* ---------- Ada / parsel formu ---------- */

function resetSelect(select, placeholder) {
  select.replaceChildren(new Option(placeholder, ""));
  select.disabled = true;
}

function fillSelect(select, items, placeholder) {
  select.replaceChildren(new Option(placeholder, ""), ...items.map((item) => new Option(item.name, item.id)));
  select.disabled = items.length === 0;
}

async function loadInto(select, url, placeholder, isCurrent) {
  resetSelect(select, "Yükleniyor…");
  try {
    const items = await api(url);
    if (isCurrent()) fillSelect(select, items, placeholder);
  } catch (error) {
    if (!isCurrent()) return;
    resetSelect(select, "Yüklenemedi");
    showAlert(error.message);
  }
}

let provincesRequested = false;
async function loadProvinces() {
  if (provincesRequested) return;
  provincesRequested = true;
  $("#retryProvinces").hidden = true;
  await loadInto($("#selProvince"), "/api/provinces", "İl seçin", () => true);
  if ($("#selProvince").disabled) {
    provincesRequested = false;
    $("#retryProvinces").hidden = false;
  }
}

$("#retryProvinces").addEventListener("click", () => {
  hideAlert();
  loadProvinces();
});

$("#selProvince").addEventListener("change", () => {
  const id = $("#selProvince").value;
  resetSelect($("#selNeighborhood"), "Önce ilçe seçin");
  if (!id) return resetSelect($("#selDistrict"), "Önce il seçin");
  loadInto($("#selDistrict"), `/api/provinces/${id}/districts`, "İlçe seçin", () => $("#selProvince").value === id);
});

$("#selDistrict").addEventListener("change", () => {
  const id = $("#selDistrict").value;
  if (!id) return resetSelect($("#selNeighborhood"), "Önce ilçe seçin");
  loadInto($("#selNeighborhood"), `/api/districts/${id}/neighborhoods`, "Mahalle seçin", () => $("#selDistrict").value === id);
});

$("#numberForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const neighborhood = $("#selNeighborhood").value;
  const ada = $("#inpAda").value.trim();
  const parsel = $("#inpParsel").value.trim();
  if (!neighborhood || !/^\d+$/.test(ada) || !/^\d+$/.test(parsel)) {
    showAlert("Mahalleyi seçip ada ve parsel numarasını rakamla girin.");
    return;
  }
  lookup(`/api/parcels/${neighborhood}/${ada}/${parsel}`, { fit: true });
});

/* ---------- Yer arama ---------- */

const searchInput = $("#searchInput");
const searchStatus = $("#workspaceSearchStatus");

function searchButtons() {
  const results = $("#searchResults");
  return results.hidden ? [] : [...results.querySelectorAll("button")];
}

searchInput.addEventListener("input", hideResults);
$("#workspaceSearch").addEventListener("submit", (event) => {
  event.preventDefault();
  const query = searchInput.value.trim();
  if (query.length >= 3) runSearch(query);
  else renderResults([], "En az üç karakter girin.");
});

searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideResults();
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const buttons = searchButtons();
    const button = event.key === "ArrowDown" ? buttons[0] : buttons.at(-1);
    if (button) {
      event.preventDefault();
      button.focus();
    }
  }
});

$("#searchResults").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    hideResults();
    searchInput.focus();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const buttons = searchButtons();
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    const next = buttons[index + (event.key === "ArrowDown" ? 1 : -1)];
    (next ?? searchInput).focus();
  }
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".search")) hideResults();
});

async function runSearch(query) {
  hideResults();
  const seq = ++state.searchSeq;
  searchStatus.textContent = "Yerler aranıyor…";
  try {
    const places = await api(`/api/search?q=${encodeURIComponent(query)}`);
    if (seq === state.searchSeq) renderResults(places);
  } catch (error) {
    if (seq === state.searchSeq) renderResults([], error.message);
  }
}

function renderResults(places, message) {
  const list = $("#searchResults");
  searchStatus.textContent = places.length ? places.length + " yer bulundu." : message || "Sonuç bulunamadı.";
  if (places.length === 0) {
    list.replaceChildren(el("li", "search-empty", message || "Sonuç bulunamadı"));
  } else {
    list.replaceChildren(
      ...places.map((place) => {
        const item = el("li");
        const button = el("button", "", place.name);
        button.type = "button";
        button.addEventListener("click", (event) => goTo(place, event.detail === 0));
        item.append(button);
        return item;
      }),
    );
  }
  list.hidden = false;
}

function hideResults() {
  state.searchSeq++;
  $("#searchResults").hidden = true;
  searchStatus.textContent = "";
}

function goTo(place, returnFocus = false) {
  hideResults();
  searchInput.value = place.name.split(",")[0];
  if (returnFocus) searchInput.focus({ preventScroll: true });
  if (REDUCED_MOTION.matches) map.setView([place.lat, place.lng], 17, { animate: false });
  else map.flyTo([place.lat, place.lng], 17, { duration: 1.2 });
  setMapStatus("Şimdi arsanın üzerine tıklayın", "info");
}

/* ---------- Telefon: konum ve haritaya dönüş ---------- */

$("#btnLocate").addEventListener("click", () => {
  if (!("geolocation" in navigator) || !window.isSecureContext) {
    showAlert("Konumunuzu kullanmak için güvenli (https) bağlantı ve konum desteği olan bir tarayıcı gerekir.");
    return;
  }
  setMapStatus("Konumunuz alınıyor…");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const point = [coords.latitude, coords.longitude];
      if (!TURKEY.contains(point)) {
        setMapStatus("Konumunuz Türkiye dışında görünüyor.", "error");
        return;
      }
      map.setView(point, 18);
      lookupPoint(...point);
    },
    (error) => {
      const message = error.code === error.PERMISSION_DENIED ? "Konum izni verilmedi." : "Konumunuz alınamadı, haritadan seçin.";
      setMapStatus(message, "error");
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
  );
});

const mobileMapButton = $("#mobileMapMode");

function setMobileMap(expanded) {
  if (!map) return;
  document.documentElement.classList.toggle("mobile-map-collapsed", !expanded);
  $("#mapWorkspace").inert = !expanded;
  mobileMapButton.setAttribute("aria-expanded", String(expanded));
  mobileMapButton.textContent = expanded ? "Haritayı gizle" : "Haritayı göster";
  if (expanded) requestAnimationFrame(() => map.invalidateSize({ animate: false }));
}

MOBILE.addEventListener("change", () => setMobileMap(true));
mobileMapButton.addEventListener("click", () => {
  setMobileMap(mobileMapButton.getAttribute("aria-expanded") !== "true");
});
$("#btnBackToMap").addEventListener("click", () => {
  setMobileMap(true);
  mobileMapButton.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: REDUCED_MOTION.matches ? "auto" : "smooth" });
});

/* ---------- Başlangıç ---------- */

async function init() {
  if (!map || tabFromHash() === "number") selectTab("number");

  try {
    const usages = await api("/api/usages");
    $("#selUsage").replaceChildren(new Option("Kullanım türü seçin", ""), ...usages.map((usage) => new Option(usage.label, usage.key)));
    state.zonedUsages = new Set(usages.filter((usage) => usage.zoned).map((usage) => usage.key));
  } catch (error) {
    showAlert(error.message);
  }

  const params = new URLSearchParams(location.search);
  const parcelKey = ["mahalle", "ada", "parsel"].map(name => params.get(name) || "");
  if (parcelKey.every(part => /^\d{1,7}$/.test(part))) {
    state.presetAnswers = params;
    lookup("/api/parcels/" + parcelKey.join("/"), { fit: true });
    return;
  }

  const lat = Number.parseFloat(params.get("lat"));
  const lng = Number.parseFloat(params.get("lng"));
  if (map && Number.isFinite(lat) && Number.isFinite(lng) && TURKEY.contains([lat, lng])) {
    map.setView([lat, lng], 17);
    if (params.get("konum") === "1") {
      selectTab("map");
      const place = (params.get("yer") ?? "").trim().slice(0, 120);
      searchInput.value = place;
      $("#mapLocation").textContent = place || "Seçilen konum";
      return;
    }
    // Eski konum bağlantıları doğrudan koordinattaki parseli açar.
    state.presetAnswers = params;
    lookupPoint(lat, lng);
  }
}

init();
