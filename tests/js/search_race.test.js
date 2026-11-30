// "Bursa" yazılıp hemen ardından "Balıkesir" yazılınca, Bursa'nın yanıtı 450 ms'lik
// bekleme içinde dönerse sonuç listesi açılmamalı. static/app.js'e dokunmadan, yer
// arama bölümünü kaynaktan kesip en küçük sahte DOM ile vm içinde çalıştırır.
// Çalıştırma: node tests/js/search_race.test.js  (bağımlılık yok)
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../static/app.js"), "utf8");
const start = source.indexOf("/* ---------- Yer arama ---------- */");
const end = source.indexOf("function goTo(");
assert.ok(start > 0 && end > start, "app.js içinde yer arama bölümü bulunamadı");
const section = source.slice(start, end);

function makeEnv() {
  const listeners = {};
  const nodes = {};
  const node = (name) => (nodes[name] ??= {
    name, value: "", hidden: true, children: [],
    addEventListener(type, fn) { (listeners[name + ":" + type] ??= []).push(fn); },
    replaceChildren(...kids) { this.children = kids; },
    closest() { return null; },
  });
  nodes["#searchResults"] = { ...node("#searchResults"), querySelectorAll() { return this.children.flatMap(item => item.children); } };
  const selected = [];
  const timers = [];
  const pending = []; // uçuştaki api() çağrıları
  const ctx = {
    console,
    state: { searchSeq: 0 },
    $: (selector) => node(selector),
    el: (tag, cls, text) => ({ tag, cls, text, children: [], append(child) { this.children.push(child); }, addEventListener() {} }),
    goTo: place => selected.push(place),
    api: (url) => new Promise((resolve, reject) => pending.push({ url, resolve, reject })),
    document: { addEventListener() {} },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
  };
  vm.createContext(ctx);
  vm.runInContext(section, ctx);
  return {
    results: node("#searchResults"),
    type(text) {
      node("#searchInput").value = text;
      (listeners["#searchInput:input"] || []).forEach((fn) => fn({}));
    },
    key(k) { (listeners["#searchInput:keydown"] || []).forEach((fn) => fn({ key: k, preventDefault() {} })); },
    fireTimers() { timers.splice(0).forEach((t) => t.fn && t.fn()); },
    pending,
    selected,
  };
}
// Ana sayfa yer sonucu haritayı merkezler. Eski paylaşım bağlantıları
// koordinattaki parseli veya varsa tam TKGM kaydını açmaya devam eder.
async function openMap(search) {
  const calls = [];
  const mapLabel = { textContent: "" };
  const searchInput = { value: "" };
  const config = {
    URLSearchParams,
    location: { search },
    state: {},
    searchInput,
    Option: class {},
    $: selector => selector === "#mapLocation" ? mapLabel : { replaceChildren() {} },
    api: async () => [],
    showAlert: message => { throw Error(message); },
    tabFromHash: () => "map",
    selectTab() {},
    TURKEY: { contains: ([lat, lng]) => lat >= 36 && lat <= 42 && lng >= 26 && lng <= 45 },
    map: { setView: (point, zoom) => calls.push(["map", ...point, zoom]) },
    lookup: url => calls.push(["parcel", url]),
    lookupPoint: (lat, lng) => calls.push(["point", lat, lng]),
  };
  const init = source.slice(source.indexOf("async function init()"), source.lastIndexOf("init();"));
  await vm.runInNewContext(init + "\ninit();", config);
  return { calls, label: mapLabel.textContent, input: searchInput.value };
}

const tick = () => new Promise((r) => setImmediate(r));

(async () => {
  // 1) Asıl senaryo: Bursa uçuşta, kullanıcı Balıkesir yazdı, Bursa yanıtı bekleme içinde döner.
  {
    const env = makeEnv();
    env.type("Bursa");
    env.fireTimers();
    assert.equal(env.pending.length, 1, "Bursa isteği çıkmalı");
    env.type("Balıkesir"); // henüz yeni istek yok: 450 ms bekleme sürüyor
    env.pending[0].resolve([{ name: "Bursa, Türkiye" }]);
    await tick();
    assert.equal(env.results.hidden, true, "Bursa'nın geç yanıtı listeyi açmamalı");
  }
  // 2) Kontrol: Balıkesir'in kendi yanıtı listeyi açar (test yanlış-olumlu değil).
  {
    const env = makeEnv();
    env.type("Bursa");
    env.fireTimers();
    env.type("Balıkesir");
    env.fireTimers();
    assert.equal(env.pending.length, 2);
    env.pending[0].resolve([{ name: "Bursa, Türkiye" }]);
    await tick();
    assert.equal(env.results.hidden, true);
    env.pending[1].resolve([{ name: "Balıkesir, Türkiye" }]);
    await tick();
    assert.equal(env.results.hidden, false, "güncel sorgunun yanıtı listeyi açmalı");
  }
  // 3) Escape ile kapatılan liste, uçuştaki yanıtla geri açılmamalı.
  {
    const env = makeEnv();
    env.type("Bursa");
    env.fireTimers();
    env.key("Escape");
    env.pending[0].resolve([{ name: "Bursa, Türkiye" }]);
    await tick();
    assert.equal(env.results.hidden, true, "Escape sonrası geç yanıt listeyi açmamalı");
  }
  {
    const env = makeEnv();
    env.type("Bursa");
    env.fireTimers();
    env.pending[0].resolve([{ name: "Bursa, Türkiye" }]);
    await tick();
    assert.equal(env.results.hidden, false);
    env.type("Balıkesir");
    env.key("Enter");
    env.fireTimers();
    assert.equal(env.results.hidden, true);
    assert.equal(env.pending.length, 2, "Enter aynı sorgunun zamanlayıcısını iptal etmeli");
    assert.match(env.pending[1].url, /Bal%C4%B1kesir/);
    assert.equal(env.selected.length, 0, "Önceki sorgunun sonucu seçilmemeli");
  }
  {
    const env = makeEnv();
    env.type("Bursa");
    env.key("Escape");
    env.fireTimers();
    assert.equal(env.pending.length, 0, "Escape bekleyen aramayı iptal etmeli");
  }
  const fromHome = await openMap("?lat=40&lng=29&konum=1&yer=Mudanya%2C+Bursa");
  assert.deepEqual(fromHome.calls, [["map", 40, 29, 17]]);
  assert.equal(fromHome.label, "Mudanya, Bursa");
  assert.equal(fromHome.input, "Mudanya, Bursa");
  const oldPoint = await openMap("?lat=40&lng=29");
  assert.deepEqual(oldPoint.calls, [["map", 40, 29, 17], ["point", 40, 29]]);
  const exact = await openMap("?mahalle=39428&ada=0&parsel=17");
  assert.deepEqual(exact.calls, [["parcel", "/api/parcels/39428/0/17"]]);
  console.log("search_race: 5 arama yarışı ve 3 harita bağlantısı senaryosu geçti");
})().catch((e) => { console.error(e); process.exit(1); });
