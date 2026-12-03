"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("Bölge analizi geçici bağlantı hatasından sonra yalnız güncel parseli işler", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../../static/app.js"), "utf8");
  const code = source.slice(source.indexOf("let statsEnabled"), source.indexOf("function renderAnalysis"));
  const state = { parcel: { province: "Bursa" }, analysisSeq: 0 };
  const pending = [];
  const rendered = [];
  const context = vm.createContext({
    state,
    $: () => ({ hidden: false }),
    api: (url) => new Promise((resolve, reject) => pending.push({ url, resolve, reject })),
    renderAnalysis: (data) => rendered.push(data),
  });
  vm.runInContext(code, context);

  const first = context.loadAnalysis("Bursa");
  pending[0].reject(new Error("Geçici kesinti"));
  await first;

  const retry = context.loadAnalysis("Bursa");
  state.parcel = { province: "İzmir" };
  const latest = context.loadAnalysis("İzmir");
  assert.equal(pending.length, 2);
  assert.equal(pending[1].url, "/api/health");
  pending[1].resolve({ stats: true });
  await new Promise(setImmediate);

  assert.equal(pending.length, 3);
  assert.equal(pending[2].url, "/api/stats/%C4%B0zmir");
  pending[2].resolve("İzmir");
  await Promise.all([retry, latest]);
  assert.deepEqual(rendered, ["İzmir"]);
});
