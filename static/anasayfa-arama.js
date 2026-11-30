"use strict";

(() => {
  const modes = document.querySelector("#homeSearchModes");
  const parcelMode = document.querySelector("#homeParcelMode");
  const placeMode = document.querySelector("#homePlaceMode");
  const parcelPanel = document.querySelector("#homeParcelPanel");
  const placePanel = document.querySelector("#homePlacePanel");
  const form = document.querySelector("#homePlaceForm");
  const input = document.querySelector("#homePlaceInput");
  const status = document.querySelector("#homePlaceStatus");
  const results = document.querySelector("#homePlaceResults");
  let timer;
  let request;

  function clearSearch() {
    clearTimeout(timer);
    request?.abort();
    results.hidden = true;
    results.replaceChildren();
    status.textContent = "";
  }

  function setMode(showPlaces) {
    placeMode.setAttribute("aria-pressed", String(showPlaces));
    parcelMode.setAttribute("aria-pressed", String(!showPlaces));
    placePanel.hidden = !showPlaces;
    parcelPanel.hidden = showPlaces;
    if (!showPlaces) clearSearch();
  }

  parcelMode.addEventListener("click", () => setMode(false));
  placeMode.addEventListener("click", () => setMode(true));
  modes.hidden = false;

  function resultLink(place) {
    const link = document.createElement("a");
    const params = new URLSearchParams({
      lat: place.lat,
      lng: place.lng,
      konum: "1",
      yer: place.name.slice(0, 120),
    });
    link.href = "harita.html?" + params + "#harita";
    link.textContent = place.name;
    const row = document.createElement("li");
    row.append(link);
    return row;
  }

  async function searchPlaces(query) {
    clearSearch();
    const controller = new AbortController();
    request = controller;
    status.textContent = "Yerler aranıyor…";
    try {
      const response = await fetch("/api/search?" + new URLSearchParams({ q: query }), {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Arama tamamlanamadı");
      const places = await response.json();
      if (controller.signal.aborted) return;
      results.replaceChildren(...places.map(resultLink));
      results.hidden = places.length === 0;
      status.textContent = places.length ? places.length + " yer bulundu." : "Yer bulunamadı. Başka bir ad deneyin.";
    } catch {
      if (!controller.signal.aborted) status.textContent = "Yerler alınamadı. Yeniden arayın veya haritadan seçin.";
    }
  }

  input.addEventListener("input", () => {
    clearSearch();
    const query = input.value.trim();
    if (query.length >= 3) timer = setTimeout(() => searchPlaces(query), 380);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const query = input.value.trim();
    if (query.length >= 3) searchPlaces(query);
    else status.textContent = "En az üç karakter girin.";
  });
  placePanel.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    clearSearch();
    input.focus();
  });
})();
