"use strict";

(() => {
  const form = document.querySelector("#parcelQuick");
  const province = document.querySelector("#quickProvince");
  const district = document.querySelector("#quickDistrict");
  const neighborhood = document.querySelector("#quickNeighborhood");
  const submit = document.querySelector("#quickSubmit");
  const status = document.querySelector("#quickStatus");
  const block = document.querySelector("#quickBlock");
  const parcel = document.querySelector("#quickParcel");
  const meter = document.querySelector("#quickMeter");
  const retry = document.querySelector("#quickRetry");
  const sort = new Intl.Collator("tr");
  let pending;
  let lastLoad;

  const fields = [province, district, neighborhood, block, parcel];

  function durumuGuncelle() {
    let complete = 0;
    let firstEmpty = true;
    for (const field of fields) {
      const ready = !field.disabled && field.validity.valid && field.value !== "";
      if (ready) complete++;
      const next = firstEmpty && !ready && !field.disabled;
      if (!ready) firstEmpty = false;
      field.closest("label").dataset.durum = ready ? "tamam" : next ? "siradaki" : field.disabled ? "bekliyor" : "hazir";
    }
    meter.style.width = (100 * complete / fields.length) + "%";
    submit.disabled = complete !== fields.length;
  }

  function reset(select, label) {
    select.replaceChildren(new Option(label, ""));
    select.disabled = true;
    durumuGuncelle();
  }

  async function load(select, url, label) {
    pending?.abort();
    lastLoad = () => load(select, url, label);
    retry.hidden = true;
    const request = new AbortController();
    pending = request;
    reset(select, "Yükleniyor…");
    status.textContent = "";
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; request.abort(); }, 10000);
    try {
      const response = await fetch(url, { signal: request.signal });
      if (!response.ok) throw new Error("Sorgu tamamlanamadı.");
      const places = await response.json();
      if (request.signal.aborted) return;
      places.sort((a, b) => sort.compare(a.name, b.name));
      if (places.length === 0) {
        reset(select, "Kayıt bulunamadı");
        status.textContent = "Bu seçim için idari kayıt bulunamadı.";
        return;
      }
      select.replaceChildren(new Option(label, ""), ...places.map(place => new Option(place.name, place.id)));
      select.disabled = false;
      durumuGuncelle();
    } catch {
      if (request.signal.aborted && (!timedOut || pending !== request)) return;
      reset(select, "Liste alınamadı");
      status.textContent = "TKGM listesi yüklenemedi. Listeyi yeniden yükleyebilir veya haritadan seçebilirsiniz.";
      retry.hidden = false;
    } finally {
      clearTimeout(timeout);
    }
  }

  reset(district, "Önce il seçin");
  reset(neighborhood, "Önce ilçe seçin");
  form.hidden = false;
  load(province, "/api/provinces", "İl seçin");

  retry.addEventListener("click", () => lastLoad?.());

  province.addEventListener("change", () => {
    pending?.abort();
    status.textContent = "";
    retry.hidden = true;
    reset(district, "Önce il seçin");
    reset(neighborhood, "Önce ilçe seçin");
    if (province.value) load(district, "/api/provinces/" + province.value + "/districts", "İlçe seçin");
  });

  district.addEventListener("change", () => {
    pending?.abort();
    status.textContent = "";
    retry.hidden = true;
    reset(neighborhood, "Önce ilçe seçin");
    if (district.value) load(neighborhood, "/api/districts/" + district.value + "/neighborhoods", "Köy veya mahalle seçin");
  });

  neighborhood.addEventListener("change", durumuGuncelle);
  block.addEventListener("input", durumuGuncelle);
  parcel.addEventListener("input", durumuGuncelle);
  durumuGuncelle();
})();
