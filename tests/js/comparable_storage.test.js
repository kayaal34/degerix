"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../static/app.js"), "utf8");
const start = source.indexOf("const COMPARABLE_KEY");
const end = source.indexOf("function renderComparables");
assert.ok(start > 0 && end > start, "app.js içinde emsal depolama bölümünü bulun");
const section = source.slice(start, end);

const parcelA = { lat: 40, lng: 29 };
const parcelB = { lat: 41, lng: 29 };
const comparable = { price_tl: 900000, area_m2: 300, kind: "ilan" };
const key = "degerix-comparables";
const initial = { "40.00000,29.00000": [comparable] };

function setup(consent, stored = initial) {
  const values = new Map([[key, JSON.stringify(stored)]]);
  let reads = 0;
  let writes = 0;
  const state = { parcel: null, comparables: [] };
  const context = vm.createContext({
    state,
    renderComparables() {},
    invalidateEstimate() {},
    localStorage: {
      getItem(name) { reads++; return values.get(name); },
      setItem(name, value) { writes++; values.set(name, value); },
    },
    window: { Cerez: { izinli: () => consent } },
  });
  vm.runInContext(section, context);
  return {
    state,
    parseAmount: context.parseAmount,
    load(parcel) { state.parcel = parcel; context.loadComparables(parcel); },
    save() { context.saveComparables(); },
    counters: () => ({ reads, writes }),
    stored: () => JSON.parse(values.get(key)),
  };
}

{
  const { parseAmount } = setup(false);
  assert.equal(parseAmount("2.500.000,25"), 2500000.25);
  assert.equal(parseAmount("2500000"), 2500000);
  assert.equal(parseAmount("2 500 000"), 2500000);
  for (const value of ["-300", "300 m²", "1.11", "2,2,0", "2.500 000"]) {
    assert.ok(Number.isNaN(parseAmount(value)), value);
  }
}

{
  const app = setup(false);
  app.load(parcelA);
  assert.equal(app.state.comparables.length, 0, "İzinsiz eski kayıt okunmamalı");
  app.state.comparables.push(comparable);
  app.save();
  app.load(parcelB);
  assert.equal(app.state.comparables.length, 0);
  app.load(parcelA);
  assert.equal(app.state.comparables.length, 1, "A → B → A geçişinde emsal korunmalı");
  app.state.comparables.pop();
  app.save();
  app.load(parcelB);
  app.load(parcelA);
  assert.equal(app.state.comparables.length, 0, "Kaldırılan emsal yeniden gelmemeli");
  assert.deepEqual(app.counters(), { reads: 0, writes: 0 });
}

{
  const app = setup(true, { ...initial, "41.00000,29.00000": [comparable] });
  app.load(parcelA);
  assert.equal(app.state.comparables.length, 1, "Eski koordinat anahtarı okunabilmeli");
  app.state.comparables.pop();
  app.save();
  assert.deepEqual(app.stored(), { "41.00000,29.00000": [comparable] });
}

console.log("comparable_storage: izin, oturum, eski kayıt ve kaldırma geçti");
