"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../static/app.js"), "utf8");
const section = source.slice(
  source.indexOf("/* ---------- Değer tahmini ---------- */"),
  source.indexOf("let lastRenderedUnitPrice"),
);
const nodes = new Map();
function node(selector) {
  if (!nodes.has(selector)) {
    nodes.set(selector, {
      events: {},
      addEventListener(type, callback) { this.events[type] = callback; },
      scrollIntoView() {},
    });
  }
  return nodes.get(selector);
}
const pending = [];
const state = {
  parcel: { province: "Bursa", lat: 40, lng: 29 },
  comparables: [],
  estimateSeq: 0,
  estimatePending: false,
  lastResult: null,
};
const context = vm.createContext({
  state,
  $: node,
  document: { querySelectorAll: () => [] },
  requestAnimationFrame() {},
  yanitSayaciniGuncelle() {},
  updateQuestions() {},
  updateShareUrl() {},
  hideAlert() {},
  readInputs: () => ({ area: 300, usage: "tarla" }),
  renderEstimate(result) {
    state.lastResult = result;
    context.setResultActions(true);
  },
  REDUCED_MOTION: { matches: true },
  window: {},
  api(url, options) {
    return new Promise((resolve, reject) => pending.push({ url, options, resolve, reject }));
  },
});
vm.runInContext(section, context);
const click = node("#btnCalculate").events.click;

async function run() {
  node("#inpArea").events.input();
  node("#selUsage").events.change();
  node("#questions").events.change({ target: { type: "radio" } });
  assert.equal(pending.length, 0, "Form değişikliği değerleme çağırmamalı");

  const first = click();
  await click();
  assert.equal(pending.length, 1, "Beklerken çift tıklama ikinci çağrı açmamalı");
  assert.equal(node("#btnCalculate").disabled, true);
  assert.equal(pending[0].url, "/api/estimate");
  assert.equal(pending[0].options.method, "POST");

  node("#inpArea").events.input();
  pending[0].resolve({ total: 500000 });
  await first;
  assert.equal(state.lastResult, null, "Düzenlemeden önceki sonuç yayınlanmamalı");
  assert.equal(node("#resultOutput").hidden, true);
  assert.equal(node("#btnPrint").disabled, true);
  assert.equal(node("#btnCalculate").disabled, false);

  const second = click();
  pending[1].resolve({ total: 900000 });
  await second;
  assert.equal(state.lastResult.total, 900000);
  assert.equal(node("#resultOutput").hidden, false);
  assert.equal(node("#btnShare").disabled, false);
  node("#selUsage").events.change();
  assert.equal(pending.length, 2);
  assert.equal(state.lastResult, null);
  assert.equal(node("#btnShare").disabled, true);
  assert.equal(node("#calcActions").hidden, false);

  console.log("estimate_intent: açık tıklama, çift istek ve eski sonuç senaryoları geçti");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
