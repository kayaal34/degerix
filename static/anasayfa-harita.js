"use strict";

(() => {
  const mapElement = document.querySelector("#anaHarita");
  const mapScene = document.querySelector(".hero-map-sahne");
  const list = document.querySelector("#heroMapListe");
  const mapButton = document.querySelector("#gorunumHarita");
  const listButton = document.querySelector("#gorunumListe");
  const picker = document.querySelector("#heroMapProvince");
  const caption = document.querySelector("#haritaAlt");
  const legend = document.querySelector("#heroMapLegend");
  const amounts = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
  const thresholds = [25000, 35000, 50000, 75000, Infinity];
  const colors = thresholds.map((_, i) => `var(--il-${i + 1})`);
  const provinceUrl = (province) => "harita.html?" + new URLSearchParams({ il: province }) + "#turkiye";
  let map;

  async function getJson(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout?.(10000) });
    if (!response.ok) throw new Error("Veri alınamadı");
    return response.json();
  }

  function message(text) {
    const p = document.createElement("p");
    p.className = "harita-hata";
    p.textContent = text;
    mapElement.replaceChildren(p);
  }

  function showView(showMap) {
    mapScene.hidden = !showMap;
    list.hidden = showMap;
    mapButton.setAttribute("aria-pressed", String(showMap));
    listButton.setAttribute("aria-pressed", String(!showMap));
    if (showMap && map) requestAnimationFrame(() => map.invalidateSize());
  }

  function renderPrices(prices) {
    const rows = Object.entries(prices.iller)
      .filter(([, price]) => Number.isFinite(price) && price > 0)
      .sort((a, b) => b[1] - a[1]);
    const estimated = new Set(prices.tahmin_edilen || []);
    if (!rows.length) throw new Error("Konut fiyatı bulunamadı");

    document.querySelector("#heroMapListeGovde").replaceChildren(...rows.map(([province, price]) => {
      const row = document.createElement("tr");
      const header = document.createElement("th");
      header.scope = "row";
      const link = document.createElement("a");
      link.href = provinceUrl(province);
      link.textContent = province;
      header.append(link);
      const amount = document.createElement("td");
      amount.textContent = amounts.format(price) + " TL" + (estimated.has(province) ? " · Tahmini" : "");
      row.append(header, amount);
      return row;
    }));

    const names = Object.keys(prices.iller).sort((a, b) => a.localeCompare(b, "tr"));
    picker.replaceChildren(new Option("İl seçin", ""), ...names.map(name => new Option(name, name)));
    document.querySelector("#heroMapPicker").hidden = false;
    return estimated;
  }

  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";
      const timeout = setTimeout(() => {
        script.remove();
        reject(new Error("Harita kütüphanesi zaman aşımı"));
      }, 8000);
      script.onload = () => {
        clearTimeout(timeout);
        if (window.L) resolve(window.L);
        else reject(new Error("Harita kütüphanesi alınamadı"));
      };
      script.onerror = () => {
        clearTimeout(timeout);
        reject(new Error("Harita kütüphanesi alınamadı"));
      };
      document.head.append(script);
    });
  }

  function drawMap(L, geometry, prices, estimated) {
    // Kurulum liste görünümünde tamamlanırsa ilk ölçüm görünürken yapılır.
    mapElement.replaceChildren();
    map = L.map(mapElement, {
      attributionControl: false,
      scrollWheelZoom: false,
      zoomControl: false,
      zoomSnap: 0.25,
    });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    const layer = L.geoJSON(geometry, {
      style(feature) {
        const name = feature.properties.text;
        const price = prices.iller[name];
        const fill = price ? colors[thresholds.findIndex(max => price <= max)] : "var(--il-0)";
        return {
          fillColor: fill,
          fillOpacity: 1,
          color: estimated.has(name) ? "var(--atlas-estimated-outline)" : "var(--il-cizgi)",
          dashArray: estimated.has(name) ? "3 3" : null,
          weight: 1,
        };
      },
      onEachFeature(feature, shape) {
        const name = feature.properties.text;
        const price = prices.iller[name];
        const label = document.createElement("span");
        const title = document.createElement("b");
        title.textContent = name;
        label.append(title, document.createElement("br"), price ? amounts.format(price) + " TL/m²" : "Veri yok");
        if (estimated.has(name)) label.append(document.createElement("br"), "Komşu illerden tahmin");
        shape.bindTooltip(label, { sticky: true, className: "il-ipucu" });
        shape.on({
          mouseover: () => shape.setStyle({ weight: 2.5, color: "var(--accent-bright)" }),
          mouseout: () => layer.resetStyle(shape),
          click: () => { location.href = provinceUrl(name); },
        });
      },
    }).addTo(map);

    const bounds = layer.getBounds();
    let width = 0;
    let height = 0;
    function fitMap() {
      if (!mapElement.clientWidth || !mapElement.clientHeight) return;
      if (width === mapElement.clientWidth && height === mapElement.clientHeight) {
        map.invalidateSize();
        return;
      }
      width = mapElement.clientWidth;
      height = mapElement.clientHeight;
      map.invalidateSize();
      map.setMinZoom(0);
      map.fitBounds(bounds, { padding: [12, 12], animate: false });
      map.setMinZoom(map.getZoom());
      map.setMaxBounds(bounds.pad(0.35));
    }
    fitMap();
    if ("ResizeObserver" in window) new ResizeObserver(fitMap).observe(mapElement);
    else window.addEventListener("resize", fitMap);
    mapButton.disabled = false;
    mapButton.addEventListener("click", () => requestAnimationFrame(fitMap));
    legend.children[1].style.background = "linear-gradient(90deg, " + colors.map((color, i) =>
      color + " " + (i * 20) + "% " + ((i + 1) * 20) + "%").join(", ") + ")";
    legend.hidden = false;
    legend.querySelector("[data-estimated]").hidden = estimated.size === 0;
  }

  async function start() {
    let prices;
    let estimated;
    try {
      prices = await getJson("/api/housing-prices");
      estimated = renderPrices(prices);
    } catch {
      message("Konut fiyatları şu anda alınamadı. Bölge keşfi bağlantısından devam edebilirsiniz.");
      caption.textContent = "Fiyat verisi şu anda kullanılamıyor.";
      return;
    }

    const period = prices.donem?.replace(/^(\d{4})-Q([1-4])$/, "$1 $2. çeyrek");
    const source = period ? "Merkez Bankası · " + period : "Kaynak Merkez Bankası";
    caption.textContent = source;
    mapButton.disabled = true;
    mapButton.parentElement.hidden = false;
    mapButton.addEventListener("click", () => showView(true));
    listButton.addEventListener("click", () => showView(false));
    picker.form.addEventListener("submit", event => {
      event.preventDefault();
      if (picker.value) location.href = provinceUrl(picker.value);
    });

    try {
      const [geometry, L] = await Promise.all([getJson("iller.geojson"), loadLeaflet()]);
      drawMap(L, geometry, prices, estimated);
      if (geometry.features.some(feature => !feature.geometry)) {
        caption.textContent = source + " · Sınırı eksik iller listede yer alır.";
      }
    } catch {
      if (map) {
        map.remove();
        map = undefined;
      }
      message("Harita önizlemesi yüklenemedi. İl fiyatlarını listeden inceleyebilirsiniz.");
      caption.textContent = source + " · Harita önizlemesi yüklenemedi.";
      showView(false);
    }
  }

  start();
})();
