"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../static/hesap.js"), "utf8")
  .replace(/^export /gm, "");
const now = Math.floor(Date.now() / 1000);
const expired = { access_token: "old", refresh_token: "refresh-a", expires_at: now - 1 };
const fresh = { access_token: "new", refresh_token: "refresh-b", expires_at: now + 3600 };

function setup(session) {
  const pending = [];
  const storage = new Map();
  const handlers = new Map();
  const ctx = vm.createContext({
    document: { querySelector: () => null, addEventListener() {}, dispatchEvent() {} },
    Event,
    window: { addEventListener: (event, listener) => handlers.set(event, listener) },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    fetch: (url, options) => new Promise((resolve) => pending.push({ url, options, resolve })),
  });
  vm.runInContext(source + "\nObject.assign(globalThis, { durum, oturumuYaz });", ctx);
  ctx.durum.acik = true;
  ctx.durum.url = "https://example.invalid";
  ctx.oturumuYaz(session);
  return {
    ctx, pending, storage,
    signOutElsewhere() {
      storage.delete("degerix.oturum");
      handlers.get("storage")({ key: "degerix.oturum", newValue: null, storageArea: ctx.localStorage });
    },
  };
}

const response = (data, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => data });

async function run() {
  const shared = setup(expired);
  const first = shared.ctx.jeton();
  const second = shared.ctx.jeton();
  assert.equal(shared.pending.length, 1, "Eşzamanlı çağrılar tek tazeleme paylaşmalı");
  shared.pending[0].resolve(response(fresh));
  assert.deepEqual(await Promise.all([first, second]), ["new", "new"]);
  assert.equal(JSON.parse(shared.storage.get("degerix.oturum")).access_token, "new");

  const signedOut = setup(expired);
  const waiting = signedOut.ctx.jeton();
  signedOut.ctx.cikis();
  signedOut.pending[0].resolve(response(fresh));
  assert.equal(await waiting, null);
  assert.equal(signedOut.ctx.durum.oturum, null);
  assert.equal(signedOut.storage.size, 0, "Geç tazeleme çıkış yapılan oturumu geri yazmamalı");

  const secondTab = setup(expired);
  const secondRefresh = secondTab.ctx.jeton();
  secondTab.signOutElsewhere();
  secondTab.pending[0].resolve(response(fresh));
  assert.equal(await secondRefresh, null);
  assert.equal(await secondTab.ctx.jeton(), null);

  const replacement = setup(expired);
  const previous = replacement.ctx.jeton();
  replacement.ctx.cikis();
  replacement.ctx.oturumuYaz(fresh);
  replacement.pending[0].resolve(response({ message: "expired" }, false));
  assert.equal(await previous, null);
  assert.equal(await replacement.ctx.jeton(), "new", "Önceki hata yeni oturumu kapatmamalı");

  const outage = setup(expired);
  const duringOutage = outage.ctx.jeton();
  outage.pending[0].resolve(response({}, false, 503));
  assert.equal(await duringOutage, null);
  assert.equal(JSON.parse(outage.storage.get("degerix.oturum")).access_token, "old");
  const retried = outage.ctx.jeton();
  outage.pending[1].resolve(response(fresh));
  assert.equal(await retried, "new", "Geçici kesintiden sonra mevcut oturum yeniden denenmeli");

  const revoked = setup(expired);
  const denied = revoked.ctx.jeton();
  revoked.pending[0].resolve(response({}, false, 401));
  assert.equal(await denied, null);
  assert.equal(revoked.storage.size, 0);

  const status = setup(fresh);
  const oldStatus = status.ctx.hakYenile();
  await Promise.resolve();
  const newStatus = status.ctx.hakYenile();
  await Promise.resolve();
  status.pending[1].resolve(response({ oturum: true, ucretsiz_kalan: 1 }));
  assert.equal((await newStatus).ucretsiz_kalan, 1);
  status.pending[0].resolve(response({ oturum: true, ucretsiz_kalan: 2 }));
  assert.equal(await oldStatus, null);
  assert.equal(status.ctx.hak().ucretsiz_kalan, 1, "Geç hesap yanıtı yeni hak sayısını ezmemeli");

  const duringStatus = status.ctx.hakYenile();
  await Promise.resolve();
  status.ctx.cikis();
  status.pending[2].resolve(response({ oturum: true, ucretsiz_kalan: 1 }));
  assert.equal(await duringStatus, null);
  assert.equal(status.ctx.hak(), null, "Geç hesap yanıtı çıkıştan sonra hesabı göstermemeli");

  const signup = setup(null);
  const eposta = "degerix@example.invalid";
  const sent = signup.ctx.kodGonder({ eposta, kayit: true });
  assert.match(signup.pending[0].url, /\/auth\/v1\/otp$/);
  assert.deepEqual(JSON.parse(signup.pending[0].options.body), { email: eposta, create_user: true });
  signup.pending[0].resolve(response({}));
  await sent;

  const verified = signup.ctx.kodDogrula({ eposta, kod: "123456" });
  assert.match(signup.pending[1].url, /\/auth\/v1\/verify$/);
  assert.deepEqual(JSON.parse(signup.pending[1].options.body), { email: eposta, token: "123456", type: "email" });
  signup.pending[1].resolve(response(fresh));
  await new Promise(setImmediate);
  assert.equal(signup.pending[2].url, "/api/account");
  signup.pending[2].resolve(response({ oturum: true, ucretsiz_kalan: 3 }));
  assert.equal((await verified).access_token, "new");

  const login = setup(null);
  const loginCode = login.ctx.kodGonder({ eposta });
  assert.deepEqual(JSON.parse(login.pending[0].options.body), { email: eposta, create_user: false });
  login.pending[0].resolve(response({}));
  await loginCode;

  console.log("account_refresh: eşzamanlı tazeleme, çıkış ve hak güncellemeleri geçti");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
