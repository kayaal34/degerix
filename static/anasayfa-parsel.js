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
  const adim = document.querySelector("#quickAdim");
  const cubuk = document.querySelector("#quickCubuk");
  const sort = new Intl.Collator("tr");
  let pending;

  /* Alanların durumu ve ilerleme.
   *
   * Form zincirleme: il seçilmeden ilçe gelmiyor. Beş alanın üçü baştan
   * devre dışı duruyordu ve bu "bozuk" gibi okunuyordu. Üç durum var:
   *   bekliyor — sırası gelmedi, sessiz dursun
   *   hazir    — şimdi doldurulabilir
   *   tamam    — dolduruldu, yanında onay işareti
   * Çubuk ve sayaç aynı kaynaktan besleniyor, ayrı düşemezler.
   */
  const ALANLAR = [
    [province, () => Boolean(province.value)],
    [district, () => Boolean(district.value)],
    [neighborhood, () => Boolean(neighborhood.value)],
    [block, () => block.value.trim() !== ""],
    [parcel, () => parcel.value.trim() !== ""],
  ];

  function durumuGuncelle() {
    let dolu = 0;
    let ilkBos = -1;
    ALANLAR.forEach(([alan, doluMu], i) => {
      const etiket = alan.closest("label");
      if (!etiket) return;
      if (doluMu()) {
        dolu += 1;
        etiket.dataset.durum = "tamam";
      } else {
        if (ilkBos === -1) ilkBos = i;
        // Devre dışı bir seçici henüz sırası gelmemiş demektir
        etiket.dataset.durum = alan.disabled ? "bekliyor" : "hazir";
      }
    });
    if (ilkBos !== -1) {
      const etiket = ALANLAR[ilkBos][0].closest("label");
      if (etiket && etiket.dataset.durum !== "bekliyor") etiket.dataset.durum = "hazir";
    }
    if (adim) adim.textContent = `${dolu} / ${ALANLAR.length}`;
    if (cubuk) cubuk.style.width = `${(dolu / ALANLAR.length) * 100}%`;
    // Düğme gerçekten hazır olduğunda açılsın. Eskiden yalnız mahalleye
    // bakıyordu: ada ve parsel boşken de basılabilir görünüyordu.
    submit.disabled = dolu < ALANLAR.length;
  }

  function reset(select, label) {
    select.replaceChildren(new Option(label, ""));
    select.disabled = true;
    durumuGuncelle();
  }

  async function load(select, url, label) {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    reset(select, "Yükleniyor…");
    status.textContent = "";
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
      if (request.signal.aborted) return;
      reset(select, "Liste alınamadı");
      status.textContent = "TKGM listesi yüklenemedi. Önceki seçimi değiştirin veya Haritadan seç bağlantısını kullanın.";
    }
  }

  reset(district, "Önce il seçin");
  reset(neighborhood, "Önce ilçe seçin");
  form.hidden = false;
  load(province, "/api/provinces", "İl seçin");

  province.addEventListener("change", () => {
    pending?.abort();
    status.textContent = "";
    submit.disabled = true;
    reset(district, "Önce il seçin");
    reset(neighborhood, "Önce ilçe seçin");
    durumuGuncelle();
    if (province.value) load(district, "/api/provinces/" + province.value + "/districts", "İlçe seçin");
  });

  district.addEventListener("change", () => {
    pending?.abort();
    status.textContent = "";
    submit.disabled = true;
    reset(neighborhood, "Önce ilçe seçin");
    durumuGuncelle();
    if (district.value) load(neighborhood, "/api/districts/" + district.value + "/neighborhoods", "Köy veya mahalle seçin");
  });

  neighborhood.addEventListener("change", durumuGuncelle);
  block.addEventListener("input", durumuGuncelle);
  parcel.addEventListener("input", durumuGuncelle);
  durumuGuncelle();
})();
