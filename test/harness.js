/* Offline test harness for locket.js — mocks $request / $response / $done / $persistentStore */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const SRC = fs.readFileSync(path.join(__dirname, "..", "locket.js"), "utf8");

function b64u(obj) {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
}
function mkToken(payload) {
  return b64u({ alg: "RS256", typ: "JWT", kid: "81805e76fd5fa2fd91c2bb39e4b7ef05469bddce" }) + "." + b64u(payload) + ".SIG_ORIGINAL_DO_NOT_TOUCH";
}
function decodePayload(tok) {
  const p = tok.split(".")[1];
  return JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
}

function runCase(opts) {
  const store = Object.assign({}, opts.store || {});
  const logs = [];
  const state = { done: null };
  const httpCalls = [];
  const httpQueue = (opts.http || []).slice();
  const nextHttp = (o) => {
    httpCalls.push(o);
    if (String((o && o.url) || "").indexOf("ntfy.sh") !== -1) return { err: null, resp: {}, data: "" };
    const r = httpQueue.shift();
    return r || { err: "no-mock", resp: {}, data: "" };
  };
  const sandbox = {
    $request: opts.noRequest ? undefined : {
      url: opts.url,
      method: opts.method || "GET",
      headers: Object.assign({}, opts.requestHeaders || {}),
      body: opts.requestBody
    },
    $persistentStore: {
      read: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      write: (v, k) => { store[k] = String(v); }
    },
    $httpClient: {
      post: (o, cb) => { const r = nextHttp(o); if (cb) cb(r.err || null, r.resp || {}, r.data || ""); },
      get: (o, cb) => { const r = nextHttp(o); if (cb) cb(r.err || null, r.resp || {}, r.data || ""); }
    },
    console: { log: (...a) => logs.push(a.join(" ")) },
    $done: (v) => { state.done = v; }
  };
  if (opts.response) sandbox.$response = opts.response;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: "locket.js" });
  return { done: state.done, store, logs, httpCalls };
}

const results = [];
function test(name, fn) {
  let ok = false, detail = "";
  try {
    const r = fn();
    ok = !!r.ok;
    detail = r.detail || "";
  } catch (e) {
    ok = false;
    detail = "THROW: " + e.message;
  }
  results.push({ name, ok, detail });
  console.log((ok ? "PASS" : "FAIL") + " | " + name + " | " + detail);
}

/* ---------------- fixtures ---------------- */

// 1. Firestore doc — user đã Gold (booleanValue true)
test("F01 Firestore doc Gold (booleanValue true)", () => {
  const body = JSON.stringify({
    name: "projects/locket-4252a/databases/(default)/documents/users/uidA",
    fields: {
      isGold: { booleanValue: true },
      goldSince: { stringValue: "2024-01-01T00:00:00Z" },
      maxFriends: { integerValue: "200" },
      tier: { stringValue: "gold" }
    }
  });
  const r = runCase({
    url: "https://firestore.googleapis.com/v1/projects/locket-4252a/databases/(default)/documents/users/uidA",
    response: { status: 200, headers: { "content-type": "application/json" }, body }
  });
  const out = r.done.body ? JSON.parse(r.done.body) : JSON.parse(body);
  const ok = out.fields.isGold.booleanValue === true && out.fields.tier.stringValue === "gold" && out.fields.maxFriends.integerValue === "9999";
  return { ok, detail: "isGold=" + out.fields.isGold.booleanValue + " tier=" + out.fields.tier.stringValue + " maxFriends=" + out.fields.maxFriends.integerValue };
});

// 2. Firestore doc — user chưa Gold
test("F02 Firestore doc free (false -> true)", () => {
  const body = JSON.stringify({
    fields: {
      isGold: { booleanValue: false },
      premium: { booleanValue: false },
      tier: { stringValue: "free" },
      maxFriends: { integerValue: "20" }
    }
  });
  const r = runCase({
    url: "https://firestore.googleapis.com/v1/projects/locket-4252a/databases/(default)/documents/users/uidB",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body);
  const ok = out.fields.isGold.booleanValue === true && out.fields.premium.booleanValue === true &&
             out.fields.tier.stringValue === "gold" && out.fields.maxFriends.integerValue === "9999";
  return { ok, detail: "isGold=" + out.fields.isGold.booleanValue + " premium=" + out.fields.premium.booleanValue + " tier=" + out.fields.tier.stringValue };
});

// 3. Firestore nested mapValue (mapValue thay booleanValue ở tầng ngoài)
test("F03 Firestore nested mapValue subscription.isGold", () => {
  const body = JSON.stringify({
    fields: {
      subscription: { mapValue: { fields: { isGold: { booleanValue: false }, plan: { stringValue: "none" } } } }
    }
  });
  const r = runCase({
    url: "https://firestore.googleapis.com/v1/projects/locket-4252a/databases/(default)/documents/users/uidC",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body);
  const sub = out.fields.subscription.mapValue.fields;
  const ok = sub.isGold.booleanValue === true && sub.plan.stringValue === "gold";
  return { ok, detail: "sub.isGold=" + sub.isGold.booleanValue + " plan=" + sub.plan.stringValue };
});

// 4. RevenueCat subscriber
test("F04 RevenueCat subscriber (entitlements rỗng)", () => {
  const body = JSON.stringify({
    subscriber: {
      original_app_user_id: "uidA",
      entitlements: {},
      subscriptions: {},
      first_seen: "2024-01-01T00:00:00Z"
    },
    request_date: "2027-01-01T00:00:00Z"
  });
  const r = runCase({
    url: "https://api.revenuecat.com/v1/subscribers/vnqEU6a0drX7Av0o1N0TnZsHMQi1",
    response: { status: 200, headers: { etag: "abc" }, body }
  });
  const out = JSON.parse(r.done.body);
  const ent = out.subscriber.entitlements;
  const ok = !!ent.Gold && ent.Gold.expires_date === "2099-12-31T23:59:59Z" &&
             !!ent.pro && !!out.subscriber.subscriptions["locket_2400_1y"];
  return { ok, detail: "entitlement keys=" + Object.keys(ent).length + " exp=" + (ent.Gold && ent.Gold.expires_date) };
});

// 5. RevenueCat receipt verify 200
test("F05 RevenueCat /v1/receipts 200", () => {
  const body = JSON.stringify({ subscriber: { entitlements: { Gold: { expires_date: null, purchase_date: "2025-01-01T00:00:00Z", product_identifier: "locket_2400_1y" } }, subscriptions: {} } });
  const r = runCase({
    url: "https://api.revenuecat.com/v1/receipts",
    method: "POST",
    requestBody: "{}",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body);
  const ok = out.subscriber.entitlements.Gold.expires_date === "2099-12-31T23:59:59Z";
  return { ok, detail: "expires_date=" + out.subscriber.entitlements.Gold.expires_date };
});

// 6. RevenueCat receipt verify 403 -> pass-through
test("F06 RevenueCat /v1/receipts 403 (pass-through)", () => {
  const body = JSON.stringify({ code: 7225, message: "Invalid API Key." });
  const r = runCase({
    url: "https://api.revenuecat.com/v1/receipts",
    method: "POST",
    requestBody: "{}",
    response: { status: 403, headers: {}, body }
  });
  const ok = (Object.keys(r.done).length === 0); // $done({})
  return { ok, detail: "done keys=" + JSON.stringify(Object.keys(r.done)) };
});

// 7. Empty 204
test("F07 204 empty body", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/getFilters",
    response: { status: 204, headers: {}, body: "" }
  });
  const ok = Object.keys(r.done).length === 0;
  return { ok, detail: "done=" + JSON.stringify(r.done) };
});

// 8. HTML 502
test("F08 HTML 502 error page -> mock getFilters 200", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/getFilters",
    response: { status: 502, headers: { "content-type": "text/html" }, body: "<html><body>502 Bad Gateway</body></html>" }
  });
  let parsed = null;
  try { parsed = JSON.parse(r.done.body || ""); } catch (e) {}
  const ok = r.done.status === 200 && parsed && parsed.result && Array.isArray(parsed.result.data.filters);
  return { ok, detail: "status=" + r.done.status + " body=" + String(r.done.body || "").slice(0, 80) };
});

// 9. Broken JSON 200
test("F09 Broken JSON 200", () => {
  const r = runCase({
    url: "https://api.revenuecat.com/v1/subscribers/uidA",
    response: { status: 200, headers: {}, body: '{"subscriber": {"entitlements": {' }
  });
  const ok = Object.keys(r.done).length === 0;
  return { ok, detail: "done=" + JSON.stringify(r.done) };
});

// 10. Locket getFilters — filter khoá
test("F10 Locket getFilters (filter khoá -> mở)", () => {
  const body = JSON.stringify({
    result: [
      { id: "frosty", name: "FROSTY", isLocked: true, requiresGold: true, isPremium: true, isUnlocked: false },
      { id: "snow", name: "Snow", locked: true, goldOnly: true },
      { id: "santa_hat", name: "Santa Hat", isLocked: true, available: false },
      { id: "tree", name: "Christmas Tree", isLocked: true, premiumOnly: true }
    ]
  });
  const r = runCase({
    url: "https://api.locketcamera.com/getFilters",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body).result;
  const ok = out.every(x => x.isLocked === false || x.isLocked === undefined) &&
    out[0].isUnlocked === true && out[0].isPremium === false && out[1].locked === false &&
    out[1].goldOnly === false && out[3].premiumOnly === false && out[2].available === true;
  return { ok, detail: JSON.stringify(out.map(x => ({ id: x.id, isLocked: x.isLocked, isUnlocked: x.isUnlocked, isPremium: x.isPremium, available: x.available }))) };
});

// 11. Locket fetchUserV2 — user chưa Gold
test("F11 Locket fetchUserV2 (isGold false -> true)", () => {
  const body = JSON.stringify({
    result: { uid: "uidA", username: "nhuquynn", isGold: false, gold: false, isSubscriber: false, streak: 481 }
  });
  const r = runCase({
    url: "https://api.locketcamera.com/fetchUserV2",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body).result;
  const ok = out.isGold === true && out.gold === true && out.isSubscriber === true && out.streak === 481;
  return { ok, detail: "isGold=" + out.isGold + " isSubscriber=" + out.isSubscriber + " streak=" + out.streak };
});

// 12. Locket overlays (sticker) khoá
test("F12 Locket getMomentOverlayRecommendations (sticker khoá)", () => {
  const body = JSON.stringify({
    result: [
      { overlay_id: "caption:poll", locked: true, requiresPremium: true },
      { overlay_id: "caption:star_sign", isLocked: true, isPremium: true },
      { overlay_id: "caption:streak", locked: true }
    ]
  });
  const r = runCase({
    url: "https://api.locketcamera.com/getMomentOverlayRecommendations",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body).result;
  const ok = out.every(x => x.locked !== true && x.isLocked !== true && x.requiresPremium !== true && x.isPremium !== true);
  return { ok, detail: JSON.stringify(out) };
});

// 13. Locket history (getRollcallHistory) canView false
test("F13 Locket getRollcallHistory (canView false -> true)", () => {
  const body = JSON.stringify({ result: { canView: false, items: [], hasMore: false } });
  const r = runCase({
    url: "https://api.locketcamera.com/getRollcallHistory",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body).result;
  const ok = out.canView === true && out.items.length === 0;
  return { ok, detail: "canView=" + out.canView };
});

// 14. Remote Config gates
test("F14 Firebase Remote Config (entries false -> true)", () => {
  const body = JSON.stringify({
    entries: {
      feature_gates: JSON.stringify({ unlimited_friends: false, remove_ads: false, gold_since_badge: false, streak_recovery_upsell: true, max_friends: 50 }),
      camera_filters: "false",
      max_history_days: "30"
    },
    state: "UPDATE"
  });
  const r = runCase({
    url: "https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch?key=AIzaSyCQngaaXQIfJaH0aS2l7REgIjD7nL431So",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body);
  const fg = JSON.parse(out.entries.feature_gates);
  const ok = fg.unlimited_friends === true && fg.remove_ads === true && fg.gold_since_badge === true &&
             fg.streak_recovery_upsell === false && fg.max_friends === 9999 &&
             out.entries.camera_filters === "true" && out.entries.max_history_days === "9999";
  return { ok, detail: JSON.stringify({ fg, camera_filters: out.entries.camera_filters, max_history_days: out.entries.max_history_days }) };
});

// 15. Identity token claim
test("F15 securetoken id_token claim revenueCatEntitlements (khi bật lg_patch_tok=1)", () => {
  const tok = mkToken({
    name: "ㅤ0 có thật ㅤ",
    revenueCatEntitlements: [],
    user_id: "vnqEU6a0drX7Av0o1N0TnZsHMQi1",
    sub: "vnqEU6a0drX7Av0o1N0TnZsHMQi1",
    exp: 1798759470,
    email: "hugbk2006@gmail.com"
  });
  const body = JSON.stringify({ access_token: "ya29.x", expires_in: "3600", token_type: "Bearer", refresh_token: "AMf-v", id_token: tok, user_id: "vnqEU6a0drX7Av0o1N0TnZsHMQi1", project_id: "locket-4252a" });
  const r = runCase({
    url: "https://securetoken.googleapis.com/v1/token?key=AIzaSyCQngaaXQIfJaH0aS2l7REgIjD7nL431So",
    method: "POST",
    requestBody: "grant_type=refresh_token&refresh_token=AMf-v",
    store: { lg_patch_tok: "1" },
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body);
  const pay = decodePayload(out.id_token);
  const ok = Array.isArray(pay.revenueCatEntitlements) && pay.revenueCatEntitlements.indexOf("Gold") !== -1 &&
             pay.user_id === "vnqEU6a0drX7Av0o1N0TnZsHMQi1" && pay.name === "ㅤ0 có thật ㅤ" &&
             out.id_token.split(".")[2] === "SIG_ORIGINAL_DO_NOT_TOUCH" &&
             r.store.lg_orig_tok === tok && r.store.lg_forged_tok === out.id_token;
  return { ok, detail: "claim=" + JSON.stringify(pay.revenueCatEntitlements.slice(0, 4)) + " name_utf8_ok=" + (pay.name === "ㅤ0 có thật ㅤ") + " orig_stored=" + (r.store.lg_orig_tok === tok) };
});

// 16. Request side: restore Authorization gốc
test("F16 http-request restore Authorization gốc", () => {
  const orig = mkToken({ revenueCatEntitlements: [], user_id: "uidA", exp: 1798759470 });
  const forged = mkToken({ revenueCatEntitlements: ["Gold"], user_id: "uidA", exp: 1798759470 });
  const r = runCase({
    url: "https://api.locketcamera.com/fetchUserV2",
    method: "POST",
    requestHeaders: { Authorization: "Bearer " + forged, "content-type": "application/json" },
    requestBody: JSON.stringify({ uid: "uidA" }),
    store: { lg_orig_tok: orig, lg_forged_tok: forged }
  });
  const h = r.done.headers || {};
  const ok = (h.Authorization === "Bearer " + orig) && r.done.body === undefined;
  return { ok, detail: "Authorization restored=" + (h.Authorization === "Bearer " + orig) };
});

// 17. Request side: Firestore write guard (không thêm field, chỉ lật boolean có sẵn)
test("F17 http-request Firestore write guard", () => {
  const reqBody = JSON.stringify({
    writes: [{ update: { name: "projects/locket-4252a/databases/(default)/documents/users/uidA", fields: { isGold: { booleanValue: false }, bio: { stringValue: "hi" } } }, updateMask: { fieldPaths: ["isGold", "bio"] } }]
  });
  const r = runCase({
    url: "https://firestore.googleapis.com/v1/projects/locket-4252a/databases/(default)/documents/users/uidA",
    method: "PATCH",
    requestHeaders: { "content-type": "application/json" },
    requestBody: reqBody
  });
  const out = JSON.parse(r.done.body);
  const f = out.writes[0].update.fields;
  const ok = f.isGold.booleanValue === true && f.bio.stringValue === "hi" && Object.keys(f).length === 2;
  return { ok, detail: "isGold=" + f.isGold.booleanValue + " fields=" + Object.keys(f).join(",") };
});

// 18. Request side: strip cache headers (RevenueCat)
test("F18 http-request strip cache headers (RevenueCat)", () => {
  const r = runCase({
    url: "https://api.revenuecat.com/v1/subscribers/uidA",
    method: "GET",
    requestHeaders: { "If-None-Match": "W/abc", "X-RevenueCat-ETag": "abc", Authorization: "Bearer appl_x", Host: "api.revenuecat.com" }
  });
  const h = r.done.headers || {};
  const ok = !("If-None-Match" in h) && !("X-RevenueCat-ETag" in h) && h.Authorization === "Bearer appl_x" && h.Host === "api.revenuecat.com";
  return { ok, detail: "headers left=" + Object.keys(h).join(",") };
});

// 19. Chat/upload path phải KHÔNG bị đụng (không làm hỏng upload)
test("F19 Locket getGroupMessages (không sửa -> pass-through)", () => {
  const body = JSON.stringify({ result: [{ text: "hi", isLocked: true }] });
  const r = runCase({
    url: "https://api.locketcamera.com/getGroupMessages",
    response: { status: 200, headers: {}, body }
  });
  const ok = Object.keys(r.done).length === 0;
  return { ok, detail: "done=" + JSON.stringify(r.done) };
});

// 20. Logging toggle
test("F20 log toggle [LG] + flag off", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/getFilters",
    response: { status: 200, headers: {}, body: JSON.stringify({ result: [{ isLocked: true }] }) },
    store: { lg_log: "1" }
  });
  const r2 = runCase({
    url: "https://api.locketcamera.com/getFilters",
    response: { status: 200, headers: {}, body: JSON.stringify({ result: [{ isLocked: true }] }) },
    store: { lg_on: "0" }
  });
  const hasLG = r.logs.some(l => l.indexOf("[LG]") === 0 && l.indexOf("list unlocked") !== -1);
  const offNoop = Object.keys(r2.done).length === 0;
  return { ok: hasLG && offNoop, detail: "log lines=" + r.logs.length + " off_noop=" + offNoop };
});

// 21. Red-team: field bị đổi tên (isLockedV2 / requiresGoldV2)
test("F21 Red-team field đổi tên (isLockedV2/requiresGoldV2)", () => {
  const body = JSON.stringify({ result: [
    { id: "a", isLockedV2: true, requiresGoldV2: true, premiumOnlyV2: true, unlockedV2: false }
  ] });
  const r = runCase({ url: "https://api.locketcamera.com/getFilters", response: { status: 200, headers: {}, body } });
  const it = JSON.parse(r.done.body).result[0];
  const ok = it.isLockedV2 === false && it.requiresGoldV2 === false && it.premiumOnlyV2 === false && it.unlockedV2 === true;
  return { ok, detail: JSON.stringify(it) };
});

// 22. Red-team: Firestore trả stringValue "false" + mapValue lồng
test("F22 Red-team Firestore stringValue + mapValue lồng", () => {
  const body = JSON.stringify({ fields: {
    isGold: { stringValue: "false" },
    membership: { mapValue: { fields: { isPremium: { stringValue: "false" }, tier: { stringValue: "free" }, isGold: { booleanValue: false } } } }
  } });
  const r = runCase({ url: "https://firestore.googleapis.com/v1/projects/locket-4252a/databases/(default)/documents/users/uidX", response: { status: 200, headers: {}, body } });
  const f = JSON.parse(r.done.body).fields;
  const m = f.membership.mapValue.fields;
  const ok = f.isGold.stringValue === "true" && m.isPremium.stringValue === "true" && m.isGold.booleanValue === true && m.tier.stringValue === "gold";
  return { ok, detail: "isGold=" + f.isGold.stringValue + " map.isPremium=" + m.isPremium.stringValue };
});

// 23. Red-team: verifyClient 403 (App Check) -> 200 {}
test("F23 Red-team verifyClient 403 (App Check) -> 200 {}", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/verifyClient",
    method: "POST",
    requestBody: "{}",
    response: { status: 403, headers: { "content-type": "application/json" }, body: JSON.stringify({ error: { message: "attest failed" } }) }
  });
  const ok = r.done.status === 200 && r.done.body === "{}";
  return { ok, detail: "done=" + JSON.stringify(r.done) };
});

// 24. Red-team: write không nằm trong updateMask thì không đụng
test("F24 Red-team write ngoài updateMask -> không sửa", () => {
  const reqBody = JSON.stringify({
    writes: [{ update: { name: "projects/locket-4252a/databases/(default)/documents/users/uidA", fields: { isGold: { booleanValue: false }, bio: { stringValue: "hi" } } }, updateMask: { fieldPaths: ["bio"] } }]
  });
  const r = runCase({
    url: "https://firestore.googleapis.com/v1/projects/locket-4252a/databases/(default)/documents/users/uidA",
    method: "PATCH",
    requestHeaders: { "content-type": "application/json" },
    requestBody: reqBody
  });
  const ok = Object.keys(r.done).length === 0;
  return { ok, detail: "done keys=" + JSON.stringify(Object.keys(r.done)) };
});

// 25. Red-team: 404 JSON từ locketcamera -> pass-through, không làm treo request
test("F25 Red-team 404 JSON locketcamera -> pass-through", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/getRollcallHistory",
    response: { status: 404, headers: {}, body: JSON.stringify({ error: { message: "Not Found" } }) }
  });
  const ok = Object.keys(r.done).length === 0;
  return { ok, detail: "done keys=" + JSON.stringify(Object.keys(r.done)) };
});

/* ================= v13: filter AI + profile + hf.space ================= */

const IMG = "https://firebasestorage.googleapis.com/v0/b/locket-4252a.appspot.com/o/moments%2Fm1.jpg?alt=media&token=abc";
const IMG2 = "https://firebasestorage.googleapis.com/v0/b/locket-4252a.appspot.com/o/moments%2Fm2.jpg?alt=media&token=def";
const HF_SPACE = "https://black-forest-labs-flux-1-kontext-dev.hf.space";
const HF_OUT = HF_SPACE + "/gradio_api/file=/tmp/gradio/out1/image.webp";

// 26. createFilter: request lưu prompt, response trả filter AI dth_ai_*
test("G01 createFilter request+response -> mock filter dth_ai_*", () => {
  const reqR = runCase({
    url: "https://api.locketcamera.com/createFilter",
    method: "POST",
    requestHeaders: { "content-type": "application/json" },
    requestBody: JSON.stringify({ data: { user_input: "tóc xoăn vàng", style: "cutout" } })
  });
  const stored = JSON.parse(reqR.store.dth_cf_last || "{}");
  const resR = runCase({
    url: "https://api.locketcamera.com/createFilter",
    method: "POST",
    requestBody: JSON.stringify({ data: { user_input: "tóc xoăn vàng", style: "cutout" } }),
    store: reqR.store,
    response: { status: 403, headers: {}, body: JSON.stringify({ error: "Feature not enabled" }) }
  });
  const out = JSON.parse(resR.done.body);
  const fid = out.result.data.filter_id;
  const list = JSON.parse(resR.store.dth_cf_list || "[]");
  const ok = stored.i === "tóc xoăn vàng" && stored.s === "cutout" &&
             fid.indexOf("dth_ai_") === 0 && out.result.filter.is_free === true &&
             list.length === 1 && list[0].id === fid && resR.done.status === 200;
  return { ok, detail: "fid=" + fid + " status=" + resR.done.status + " storedPrompt=" + stored.i + " list=" + list.length };
});

// 27. getFilters: filter tự tạo được chèn lên đầu + item khoá được mở
test("G02 getFilters chèn filter tự tạo + mở khoá item", () => {
  const mine = [{ id: "dth_ai_abc", name: "tóc xoăn vàng", is_ai: true }];
  const body = JSON.stringify({
    result: { status: 200, data: { filters: [{ id: "frosty", isLocked: true, requiresGold: true }], friend_filters: [] } }
  });
  const r = runCase({
    url: "https://api.locketcamera.com/getFilters",
    response: { status: 200, headers: {}, body },
    store: { dth_cf_list: JSON.stringify(mine) }
  });
  const out = JSON.parse(r.done.body).result.data.filters;
  const ok = out.length === 2 && out[0].id === "dth_ai_abc" && out[1].id === "frosty" &&
             out[1].isLocked === false && out[1].requiresGold === false;
  return { ok, detail: "ids=" + out.map(x => x.id).join(",") + " locked=" + out[1].isLocked };
});

// 28. generateFilteredImage: khung overlay -> trả ngay không gọi server
test("G03 generateFilteredImage frame overlay -> mock 200 ngay", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: IMG, filter_id: "frame_gold_vip" } })
  });
  const resp = r.done.response || {};
  const out = resp.body ? JSON.parse(resp.body) : {};
  const ok = resp.status === 200 && JSON.stringify(out).indexOf(IMG) !== -1 && r.httpCalls.length === 0;
  return { ok, detail: "status=" + resp.status + " httpCalls=" + r.httpCalls.length };
});

// 29. generateFilteredImage: LUT filter (cf_*) -> wsrv.nl, không gọi AI
test("G04 generateFilteredImage LUT cf_* -> wsrv.nl", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: IMG, filter_id: "cf_vintage" } })
  });
  const resp = r.done.response || {};
  const out = resp.body ? JSON.parse(resp.body) : {};
  const netCalls = r.httpCalls.filter(c => String(c.url || "").indexOf("ntfy.sh") === -1);
  const ok = resp.status === 200 && JSON.stringify(out).indexOf("wsrv.nl") !== -1 && netCalls.length === 0;
  return { ok, detail: "status=" + resp.status + " wsrv=" + (JSON.stringify(out).indexOf("wsrv.nl") !== -1) };
});

// 30. generateFilteredImage: filter AI (okay_wig) -> gọi HF Space có token, trả ảnh kết quả
test("G05 generateFilteredImage AI (okay_wig) -> FLUX Kontext HF", () => {
  const sse = 'event: complete\ndata: [{"path":"/tmp/gradio/out1/image.webp","url":"' + HF_OUT + '","size":1234,"orig_name":"out.webp"}]\n\n';
  const r = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: IMG, filter_id: "okay_wig" } }),
    store: { dth_hf_token: "hf_local_test_token_value_for_unit_test_only" },
    http: [
      { err: null, resp: { status: 200 }, data: JSON.stringify({ event_id: "ev123" }) },
      { err: null, resp: { status: 200 }, data: sse }
    ]
  });
  const resp = r.done.response || {};
  const out = resp.body ? JSON.parse(resp.body) : {};
  const hfCalls = r.httpCalls.filter(c => String(c.url || "").indexOf("hf.space") !== -1);
  const call1 = hfCalls[0] || {};
  const auth = (call1.headers || {})["Authorization"] || "";
  const payload = call1.body || "";
  const ok = resp.status === 200 && JSON.stringify(out).indexOf(HF_OUT) !== -1 &&
             auth.indexOf("Bearer hf_") === 0 && auth.length > 40 &&
             payload.indexOf("wig") !== -1 && payload.indexOf(IMG) !== -1 &&
             (hfCalls[1] || {}).url && (hfCalls[1] || {}).url.indexOf("/gradio_api/call/infer/ev123") !== -1;
  return { ok, detail: "status=" + resp.status + " hfCalls=" + hfCalls.length + " hasAuth=" + (auth.indexOf("Bearer ") === 0) + " outHasHF=" + (JSON.stringify(out).indexOf(HF_OUT) !== -1) };
});

// 31. generateFilteredImage: filter AI nhưng HF lỗi -> fallback 200 (không treo app)
test("G06 AI fallback khi HF lỗi -> 200 fallback", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: IMG, filter_id: "okay_wig" } }),
    http: [{ err: "timeout", resp: {}, data: "" }]
  });
  const resp = r.done.response || {};
  const ok = resp.status === 200 && !!resp.body && JSON.parse(resp.body) !== null;
  return { ok, detail: "status=" + resp.status + " hasBody=" + (!!resp.body) };
});

// 32. AI cache: gọi lại cùng ảnh + prompt -> không gọi HF lần 2
test("G07 AI cache hit -> không gọi HF lần 2", () => {
  const sse = 'event: complete\ndata: [{"path":"/tmp/gradio/out1/image.webp","url":"' + HF_OUT + '","size":1234}]\n\n';
  const r1 = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: IMG, filter_id: "okay_wig" } }),
    http: [
      { err: null, resp: { status: 200 }, data: JSON.stringify({ event_id: "ev1" }) },
      { err: null, resp: { status: 200 }, data: sse }
    ]
  });
  const r2 = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: IMG, filter_id: "okay_wig" } }),
    store: r1.store
  });
  const out2 = JSON.parse((r2.done.response || {}).body || "{}");
  const hf2 = r2.httpCalls.filter(c => String(c.url || "").indexOf("hf.space") !== -1);
  const ok = hf2.length === 0 && JSON.stringify(out2).indexOf(HF_OUT) !== -1;
  return { ok, detail: "2nd hfCalls=" + hf2.length + " cached=" + (JSON.stringify(out2).indexOf(HF_OUT) !== -1) };
});

// 33. hf.space file request -> thêm Authorization token
test("G08 hf.space /gradio_api/file= -> thêm Authorization", () => {
  const r = runCase({
    url: HF_OUT,
    method: "GET",
    requestHeaders: { "User-Agent": "com.locket.Locket/2.78.0", "Authorization": "Bearer old" },
    store: { dth_hf_token: "hf_local_test_token_value_for_unit_test_only" }
  });
  const h = r.done.headers || {};
  const ok = String(h.Authorization || "").indexOf("Bearer hf_") === 0 && String(h.Authorization).length > 40 && h.Authorization !== "Bearer old" && h["User-Agent"] === "com.locket.Locket/2.78.0";
  return { ok, detail: "auth=" + (h.Authorization || "").slice(0, 12) + "... keys=" + Object.keys(h).join(",") };
});

// 34. profile: changeProfileInfo lưu prefs, fetchUserV2 nhận lại badge + widget_frame + gold
test("G09 profile prefs (widget_frame/badge) lưu & inject lại", () => {
  const tok = mkToken({ user_id: "uidA", sub: "uidA", exp: 1798759470 });
  const reqR = runCase({
    url: "https://api.locketcamera.com/changeProfileInfo",
    method: "POST",
    requestHeaders: { Authorization: "Bearer " + tok, "content-type": "application/json" },
    requestBody: JSON.stringify({ data: { badge: "locket_gold", widget_frame: "wf_12", widget_frame_id: "wf_12", theme: "dark" } })
  });
  const resR = runCase({
    url: "https://api.locketcamera.com/fetchUserV2",
    method: "POST",
    requestHeaders: { Authorization: "Bearer " + tok },
    requestBody: JSON.stringify({ uid: "uidA" }),
    store: reqR.store,
    response: { status: 200, headers: {}, body: JSON.stringify({ result: { result: { uid: "uidA", isGold: false, badge: "", widget_frame: "" } } }) }
  });
  const out = JSON.parse(resR.done.body).result.result;
  const ok = out.badge === "locket_gold" && out.widget_frame === "wf_12" && out.widget_frame_id === "wf_12" &&
             out.isGold === true && out.can_use_ai === true;
  return { ok, detail: "badge=" + out.badge + " widget_frame=" + out.widget_frame + " isGold=" + out.isGold };
});

// 35. generateFilteredImage response lỗi 500 -> mock 200 fallback URL
test("G10 response 500 filter -> mock 200 fallback", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: IMG2, filter_id: "frosty" } }),
    response: { status: 500, headers: {}, body: JSON.stringify({ error: "Internal" }) },
    store: { dth_last_filter_ctx: JSON.stringify({ ts: Date.now(), imageUrl: IMG2, filterId: "frosty" }) }
  });
  const bodyStr = JSON.stringify(r.done);
  const hasOut = bodyStr.indexOf("outputUrl") !== -1 && bodyStr.indexOf("wsrv.nl") !== -1;
  const ok = (r.done.status === 200 || r.done.status === "HTTP/1.1 200 OK") && hasOut;
  return { ok, detail: "status=" + r.done.status + " hasOutputUrl=" + hasOut };
});

// 36. getFilters vẫn pass-through khi body rỗng (không crash)
test("G11 getFilters 204 rỗng -> pass-through", () => {
  const r = runCase({
    url: "https://api.locketcamera.com/getFilters",
    response: { status: 204, headers: {}, body: "" }
  });
  const ok = Object.keys(r.done).length === 0;
  return { ok, detail: "done=" + JSON.stringify(r.done) };
});

// 37. red-team: hf.space request không phải file -> không thêm token
test("G12 hf.space non-file request -> không thêm token", () => {
  const r = runCase({
    url: HF_SPACE + "/gradio_api/info",
    method: "GET",
    requestHeaders: { "User-Agent": "x" }
  });
  const ok = Object.keys(r.done).length === 0;
  return { ok, detail: "done=" + JSON.stringify(r.done) };
});

// 38. default: không vá id_token (tránh vỡ Firebase gRPC)
test("G13 default KHÔNG vá id_token (lg_patch_tok off)", () => {
  const tok = mkToken({ revenueCatEntitlements: [], user_id: "u1", exp: 1798759470 });
  const body = JSON.stringify({ id_token: tok, user_id: "u1" });
  const r = runCase({
    url: "https://securetoken.googleapis.com/v1/token?key=x",
    method: "POST",
    response: { status: 200, headers: {}, body }
  });
  const unchanged = Object.keys(r.done).length === 0 || JSON.parse(r.done.body || "{}").id_token === tok;
  return { ok: unchanged, detail: "done keys=" + JSON.stringify(Object.keys(r.done)) };
});

// 39. getGoldFriends: mở khoá item/user
test("G14 getGoldFriends mở khoá item + user", () => {
  const body = JSON.stringify({ result: { status: 200, data: { friends: [
    { user: { uid: "a", isGold: false }, isLocked: true },
    { id: "b", requiresGold: true }
  ] } } });
  const r = runCase({
    url: "https://api.locketcamera.com/getGoldFriends",
    method: "POST",
    requestBody: "{}",
    response: { status: 200, headers: {}, body }
  });
  const out = JSON.parse(r.done.body || "{}");
  const f0 = out.result && out.result.data && out.result.data.friends && out.result.data.friends[0];
  const f1 = out.result && out.result.data && out.result.data.friends && out.result.data.friends[1];
  const ok = !!(f0 && f0.user && f0.user.isGold === true && f0.isLocked === false && f1 && f1.requiresGold === false);
  return { ok, detail: JSON.stringify(f0) + " | " + JSON.stringify(f1) };
});

// 40. AI xoay vòng token khi token đầu hết quota
test("G15 AI xoay vòng token (token1 lỗi -> token2 OK)", () => {
  const sseOk = "event: complete\ndata: [{\"url\":\"https://x.hf.space/gradio_api/file=/tmp/a.webp\"}]\n";
  const r = runCase({
    url: "https://api.locketcamera.com/generateFilteredImage",
    method: "POST",
    requestBody: JSON.stringify({ data: { image_url: "https://cdn.example.com/a.jpg", filter_id: "pbf_ai_anime" } }),
    store: { dth_hf_tokens: "hf_second", lg_test_prompt: "1" },
    http: [
      { err: null, resp: { status: 200 }, data: JSON.stringify({ event_id: "e1" }) },
      { err: null, resp: { status: 200 }, data: "event: error\ndata: \"quota\"\n" },
      { err: null, resp: { status: 200 }, data: JSON.stringify({ event_id: "e2" }) },
      { err: null, resp: { status: 200 }, data: sseOk }
    ]
  });
  const calls = (r.httpCalls || []).filter(c => String(c.url || "").indexOf("hf.space") !== -1);
  const auths = calls.map(c => (c.headers && c.headers.Authorization) || "");
  const resp = (r.done && r.done.response) || {};
  const ok = calls.length === 4 && auths[0].indexOf("hf_second") !== -1 && auths[2].indexOf("hf_second") === -1 &&
             resp.status === 200 && String(resp.body || "").indexOf("x.hf.space") !== -1;
  return { ok, detail: "hfCalls=" + calls.length + " status=" + resp.status + " auth=" + auths.join("|").slice(0, 90) };
});

const pass = results.filter(r => r.ok).length;
const fail = results.length - pass;
console.log("\nTOTAL " + pass + "/" + results.length + " PASS, " + fail + " FAIL");
process.exit(fail ? 1 : 0);
