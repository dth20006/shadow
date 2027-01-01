/* ============================================================
 * LG All-In-One — Locket Gold + AI Filter + PhotoBooth + Profile
 * v14.0.0 (dth206)  |  gộp từ: locket.js v12.0.0 + dth_filter.js v11.11 + dth_profile.js v10.7
 *   v14: createFilter/getFilters trả status 200 thật (hết lỗi "Không thể tạo bộ lọc"),
 *        tắt vá ID token mặc định (khỏi vỡ Firebase gRPC/Storage), xoay vòng nhiều HF token,
 *        mở thêm getGoldFriends.
 * ------------------------------------------------------------
 * Một file duy nhất cho Shadowrocket:
 *   - RevenueCat / Firebase Auth / Firestore / Remote Config: mở Gold
 *   - api.locketcamera.com: bạn bè, lịch sử, filter/effect/sticker, badge Gold,
 *     widget frame, bỏ quảng cáo
 *   - createFilter / getFilters / generateFilteredImage:
 *     tạo + chạy filter AI qua FLUX.1 Kontext (Hugging Face Space), fallback LUT
 *   - *.hf.space: tự thêm Authorization để tải ảnh kết quả
 * Toggles ($persistentStore):
 *   lg_on        = "1" (mặc định bật)  -> "0" tắt toàn bộ
 *   lg_log       = "1" (mặc định tắt)  -> console.log [LG] ...
 *   lg_patch_tok = "1" (mặc định TẮT)  -> vá claim revenueCatEntitlements trong ID token
 *                  (bật sẽ làm Firebase gRPC/Firestore/Storage từ chối token đã sửa)
 *   lg_add_fs    = "1" (mặc định bật)  -> thêm field gold vào doc Firestore
 *   lg_add_rc    = "1" (mặc định bật)  -> thêm key gate vào Remote Config
 *   dth_hf_token = "hf_xxx,hf_yyy"     -> token HF (nhiều token cách nhau bởi dấu phẩy, tự xoay vòng khi hết quota)
 * LƯU Ý (bản GitHub): AI_TOKEN không nhúng — đọc từ $persistentStore key "dth_hf_token".
 * Bản chạy thật (token nhúng sẵn) host tại: https://locketfilter-8k3m.web.zaka1.live/locket.js
 * ============================================================ */
(function () {
  "use strict";

  var VERSION = "14.0.0";
  var P = "[LG]";
  var K_ON = "lg_on";
  var K_LOG = "lg_log";
  var K_ORIG = "lg_orig_tok";
  var K_FORGED = "lg_forged_tok";
  var K_PATCH_TOK = "lg_patch_tok";
  var K_ADD_FS = "lg_add_fs";
  var K_ADD_RC = "lg_add_rc";
  var DTH_AI_CREDITS = 999999;

  var ENT_CLAIM = ["Gold", "gold", "locket_gold", "pro", "premium", "vip", "locket_gold_monthly", "locket_gold_annual"];
  var ENT_CANDIDATES = ["Gold", "gold", "locket_gold", "pro", "premium", "vip", "locket_gold_monthly", "locket_gold_annual", "locket_premium", "locket_pro"];
  var PROD_CANDIDATES = ["locket_2400_1y", "locket_299_1m", "locket_gold_yearly", "locket_gold_monthly", "locket_gold_annual"];
  var EXP_DATE = "2099-12-31T23:59:59Z";
  var PURCHASE_DATE = "2006-01-26T00:00:00Z";

  function isObject(v) { return isObj(v); }
  function isArray(v) { return isArr(v); }

  var finished = false;
  function finish(o) {
    if (finished) return o || {};
    finished = true;
    try { if (typeof $done === "function") return $done(o || {}); } catch (e) {}
    return o || {};
  }

  /* ---------- tiny utils ---------- */
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return v !== null && typeof v === "object" && Object.prototype.toString.call(v) !== "[object Array]"; }
  function isArr(v) { return Object.prototype.toString.call(v) === "[object Array]"; }

  function storeRead(k) {
    try {
      if (typeof $persistentStore === "object" && $persistentStore && typeof $persistentStore.read === "function") return $persistentStore.read(k);
    } catch (e) {}
    return null;
  }
  function storeWrite(v, k) {
    try {
      if (typeof $persistentStore === "object" && $persistentStore && typeof $persistentStore.write === "function") $persistentStore.write(String(v), k);
    } catch (e) {}
  }
  function flag(k, def) {
    var v = storeRead(k);
    if (v === null || v === undefined || v === "") return def;
    var s = String(v).toLowerCase();
    return !(s === "0" || s === "false" || s === "off");
  }
  function log() {
    if (!flag(K_LOG, false)) return;
    try {
      var a = [];
      for (var i = 0; i < arguments.length; i++) a.push(arguments[i]);
      console.log(P + " " + a.join(" "));
    } catch (e) {}
  }

  function hostOf(url) {
    var m = String(url || "").match(/^https?:\/\/([^\/?#:]+)/i);
    return m ? m[1].toLowerCase() : "";
  }
  function pathOf(url) {
    var m = String(url || "").match(/^https?:\/\/[^\/?#]+([^?#]*)/i);
    return m ? m[1] : "";
  }
  function cleanHeaders(h) {
    var out = {};
    if (!h || typeof h !== "object") return out;
    for (var k in h) {
      if (!hasOwn(h, k)) continue;
      var lk = String(k).toLowerCase();
      if (lk === "content-length" || lk === "content-encoding" || lk === "transfer-encoding" || lk === "etag") continue;
      out[k] = h[k];
    }
    return out;
  }

  /* ---------- base64 / utf8 / jwt ---------- */
  var B64C = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function b64Encode(bin) {
    var out = "", i = 0, len = bin.length;
    while (i < len) {
      var c1 = bin.charCodeAt(i++) & 255;
      if (i === len) { out += B64C.charAt(c1 >> 2) + B64C.charAt((c1 & 3) << 4) + "=="; break; }
      var c2 = bin.charCodeAt(i++) & 255;
      if (i === len) { out += B64C.charAt(c1 >> 2) + B64C.charAt(((c1 & 3) << 4) | (c2 >> 4)) + B64C.charAt((c2 & 15) << 2) + "="; break; }
      var c3 = bin.charCodeAt(i++) & 255;
      out += B64C.charAt(c1 >> 2) + B64C.charAt(((c1 & 3) << 4) | (c2 >> 4)) + B64C.charAt(((c2 & 15) << 2) | (c3 >> 6)) + B64C.charAt(c3 & 63);
    }
    return out;
  }
  function b64Decode(str) {
    var s = String(str).replace(/[^A-Za-z0-9+\/]/g, "");
    var out = "", i = 0, len = s.length;
    while (i < len) {
      var c1 = B64C.indexOf(s.charAt(i++));
      var c2 = i < len ? B64C.indexOf(s.charAt(i++)) : -1;
      var c3 = i < len ? B64C.indexOf(s.charAt(i++)) : -1;
      var c4 = i < len ? B64C.indexOf(s.charAt(i++)) : -1;
      if (c1 < 0) break;
      out += String.fromCharCode((c1 << 2) | (c2 >= 0 ? (c2 >> 4) : 0));
      if (c3 >= 0) out += String.fromCharCode(((c2 & 15) << 4) | (c3 >> 2));
      if (c4 >= 0) out += String.fromCharCode(((c3 & 3) << 6) | c4);
    }
    return out;
  }
  function utf8Encode(str) {
    var out = "", i, c, c2;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 128) out += String.fromCharCode(c);
      else if (c < 2048) out += String.fromCharCode(192 | (c >> 6), 128 | (c & 63));
      else if (c >= 55296 && c <= 56319 && i + 1 < str.length) {
        c2 = str.charCodeAt(i + 1);
        i++;
        var cp = 65536 + ((c - 55296) << 10) + (c2 - 56320);
        out += String.fromCharCode(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63));
      } else {
        out += String.fromCharCode(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
      }
    }
    return out;
  }
  function utf8Decode(bin) {
    var out = "", i = 0, c, c2, c3, c4, cp;
    while (i < bin.length) {
      c = bin.charCodeAt(i++);
      if (c < 128) { out += String.fromCharCode(c); continue; }
      if (c >= 192 && c < 224) {
        c2 = bin.charCodeAt(i++);
        out += String.fromCharCode(((c & 31) << 6) | (c2 & 63));
      } else if (c >= 224 && c < 240) {
        c2 = bin.charCodeAt(i++); c3 = bin.charCodeAt(i++);
        out += String.fromCharCode(((c & 15) << 12) | ((c2 & 63) << 6) | (c3 & 63));
      } else if (c >= 240) {
        c2 = bin.charCodeAt(i++); c3 = bin.charCodeAt(i++); c4 = bin.charCodeAt(i++);
        cp = (((c & 7) << 18) | ((c2 & 63) << 12) | ((c3 & 63) << 6) | (c4 & 63)) - 65536;
        out += String.fromCharCode(55296 + (cp >> 10), 56320 + (cp & 1023));
      } else {
        out += String.fromCharCode(c);
      }
    }
    return out;
  }
  function b64uToBin(s) {
    s = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    return b64Decode(s);
  }
  function binToB64u(bin) {
    return b64Encode(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function jwtGetPayload(tok) {
    var parts = String(tok || "").split(".");
    if (parts.length !== 3) return null;
    try { return JSON.parse(utf8Decode(b64uToBin(parts[1]))); } catch (e) { return null; }
  }
  function jwtSetPayload(tok, payload) {
    var parts = String(tok || "").split(".");
    if (parts.length !== 3) return null;
    try { return parts[0] + "." + binToB64u(utf8Encode(JSON.stringify(payload))) + "." + parts[2]; } catch (e) { return null; }
  }
  function selfUidFromReq() {
    try {
      var h = ($request && $request.headers) || {};
      for (var k in h) {
        if (hasOwn(h, k) && String(k).toLowerCase() === "authorization") {
          var v = String(h[k]);
          var m = v.match(/Bearer\s+([A-Za-z0-9._-]+)/i);
          if (m) {
            var p = jwtGetPayload(m[1]);
            if (p) return String(p.user_id || p.sub || p.uid || "");
          }
        }
      }
    } catch (e) {}
    return "";
  }



/* ================= GOLD ENGINE (v12.0.0) ================= */

  /* ---------- key tables ---------- */
  function toSet(arr) {
    var o = {};
    for (var i = 0; i < arr.length; i++) o[arr[i]] = true;
    return o;
  }

  // On a user/profile object: these booleans mean "is Gold" -> force true
  var USER_TRUE = toSet([
    "isgold", "is_gold", "gold", "hasgold", "has_gold", "golduser", "gold_user",
    "isgoldmember", "goldmember", "gold_member", "locketgold", "locket_gold", "isgolden",
    "ispremium", "is_premium", "premium", "ispro", "is_pro", "pro",
    "issubscriber", "is_subscriber", "subscriber", "isvip", "is_vip", "vip",
    "hasgoldbadge", "goldbadge", "gold_badge", "has_gold_badge",
    "iscrown", "crown", "hascrown", "has_crown", "goldbadgeenabled", "gold_badge_enabled",
    "goldsincebadge", "gold_since_badge", "isverifiedgold", "verifiedgold",
    "isunlimited", "unlimited", "is_supporter", "issupporter"
  ]);

  // On a list item (filter / overlay / sticker / effect):
  // "requires" style flags -> force false
  var ITEM_FALSE = toSet([
    "islocked", "is_locked", "locked", "lock",
    "requiresgold", "requires_gold", "requiregold", "require_gold",
    "goldonly", "gold_only", "isgoldonly", "is_gold_only",
    "premiumonly", "premium_only", "ispremiumonly", "is_premium_only",
    "requirespremium", "requires_premium", "needspremium", "needs_premium",
    "needsgold", "needs_gold", "needgold", "need_gold",
    "ispremium", "is_premium", "premium", "isgold", "is_gold", "gold",
    "isvip", "is_vip", "vip", "issubscriberonly", "subscriberonly",
    "isgated", "is_gated", "gated", "ispro", "is_pro", "proonly", "pro_only",
    "isrestricted", "is_restricted", "restricted",
    "disabledbygold", "requiresentitlement", "requires_entitlement"
  ]);
  // "unlocked" style flags -> force true
  var ITEM_TRUE = toSet([
    "isunlocked", "is_unlocked", "unlocked", "unlock",
    "isavailable", "is_available", "available",
    "isenabled", "is_enabled", "enabled",
    "isaccessible", "is_accessible", "accessible",
    "canuse", "can_use", "isusable", "usable",
    "canview", "can_view", "isowned", "is_owned", "owned", "hasaccess", "has_access",
    "canapply", "can_apply", "canselect", "can_select", "isselectedavailable", "isallowed", "is_allowed"
  ]);

  // Firestore typed-value keys -> force true (booleanValue)
  var FS_TRUE = toSet([
    "isgold", "is_gold", "gold", "hasgold", "has_gold", "isgoldmember", "goldmember",
    "ispremium", "is_premium", "premium", "issubscriber", "is_subscriber", "subscriber",
    "isvip", "is_vip", "vip", "locketgold", "locket_gold", "ispro", "is_pro",
    "hasgoldbadge", "goldbadge", "gold_badge", "gold_since_badge", "goldsincebadge",
    "isgolden", "is_verified_gold", "isverifiedgold", "unlimited_friends", "unlimitedfriends"
  ]);
  var FS_FALSE = toSet([
    "islocked", "is_locked", "locked", "requiresgold", "requires_gold", "goldonly", "gold_only",
    "premiumonly", "premium_only", "requirespremium", "requires_premium", "is_premium_only",
    "showads", "show_ads", "ads_enabled", "adsenabled", "has_ads", "hasads"
  ]);
  var FS_ADD_KEYS = ["isGold", "is_gold", "hasGold", "isSubscriber", "is_premium"];

  // Remote Config gate names (from prior code dth_unlocked. FEATURE_GATES set)
  var RC_ADD = [
    "unlimited_friends", "remove_ads", "profile_badge", "gold_since_badge", "camera_theme",
    "widget_themes", "custom_widget_frames", "locket_views", "long_captions", "longer_video",
    "video", "video_60s", "video_upload", "camera_roll", "camera_roll_video", "photobooth",
    "camera_filters", "ai_filters", "holiday_effects", "ar_filters", "streak_recovery",
    "private_mode", "viewer_mode", "close_friends", "groups", "app_icon_picker",
    "feature_gates", "gold_enabled", "gold_for_filters", "priority_support"
  ];

  /* ---------- tolerant key matching (field co the bi doi ten) ---------- */
  function itemKeyAction(lk) {
    if (ITEM_FALSE[lk]) return "false";
    if (ITEM_TRUE[lk]) return "true";
    if (/unlock/.test(lk)) return "true";
    if (/lock/.test(lk)) return "false";
    if (/(require|needs?|only)/.test(lk) && /(gold|premium|vip|pro|subscri|entitlement|tier)/.test(lk)) return "false";
    if (/^(is|has)?_?(premium|gold|vip|pro)(_?(only|required?|flag))?$/.test(lk)) return "false";
    if (/(available|access|enabled|owned|usable|allowed|can_?use|can_?view|can_?apply|can_?select)/.test(lk)) return "true";
    return null;
  }
  function userKeyAction(lk) {
    if (USER_TRUE[lk]) return "true";
    if (/^is_?(gold|premium|pro|vip|subscriber|supporter)/.test(lk)) return "true";
    if (/^has_?(gold|premium|vip)/.test(lk)) return "true";
    if (/(locket_?gold|gold_?member|gold_?user|gold_?badge|gold_?status|gold_?enabled|golden)/.test(lk)) return "true";
    if (/subscriber/.test(lk)) return "true";
    return null;
  }
  function fsKeyAction(lk) {
    if (FS_TRUE[lk]) return "true";
    if (FS_FALSE[lk]) return "false";
    if (/^is_?(gold|premium|pro|vip|subscriber)/.test(lk)) return "true";
    if (/^has_?(gold|premium|vip)/.test(lk)) return "true";
    if (/(locket_?gold|gold_?member|gold_?badge|gold_?status|verified_?gold)/.test(lk)) return "true";
    if (/(lock|requires?_?gold|gold_?only|premium_?only|requires?_?premium)/.test(lk)) return "false";
    if (/(show_?ads|ads_?enabled|has_?ads)/.test(lk)) return "false";
    return null;
  }

  /* ---------- generic deep unlock (plain JSON) ---------- */
  function deepWalk(node, mode, depth) {
    if (depth > 9 || node === null || typeof node !== "object") return false;
    var changed = false, k, v, lk, i, act;
    if (isArr(node)) {
      for (i = 0; i < node.length; i++) {
        if (deepWalk(node[i], mode, depth + 1)) changed = true;
      }
      return changed;
    }
    for (k in node) {
      if (!hasOwn(node, k)) continue;
      v = node[k];
      lk = String(k).toLowerCase();
      if (typeof v === "boolean") {
        act = mode === "user" ? userKeyAction(lk) : itemKeyAction(lk);
        if (act === "true" && v !== true) { node[k] = true; changed = true; }
        else if (act === "false" && v !== false) { node[k] = false; changed = true; }
      } else if (v !== null && typeof v === "object") {
        if (deepWalk(v, mode, depth + 1)) changed = true;
      }
    }
    return changed;
  }

  /* ---------- RevenueCat ---------- */
  function entObj() {
    return { expires_date: EXP_DATE, purchase_date: PURCHASE_DATE, product_identifier: "locket_2400_1y" };
  }
  function patchRevenueCat(url, obj, status) {
    var changed = false, i, k;
    if (!isObj(obj)) return false;
    if (obj.code !== undefined && obj.message !== undefined && !obj.subscriber) {
      log("rc error body, skip", obj.code);
      return false;
    }
    if (isObj(obj.subscriber)) {
      var s = obj.subscriber;
      if (!isObj(s.entitlements)) { s.entitlements = {}; changed = true; }
      for (k in s.entitlements) {
        if (!hasOwn(s.entitlements, k)) continue;
        var e = s.entitlements[k];
        if (!isObj(e)) { s.entitlements[k] = entObj(); changed = true; continue; }
        if (e.expires_date !== EXP_DATE) { e.expires_date = EXP_DATE; changed = true; }
        if (!e.purchase_date) { e.purchase_date = PURCHASE_DATE; changed = true; }
        if (!e.product_identifier) { e.product_identifier = "locket_2400_1y"; changed = true; }
      }
      for (i = 0; i < ENT_CANDIDATES.length; i++) {
        if (!hasOwn(s.entitlements, ENT_CANDIDATES[i])) {
          s.entitlements[ENT_CANDIDATES[i]] = entObj();
          changed = true;
        }
      }
      if (!isObj(s.subscriptions)) { s.subscriptions = {}; changed = true; }
      for (i = 0; i < PROD_CANDIDATES.length; i++) {
        var pid = PROD_CANDIDATES[i];
        if (!hasOwn(s.subscriptions, pid)) {
          s.subscriptions[pid] = {
            expires_date: EXP_DATE, purchase_date: PURCHASE_DATE,
            product_identifier: pid, store: "app_store",
            is_sandbox: false, unsubscribe_detected_at: null, billing_issues_detected_at: null,
            original_purchase_date: PURCHASE_DATE, ownership_type: "PURCHASED"
          };
          changed = true;
        } else if (isObj(s.subscriptions[pid])) {
          if (s.subscriptions[pid].expires_date !== EXP_DATE) { s.subscriptions[pid].expires_date = EXP_DATE; changed = true; }
        }
      }
      if (typeof s.original_app_user_id !== "string" && typeof s.original_app_user_id !== "undefined") { /* leave */ }
    }
    if (isArr(obj.products)) {
      for (i = 0; i < obj.products.length; i++) {
        var pr = obj.products[i];
        if (!isObj(pr)) continue;
        if (!isArr(pr.entitlements) || pr.entitlements.length === 0) {
          pr.entitlements = [{ identifier: "Gold", display_name: "Locket Gold" }];
          changed = true;
        }
      }
    }
    if (isArr(obj.offerings)) {
      for (i = 0; i < obj.offerings.length; i++) {
        var of = obj.offerings[i];
        if (isObj(of) && isArr(of.packages)) {
          for (var j = 0; j < of.packages.length; j++) {
            var pk = of.packages[j];
            if (isObj(pk) && isObj(pk.product)) {
              if (pk.product.ownership_type === undefined) { /* read-only: leave as is */ }
            }
          }
        }
      }
    }
    if (changed) log("revenuecat patched", pathOf(url));
    return changed;
  }

  /* ---------- Identity (Firebase ID token claim) ---------- */
  function forgeToken(tok) {
    if (typeof tok !== "string" || tok.split(".").length !== 3) return null;
    var p = jwtGetPayload(tok);
    if (!p) return null;
    if (isArr(p.revenueCatEntitlements) && p.revenueCatEntitlements.length > 0) {
      return tok; // already patched
    }
    p.revenueCatEntitlements = ENT_CLAIM.slice(0);
    p.isGold = true;
    p.gold = true;
    p.premium = true;
    p.locket_gold = true;
    var nt = jwtSetPayload(tok, p);
    if (!nt) return null;
    storeWrite(tok, K_ORIG);
    storeWrite(nt, K_FORGED);
    log("idToken claim patched, len", nt.length);
    return nt;
  }
  function patchIdentity(obj) {
    if (!flag(K_PATCH_TOK, false)) return false;
    var changed = false, i;
    if (!isObj(obj)) return false;
    if (typeof obj.id_token === "string") {
      var a = forgeToken(obj.id_token);
      if (a && a !== obj.id_token) { obj.id_token = a; changed = true; }
    }
    if (typeof obj.idToken === "string") {
      var b = forgeToken(obj.idToken);
      if (b && b !== obj.idToken) { obj.idToken = b; changed = true; }
    }
    if (isArr(obj.users)) {
      for (i = 0; i < obj.users.length; i++) {
        if (isObj(obj.users[i]) && typeof obj.users[i].idToken === "string") {
          var c = forgeToken(obj.users[i].idToken);
          if (c && c !== obj.users[i].idToken) { obj.users[i].idToken = c; changed = true; }
        }
      }
    }
    return changed;
  }

  /* ---------- Firestore REST (JSON doc shape) ---------- */
  function fsPatchFields(fields, depth) {
    var changed = false, k, v, lk, i;
    if (!isObj(fields) || depth > 7) return false;
    for (k in fields) {
      if (!hasOwn(fields, k)) continue;
      lk = String(k).toLowerCase();
      v = fields[k];
      if (!isObj(v)) continue;
      if (hasOwn(v, "booleanValue")) {
        var fa = fsKeyAction(lk);
        if (fa === "true" && v.booleanValue !== true) { v.booleanValue = true; changed = true; }
        else if (fa === "false" && v.booleanValue !== false) { v.booleanValue = false; changed = true; }
      } else if (hasOwn(v, "stringValue")) {
        var sv = String(v.stringValue || "").toLowerCase();
        if (sv === "true" || sv === "false") {
          var fa2 = fsKeyAction(lk);
          if (fa2 === "true" && sv !== "true") { v.stringValue = "true"; changed = true; }
          else if (fa2 === "false" && sv !== "false") { v.stringValue = "false"; changed = true; }
        } else if (/^(tier|plan|membership|subscription_tier|subscription_status|gold_status|status|tier_name)$/.test(lk)) {
          if (sv !== "gold" && sv !== "active" && sv !== "premium" && sv !== "vip") {
            v.stringValue = "gold"; changed = true;
          }
        }
      } else if (hasOwn(v, "integerValue")) {
        if (/(max|limit|quota|allow|friend|slot)/.test(lk)) {
          var n = Number(v.integerValue);
          if (!isNaN(n) && n < 1000) { v.integerValue = "9999"; changed = true; }
        }
      } else if (hasOwn(v, "mapValue")) {
        if (isObj(v.mapValue) && isObj(v.mapValue.fields)) {
          if (fsPatchFields(v.mapValue.fields, depth + 1)) changed = true;
        }
      } else if (hasOwn(v, "arrayValue")) {
        if (isObj(v.arrayValue) && isArr(v.arrayValue.values)) {
          for (i = 0; i < v.arrayValue.values.length; i++) {
            var el = v.arrayValue.values[i];
            if (isObj(el) && hasOwn(el, "mapValue") && isObj(el.mapValue) && isObj(el.mapValue.fields)) {
              if (fsPatchFields(el.mapValue.fields, depth + 1)) changed = true;
            }
          }
        }
      }
    }
    if (flag(K_ADD_FS, true)) {
      for (i = 0; i < FS_ADD_KEYS.length; i++) {
        var ak = FS_ADD_KEYS[i];
        if (!hasOwn(fields, ak)) { fields[ak] = { booleanValue: true }; changed = true; }
      }
    }
    return changed;
  }
  function patchFirestore(obj) {
    var changed = false, i;
    if (isArr(obj)) {
      for (i = 0; i < obj.length; i++) {
        var it = obj[i];
        if (isObj(it) && isObj(it.document) && isObj(it.document.fields)) {
          if (fsPatchFields(it.document.fields, 0)) changed = true;
        } else if (isObj(it) && isObj(it.fields)) {
          if (fsPatchFields(it.fields, 0)) changed = true;
        }
      }
      return changed;
    }
    if (!isObj(obj)) return false;
    if (isObj(obj.fields)) changed = fsPatchFields(obj.fields, 0) || changed;
    if (isArr(obj.documents)) {
      for (i = 0; i < obj.documents.length; i++) {
        if (isObj(obj.documents[i]) && isObj(obj.documents[i].fields)) {
          if (fsPatchFields(obj.documents[i].fields, 0)) changed = true;
        }
      }
    }
    return changed;
  }
  // Firestore write guard: only flip EXISTING boolean gold flags (never add new keys),
  // and only keys listed in updateMask (if a mask exists) so the write stays valid.
  function fsWriteGuard(obj, allowed) {
    var changed = false, i, k, kk, lk, v, wa;
    if (!isObj(obj) && !isArr(obj)) return false;
    if (isArr(obj)) {
      for (i = 0; i < obj.length; i++) if (fsWriteGuard(obj[i], allowed)) changed = true;
      return changed;
    }
    var ownAllowed = allowed || null;
    if (isObj(obj.updateMask) && isArr(obj.updateMask.fieldPaths)) {
      ownAllowed = {};
      for (i = 0; i < obj.updateMask.fieldPaths.length; i++) {
        ownAllowed[String(obj.updateMask.fieldPaths[i]).toLowerCase()] = true;
      }
    }
    if (isObj(obj.fields)) {
      var fields = obj.fields;
      for (k in fields) {
        if (!hasOwn(fields, k)) continue;
        lk = String(k).toLowerCase();
        if (ownAllowed && !ownAllowed[lk]) continue;
        v = fields[k];
        if (!isObj(v)) continue;
        if (hasOwn(v, "booleanValue")) {
          wa = fsKeyAction(lk);
          if (wa === "false" && v.booleanValue !== false) { v.booleanValue = false; changed = true; }
          else if (wa === "true" && v.booleanValue !== true) { v.booleanValue = true; changed = true; }
        } else if (hasOwn(v, "mapValue") && isObj(v.mapValue) && isObj(v.mapValue.fields)) {
          if (fsWriteGuard({ fields: v.mapValue.fields }, ownAllowed)) changed = true;
        }
      }
    }
    for (kk in obj) {
      if (!hasOwn(obj, kk)) continue;
      if (kk === "fields" || kk === "updateMask") continue;
      if (obj[kk] && typeof obj[kk] === "object") {
        if (fsWriteGuard(obj[kk], ownAllowed)) changed = true;
      }
    }
    return changed;
  }

  /* ---------- Remote Config ---------- */
  function flipBools(node, depth) {
    if (depth > 8 || node === null || typeof node !== "object") return false;
    var changed = false, k, v, lk, i, want;
    if (isArr(node)) {
      for (i = 0; i < node.length; i++) if (flipBools(node[i], depth + 1)) changed = true;
      return changed;
    }
    for (k in node) {
      if (!hasOwn(node, k)) continue;
      v = node[k];
      lk = String(k).toLowerCase();
      if (typeof v === "boolean") {
        want = true;
        if (/(upsell|disabled|disable|_off$|hide|kill)/.test(lk)) want = false;
        if (/(ad_?s?$|ad_?s?_|advert)/.test(lk) && /(enable|show|on|display)/.test(lk)) want = false;
        if (v !== want) { node[k] = want; changed = true; }
      } else if (typeof v === "number") {
        if (/(max|limit|quota|count|duration|seconds|size|friend)/.test(lk) && v < 1000) { node[k] = 9999; changed = true; }
      } else if (v !== null && typeof v === "object") {
        if (flipBools(v, depth + 1)) changed = true;
      }
    }
    return changed;
  }
  function patchRemoteConfig(obj) {
    var changed = false, k, i;
    if (!isObj(obj) || !isObj(obj.entries)) return false;
    var entries = obj.entries;
    for (k in entries) {
      if (!hasOwn(entries, k)) continue;
      var val = entries[k];
      if (typeof val !== "string") continue;
      var t = val.replace(/^\s+|\s+$/g, "");
      if (t === "false") { entries[k] = "true"; changed = true; log("rc bool flip", k); continue; }
      if (/^[\[{]/.test(t)) {
        try {
          var pv = JSON.parse(t);
          if (flipBools(pv, 0)) { entries[k] = JSON.stringify(pv); changed = true; log("rc json flip", k); }
        } catch (e) { log("rc json parse fail", k); }
      } else if (/^\d+$/.test(t) && /(max|limit|quota|count|duration|seconds|size|friend)/i.test(k)) {
        if (Number(t) < 1000) { entries[k] = "9999"; changed = true; log("rc num bump", k); }
      }
    }
    if (flag(K_ADD_RC, true)) {
      for (i = 0; i < RC_ADD.length; i++) {
        if (!hasOwn(entries, RC_ADD[i])) { entries[RC_ADD[i]] = "true"; changed = true; }
      }
    }
    if (changed) log("remoteconfig patched");
    return changed;
  }

  /* ---------- api.locketcamera.com ---------- */
  var LOCKET_LIST_RE = /(getFilters|getMomentOverlayRecommendations|getMomentViews|getRollcallHistory|createFilter|getFiltersV2|getOverlays|getStickers|getThemes|getEffects|getAvailableFilters)/i;
  var LOCKET_USER_RE = /(fetchUserV2|fetchUser|changeProfileInfo|getAccountInfo|getUserProfile|getProfile)/i;
  var LOCKET_SKIP_RE = /(getGroupsState|getGroupChatsUpdates|getGroupMessages|postMoment|getLatestMoment|markMomentAsViewed|setNotificationToken|setClientData|validateEmailAddress|updateLiveActivityStartToken|generateFilteredImage|verifyClient|wss_v2)/i;

  function patchLocket(url, obj) {
    var p = pathOf(url);
    if (LOCKET_SKIP_RE.test(p)) {
      log("locket skip (chat/upload/attest)", p);
      return false;
    }
    if (/getGoldFriends/i.test(p)) {
      var cg1 = deepWalk(obj, "item", 0);
      var cg2 = deepWalk(obj, "user", 0);
      if (cg1 || cg2) log("locket goldfriends unlocked", p);
      return cg1 || cg2;
    }
    if (LOCKET_LIST_RE.test(p)) {
      var c1 = deepWalk(obj, "item", 0);
      if (c1) log("locket list unlocked", p);
      return c1;
    }
    if (LOCKET_USER_RE.test(p)) {
      var c2 = deepWalk(obj, "user", 0);
      if (c2) log("locket user gold flags", p);
      return c2;
    }
    log("locket other path pass", p);
    return false;
  }

  /* ---------- cloud functions / cloud run ---------- */
  function patchCloudFunction(url, obj) {
    var changed = deepWalk(obj, "item", 0);
    if (changed) log("cloudfunction unlocked", pathOf(url));
    return changed;
  }



/* ================= PROFILE PREFS ENGINE (dth_profile v10.7) ================= */

  var PREF_KEYS = [
    "badge",
    "celebrity_badge",
    "theme",
    "selected_theme",
    "widget_theme",
    "selected_widget_theme",
    "camera_theme",
    "selected_camera_theme",
    "widget_frame",
    "widget_frame_id",
    "frame_id",
    "custom_widget_frame",
    "selected_widget_frame",
    "widget_frame_uid",
    "app_icon"
  ];

  var PREF_ALIASES = {
    widgetTheme: "widget_theme",
    cameraTheme: "camera_theme",
    widgetFrame: "widget_frame",
    widgetFrameId: "widget_frame_id",
    frameId: "frame_id",
    customWidgetFrame: "custom_widget_frame",
    selectedWidgetFrame: "selected_widget_frame",
    celebrityBadge: "celebrity_badge",
    appIcon: "app_icon"
  };

  var SKIP_TRAVERSE_KEYS = {
    friend: true,
    friends: true,
    friend_list: true,
    friends_list: true,
    friend_requests: true,
    incoming_friend_requests: true,
    outgoing_friend_requests: true,
    blocked_users: true,
    moments: true,
    moment: true,
    comments: true,
    reactions: true,
    celebrities: true,
    suggested_friends: true,
    suggestions: true,
    invites: true
  };

  var SELF_WRAPPER_KEYS = {
    "": true,
    result: true,
    data: true,
    user: true,
    profile: true,
    account: true,
    current_user: true
  };


  function extractFromObject(source, target) {
    if (!isObject(source)) return;
    var i;
    for (i = 0; i < PREF_KEYS.length; i++) {
      var k = PREF_KEYS[i];
      if (hasOwn(source, k) && source[k] !== undefined && source[k] !== null && source[k] !== "") {
        target[k] = source[k];
      }
    }
    for (var alias in PREF_ALIASES) {
      if (hasOwn(PREF_ALIASES, alias) && hasOwn(source, alias)) {
        var val = source[alias];
        if (val !== undefined && val !== null && val !== "") {
          var canon = PREF_ALIASES[alias];
          if (!hasOwn(target, canon)) {
            target[canon] = val;
          }
        }
      }
    }
  }

  function extractRequestPrefs(reqBody) {
    var prefs = {};
    if (!reqBody) return prefs;

    var parsed = null;
    if (typeof reqBody === "string") {
      try {
        if (typeof JSON !== "undefined") {
          parsed = JSON.parse(reqBody);
        }
      } catch (e) {
        parsed = null;
      }
    } else if (isObject(reqBody)) {
      parsed = reqBody;
    }

    if (isObject(parsed)) {
      extractFromObject(parsed, prefs);
      if (isObject(parsed.data)) {
        extractFromObject(parsed.data, prefs);
      }
      if (isObject(parsed.profile)) {
        extractFromObject(parsed.profile, prefs);
      }
      if (isObject(parsed.user)) {
        extractFromObject(parsed.user, prefs);
      }
      return prefs;
    }

    if (typeof reqBody === "string") {
      var pairs = reqBody.split("&");
      var i;
      for (i = 0; i < pairs.length; i++) {
        var kv = pairs[i].split("=");
        if (kv.length >= 2) {
          var rawKey = "";
          var rawVal = "";
          try {
            rawKey = decodeURIComponent(kv[0]);
            rawVal = decodeURIComponent(kv.slice(1).join("="));
          } catch (e2) {
            continue;
          }
          var matched = false;
          var j;
          for (j = 0; j < PREF_KEYS.length; j++) {
            if (PREF_KEYS[j] === rawKey) {
              matched = true;
              break;
            }
          }
          if (matched && rawVal !== "") {
            prefs[rawKey] = rawVal;
          } else if (hasOwn(PREF_ALIASES, rawKey) && rawVal !== "") {
            prefs[PREF_ALIASES[rawKey]] = rawVal;
          }
        }
      }
    }

    return prefs;
  }

  function hasAnyKeys(obj) {
    if (!isObject(obj)) return false;
    for (var k in obj) {
      if (hasOwn(obj, k)) return true;
    }
    return false;
  }

  function loadPersistedPrefs(uid) {
    var keysToTry = [];
    if (uid) {
      keysToTry.push("DTH_PROFILE_PREFS_" + uid);
    }
    keysToTry.push("DTH_PROFILE_PREFS_default");
    var i;
    for (i = 0; i < keysToTry.length; i++) {
      var raw = fStoreRead(keysToTry[i]);
      if (raw && typeof raw === "string") {
        try {
          if (typeof JSON !== "undefined") {
            var obj = JSON.parse(raw);
            if (isObject(obj)) return obj;
          }
        } catch (e) {}
      }
    }
    return {};
  }

  function savePersistedPrefs(uid, newPrefs) {
    if (!hasAnyKeys(newPrefs)) return loadPersistedPrefs(uid);
    var merged = loadPersistedPrefs(uid);
    for (var k in newPrefs) {
      if (hasOwn(newPrefs, k)) {
        merged[k] = newPrefs[k];
      }
    }
    if (typeof JSON !== "undefined") {
      var serialized = JSON.stringify(merged);
      if (uid) {
        fStoreWrite("DTH_PROFILE_PREFS_" + uid, serialized);
      }
      fStoreWrite("DTH_PROFILE_PREFS_default", serialized);
    }
    return merged;
  }

  function looksLikeUserObject(node) {
    return (
      hasOwn(node, "uid") ||
      hasOwn(node, "user_id") ||
      hasOwn(node, "username") ||
      hasOwn(node, "user_name") ||
      hasOwn(node, "first_name") ||
      hasOwn(node, "phone_number") ||
      hasOwn(node, "badge") ||
      hasOwn(node, "badge_tier") ||
      hasOwn(node, "is_gold") ||
      hasOwn(node, "show_badge") ||
      hasOwn(node, "widget_frame") ||
      hasOwn(node, "widget_frame_id") ||
      hasOwn(node, "theme")
    );
  }

  function applySelfFields(node, uid, prefs) {
    node.badge = (prefs && prefs.badge) ? prefs.badge : "locket_gold";
    node.badge_tier = "gold";
    node.show_badge = true;
    node.is_gold = true;
    node.has_badge = true;
    node.can_use_ai = true;
    node.has_ai_access = true;
    node.ai_enabled = true;
    node.can_use_filters = true;
    node.filter_access = true;
    node.can_use_themes = true;
    node.can_use_widget_themes = true;
    node.theme_access = true;
    node.ai_credits = DTH_AI_CREDITS;
    node.ai_quota = DTH_AI_CREDITS;
    node.credits = DTH_AI_CREDITS;

    // Never leave boolean unlocked_themes (Swift expects [String] if present)
    if (hasOwn(node, "unlocked_themes") && typeof node.unlocked_themes === "boolean") {
      delete node.unlocked_themes;
    }

    if (prefs) {
      var i;
      for (i = 0; i < PREF_KEYS.length; i++) {
        var pk = PREF_KEYS[i];
        if (hasOwn(prefs, pk) && prefs[pk] !== undefined && prefs[pk] !== null && prefs[pk] !== "") {
          node[pk] = prefs[pk];
        }
      }
    }

    if (uid && !node.uid && !node.user_id && looksLikeUserObject(node)) {
      node.uid = uid;
    }
  }

  function injectSelfProfile(node, parentKey, currentUserId, prefs) {
    if (!isObject(node)) return false;

    var keyStr = parentKey ? String(parentKey).toLowerCase() : "";
    if (keyStr && SKIP_TRAVERSE_KEYS[keyStr]) {
      return false;
    }

    var nodeUid = node.uid || node.user_id || node.id || "";
    var hasDifferentUid = currentUserId && nodeUid && String(nodeUid) !== String(currentUserId);
    var isSelfUidMatch = currentUserId && nodeUid && String(nodeUid) === String(currentUserId);

    var mutated = false;
    if (!hasDifferentUid) {
      var isWrapper = SELF_WRAPPER_KEYS[keyStr] === true;
      var shouldInjectHere = false;

      if (isSelfUidMatch) {
        shouldInjectHere = true;
      } else if (isWrapper && looksLikeUserObject(node)) {
        shouldInjectHere = true;
      } else if (keyStr === "user" || keyStr === "profile" || keyStr === "account" || keyStr === "current_user") {
        shouldInjectHere = true;
      }

      if (shouldInjectHere) {
        applySelfFields(node, currentUserId, prefs);
        mutated = true;
      }
    }

    for (var k in node) {
      if (!hasOwn(node, k)) continue;
      var childKey = String(k).toLowerCase();
      if (SKIP_TRAVERSE_KEYS[childKey]) continue;
      if (isObject(node[k])) {
        if (injectSelfProfile(node[k], k, currentUserId, prefs)) {
          mutated = true;
        }
      }
    }

    return mutated;
  }



/* ================= FILTER / AI ENGINE (dth_filter v11.11) ================= */

  var CONTEXT_KEY = "dth_last_filter_ctx";
  var CONTEXT_TTL_MS = 600000;

  // ===== v11.11 AI that: goi FLUX.1 Kontext tren Hugging Face Space =====
  var AI_ENABLED = true;
  var AI_TOKEN = (function () { var t = fStoreRead("dth_hf_token"); return t || ""; })();
  // Bản GitHub không nhúng token. Token đọc từ $persistentStore key dth_hf_token (hoặc dùng bản host sẵn).
  // Nhiều token (cách nhau bởi dấu phẩy) trong $persistentStore key "dth_hf_tokens" -> tự xoay vòng khi hết quota
  var AI_SPACE = "https://black-forest-labs-flux-1-kontext-dev.hf.space";
  var AI_STEPS = 20;
  var AI_CACHE_KEY = "dth_ai_out_cache";

  var AI_SUFFIX = " Keep the same person, identity, pose, framing, lighting and background unchanged.";

  var AI_ID_PROMPTS = {
    "pbf_ai_cyber": "Turn the photo into a cyberpunk neon look with glowing neon rim light and futuristic blue-magenta color grading.",
    "pbf_ai_anime": "Turn the person into a high quality anime illustration style with big expressive eyes and clean cel shading.",
    "pbf_ai_3d": "Turn the person into a cute 3D Pixar style character render with soft studio lighting.",
    "pbf_ai_oil": "Turn the photo into an oil painting with visible brush strokes and rich colors.",
    "pbf_ai_comic": "Turn the photo into a bold comic book pop-art illustration with thick outlines and halftone dots.",
    "pbf_ai_film": "Give the photo a warm vintage film look with soft grain and faded colors.",
    "pbf_ai_bw": "Convert the photo to a dramatic black and white portrait with strong contrast.",
    "pbf_ai_dream": "Give the photo a dreamy soft ethereal look with glowing haze and pastel light leaks.",
    "pbf_ai_sunset": "Give the photo a golden sunset mood with warm orange light and long shadows.",
    "pbf_ai_pink": "Give the photo a pink aesthetic look with soft pink tones and gentle glow.",
    "pbf_ai_noir": "Give the photo a moody film noir look in black and white with deep shadows.",
    "pbf_ai_holo": "Give the photo a holographic iridescent look with rainbow shimmer highlights.",
    "pbf_ai_pastel": "Give the photo a soft pastel look with low contrast and gentle colors.",
    "pbf_ai_fantasy": "Give the photo an epic fantasy look with magical glowing atmosphere.",
    "okay_wig": "Give the person a stylish realistic long wig hairstyle with natural hair texture.",
    "influencer": "Give the person a glamorous influencer makeover: flawless glowing skin, styled hair and flattering soft light.",
    "looks_maxxing": "Give the person a hyperbolically chiseled jawline and strongly emphasized cheekbones for an exaggerated looksmaxxed appearance.",
    "toothless": "Remove the person's teeth and give them a toothless smile.",
    "bye_brows": "Remove the person's eyebrows completely.",
    "blonde_bleached": "Dye the person's hair platinum blonde.",
    "beard": "Add a full realistic beard to the person's face.",
    "bob_cut": "Give the person a short bob haircut.",
    "buns": "Give the person a hairstyle with two space buns.",
    "tatted": "Add realistic tattoos on the person's visible skin.",
    "mohawk": "Give the person a mohawk hairstyle.",
    "princess": "Give the person an elegant princess hairstyle with a small tiara.",
    "disco_lights": "Add colorful disco party lights over the scene.",
    "cash_money": "Surround the person with flying dollar bills.",
    "happy_birthday": "Add a birthday party atmosphere with confetti and balloons around the person.",
    "cutesy": "Give the photo a super cute kawaii aesthetic with soft pink tones and sparkles.",
    "flower_crown": "Put a realistic flower crown on the person's head.",
    "love_bug": "Add floating little hearts around the person.",
    "wedding": "Give the person an elegant wedding outfit with soft bridal light.",
    "cowboy_cowgirl": "Put a cowboy hat on the person's head.",
    "giraffe": "Add a funny giraffe filter with giraffe ears and spots on the person.",
    "clown": "Make the person look like a clown with a red nose and clown makeup.",
    "leprechaun": "Give the person a green leprechaun hat and outfit.",
    "sweet_hearts": "Add cute pink candy hearts around the person.",
    "elf_cutout": "Give the person pointed elf ears.",
    "santa_cutout": "Give the person a red Santa hat and white beard.",
    "frosty": "Add a frosty icy blue winter effect with snowflakes around the person.",
    "rose_flower": "Add a beautiful red rose flower crown on the person's head."
  };

  function aiPromptFromId(filterId) {
    var id = trimStr(filterId).toLowerCase();
    if (!id) return "";
    if (hasOwn(AI_ID_PROMPTS, id)) return AI_ID_PROMPTS[id] + AI_SUFFIX;
    return "";
  }

  function resolveAiPrompt(dataNode, bodyObj, filterId) {
    var p = "";
    if (isPlainObject(dataNode)) {
      p = trimStr(dataNode.prompt || dataNode.user_input || dataNode.userInput || "");
    }
    if (!p && isPlainObject(bodyObj)) {
      p = trimStr(bodyObj.prompt || "");
    }
    if (p) return p;
    var fid = trimStr(filterId);
    if (fid.indexOf("dth_ai_") === 0) {
      var sp = readAiPrompt(fid);
      if (sp) return sp;
    }
    return aiPromptFromId(fid);
  }

  function aiCacheKey(imageUrl, prompt) {
    var s = trimStr(imageUrl) + "|" + trimStr(prompt);
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h.toString(36) + "_" + s.length;
  }

  function aiCacheGet(key) {
    var obj = parseJsonSafe(fStoreRead(AI_CACHE_KEY));
    if (!isPlainObject(obj)) return "";
    var hit = obj[key];
    if (!hit || typeof hit !== "string") return "";
    if (hit.indexOf("http") !== 0) return "";
    return hit;
  }

  function aiCachePut(key, url) {
    var obj = parseJsonSafe(fStoreRead(AI_CACHE_KEY));
    if (!isPlainObject(obj)) obj = {};
    obj[key] = url;
    var keys = Object.keys(obj);
    if (keys.length > 24) {
      delete obj[keys[0]];
    }
    fStoreWrite(AI_CACHE_KEY, JSON.stringify(obj));
  }

  function extractGradioResult(txt) {
    if (typeof txt !== "string" || !txt) return "";
    var lines = txt.split("\n");
    for (var i = 0; i < lines.length; i++) {
      var line = trimStr(lines[i]);
      if (line.indexOf("event:") === 0 && line.indexOf("complete") >= 0) {
        var next = trimStr(lines[i + 1] || "");
        if (next.indexOf("data:") === 0) {
          var arr = parseJsonSafe(next.slice(5));
          if (arr && arr[0] && (arr[0].url || arr[0].path)) {
            return String(arr[0].url || arr[0].path);
          }
        }
      }
    }
    var m = txt.match(/"url"\s*:\s*"([^"]+)"/);
    if (m && m[1]) {
      return m[1].replace(/\\u002F/g, "/").replace(/\\\//g, "/");
    }
    return "";
  }

  function aiFallback(cleanUrl, filterId, reason) {
    var lutUrl = buildWsrvLutUrl(cleanUrl, filterId) || cleanUrl;
    dthLog("AI_FAIL", filterId + " | " + String(reason || "").slice(0, 90));
    finish({ response: buildMock200Response(lutUrl, filterId) });
  }

  function aiTokenList() {
    var out = [];
    function push(t) {
      t = String(t || "").replace(/\s+/g, "");
      if (t && out.indexOf(t) < 0) out.push(t);
    }
    var raw = fStoreRead("dth_hf_tokens");
    if (raw) {
      var parts = String(raw).split(",");
      for (var i = 0; i < parts.length; i++) push(parts[i]);
    }
    push(AI_TOKEN);
    return out;
  }

  function runAiFilter(cleanUrl, prompt, filterId) {
    var ck = aiCacheKey(cleanUrl, prompt);
    var cached = aiCacheGet(ck);
    if (cached) {
      dthLog("AI_CACHE", filterId);
      return finish({ response: buildMock200Response(cached, filterId) });
    }
    var payload = JSON.stringify({
      data: [
        { path: cleanUrl, url: cleanUrl, orig_name: "in.jpg", meta: { _type: "gradio.FileData" } },
        prompt, 42, true, 2.5, AI_STEPS
      ]
    });
    var tokens = aiTokenList();
    var ti = 0;
    var lastReason = "";

    function tryNext() {
      if (ti >= tokens.length) {
        return aiFallback(cleanUrl, filterId, lastReason || "no hf token");
      }
      var tok = tokens[ti++];
      dthLog("AI_REQ", filterId + " | " + prompt.slice(0, 60) + " | tok#" + ti);
      $httpClient.post({
        url: AI_SPACE + "/gradio_api/call/infer",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + tok
        },
        body: payload,
        timeout: 60
      }, function (err, resp, data) {
        var j = parseJsonSafe(data);
        var evId = j && j.event_id;
        if (err || !evId) {
          lastReason = "call " + (err || String(data || "").slice(0, 80));
          return tryNext();
        }
        $httpClient.get({
          url: AI_SPACE + "/gradio_api/call/infer/" + evId,
          headers: { "Authorization": "Bearer " + tok },
          timeout: 200
        }, function (err2, resp2, sse) {
          var outUrl = extractGradioResult(sse);
          if (err2 || !outUrl) {
            lastReason = "sse " + (err2 || String(sse || "").slice(-120));
            return tryNext();
          }
          aiCachePut(ck, outUrl);
          dthLog("AI_OK", filterId + " | " + outUrl.slice(0, 90));
          finish({ response: buildMock200Response(outUrl, filterId) });
        });
      });
    }

    tryNext();
  }

  var STICKER_ID_MAP = {
    "stk_dio_disco": "disco_lights",
    "stk_dio_pm2": "locket",
    "stk_dio_cash": "cash_money",
    "stk_dio_wedding": "wedding",
    "stk_dio_cowboy": "cowboy_cowgirl",
    "stk_dio_looksmaxing": "looks_maxxing",
    "stk_dio_orange_wig": "okay_wig",
    "stk_dio_bleached_hair": "blonde_bleached",
    "stk_dio_bob": "bob_cut",
    "stk_dio_bearded": "beard",
    "stk_dio_elf": "elf_cutout",
    "stk_dio_santa": "santa_cutout",
    "stk_rose_flower": "rose_flower",
    "stk_dio_influencer": "influencer",
    "stk_dio_toothless": "toothless",
    "stk_dio_bye_brows": "bye_brows",
    "stk_dio_braces": "braces",
    "stk_dio_tatted": "tatted",
    "stk_dio_buns": "buns",
    "stk_dio_mohawk": "mohawk",
    "stk_dio_bowling_ball": "bowling_ball",
    "stk_dio_princess": "princess",
    "stk_dio_slimed": "slimed",
    "stk_dio_happy_birthday": "happy_birthday",
    "stk_dio_flower_crown": "flower_crown",
    "stk_dio_love_bug": "love_bug",
    "stk_dio_cutesy": "cutesy",
    "stk_dio_sticker_face": "sticker_face",
    "stk_dio_giraffe": "giraffe",
    "stk_dio_clown": "clown",
    "stk_dio_easter_bunny": "easter_bunney_cutout",
    "stk_dio_easter_chick": "easter_chick_cutout",
    "stk_dio_leprechaun": "leprechaun",
    "stk_dio_lucky": "lucky_face",
    "stk_dio_sweethearts": "sweet_hearts",
    "stk_dio_frosty": "frosty"
  };

  var LOCK_FALSE_KEYS = [
    "is_locked", "locked", "requires_gold", "require_gold", "gold_only",
    "is_gold_only", "paywall", "show_paywall", "show_upsell", "upsell",
    "blurred", "is_blurred", "isBlurred", "blur", "needs_gold", "requiresGold"
  ];

  var UNLOCK_TRUE_KEYS = [
    "can_view", "unlocked", "is_unlocked", "isUnlocked", "is_free",
    "free", "can_use_filter", "can_use_filters", "allowed"
  ];

  var CREDIT_KEYS = [
    "remaining_ai_credits", "remainingAiCredits",
    "ai_credits", "aiCredits",
    "ai_credits_remaining", "ai_generations_remaining",
    "free_ai_generations"
  ];

  var URL_KEYS = [
    "unblurred_url", "unlocked_url", "result_url", "transformed_image_url",
    "output_image_url", "outputImageUrl", "output_url", "outputUrl",
    "filtered_image_url", "filteredImageUrl", "image_url", "imageUrl",
    "input_url", "inputUrl", "photo_url", "photoUrl",
    "source_url", "sourceUrl", "original_url", "originalUrl",
    "media_url", "mediaUrl", "image", "url"
  ];

  var FILTER_ID_KEYS = [
    "filter_id", "filterId", "filter_uid", "filterUid",
    "uid", "id", "prompt", "filter", "name", "effect_id", "effectId"
  ];

  var FILTER_ENDPOINT_RE = /(?:generateFilteredImage|generateCameraFilter|createFilter|applyFilter|applyEffect|filterImage|generateLook|applyLook|generateAiFilter|aiFilter|applyAiFilter|faceFilter|applyFaceFilter|photobooth|generatePhotoBooth|makeover|generateMakeover)/i;


  function isPlainObject(val) {
    return val !== null && typeof val === "object" && Object.prototype.toString.call(val) === "[object Object]";
  }

  function trimStr(val) {
    return (typeof val === "string") ? val.replace(/^\s+|\s+$/g, "") : "";
  }

  function cloneHeaders(headers) {
    var out = {};
    if (!headers || typeof headers !== "object") return out;
    var keys = Object.keys(headers);
    for (var i = 0; i < keys.length; i++) {
      out[keys[i]] = headers[keys[i]];
    }
    return out;
  }

  function deleteHeaderCI(headers, targets) {
    if (!headers || typeof headers !== "object") return headers;
    var keys = Object.keys(headers);
    for (var i = 0; i < keys.length; i++) {
      var low = keys[i].toLowerCase();
      for (var j = 0; j < targets.length; j++) {
        if (low === targets[j]) {
          delete headers[keys[i]];
          break;
        }
      }
    }
    return headers;
  }

  function getHeaderCI(headers, target) {
    if (!headers || typeof headers !== "object") return "";
    var lowTarget = String(target || "").toLowerCase();
    var keys = Object.keys(headers);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === lowTarget) {
        return String(headers[keys[i]] || "");
      }
    }
    return "";
  }


  function fStoreRead(key) {
    var v = storeRead(String(key || ""));
    return (v === null || typeof v === "undefined") ? "" : String(v);
  }
  function fStoreWrite(key, val) {
    storeWrite(String(val), String(key || ""));
  }

  function normalizeImageUrl(raw) {
    var trimmed = trimStr(raw);
    if (!trimmed) return "";
    return trimmed.replace(/:443\//g, "/");
  }

  function isHttpUrl(val) {
    return typeof val === "string" && /^https?:\/\//i.test(val);
  }

  function parseJsonSafe(raw) {
    var trimmed = trimStr(raw);
    if (!trimmed) return null;
    var first = trimmed.charAt(0);
    if (first !== "{" && first !== "[") return null;
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      return null;
    }
  }

  function extractUrlFromPayload(obj) {
    if (!obj || typeof obj !== "object") return "";
    var buckets = [obj];
    if (isPlainObject(obj.data)) buckets.push(obj.data);
    if (isPlainObject(obj.result)) {
      buckets.push(obj.result);
      if (isPlainObject(obj.result.data)) buckets.push(obj.result.data);
    }
    if (isPlainObject(obj.input)) buckets.push(obj.input);
    if (isPlainObject(obj.payload)) buckets.push(obj.payload);
    if (isPlainObject(obj.data) && isPlainObject(obj.data.data)) buckets.push(obj.data.data);

    for (var b = 0; b < buckets.length; b++) {
      var node = buckets[b];
      for (var k = 0; k < URL_KEYS.length; k++) {
        var candidate = normalizeImageUrl(node[URL_KEYS[k]]);
        if (candidate && isHttpUrl(candidate)) {
          return candidate;
        }
      }
    }
    return "";
  }

  function extractFilterId(obj) {
    if (!obj || typeof obj !== "object") return "";
    var buckets = [];
    if (isPlainObject(obj.data)) buckets.push(obj.data);
    if (isPlainObject(obj.input)) buckets.push(obj.input);
    if (isPlainObject(obj.payload)) buckets.push(obj.payload);
    if (isPlainObject(obj.result)) {
      buckets.push(obj.result);
      if (isPlainObject(obj.result.data)) buckets.push(obj.result.data);
    }
    buckets.push(obj);

    for (var b = 0; b < buckets.length; b++) {
      var node = buckets[b];
      for (var k = 0; k < FILTER_ID_KEYS.length; k++) {
        var val = trimStr(node[FILTER_ID_KEYS[k]]);
        if (val) return val;
      }
    }
    return "";
  }

  function isFrameOverlayFilter(filterId) {
    var id = trimStr(filterId).toLowerCase();
    if (!id) return false;
    if (id === "frame_gold_vip") return true;
    var prefixes = ["frame_", "khung_", "pb_", "trend_", "cmt_"];
    for (var i = 0; i < prefixes.length; i++) {
      if (id.indexOf(prefixes[i]) === 0) return true;
    }
    return false;
  }

  function isColorLutFilter(filterId) {
    var id = trimStr(filterId).toLowerCase();
    if (!id) return false;
    var prefixes = ["cf_", "mt_", "photo_effect_", "lut_", "pbf_", "dth_ai_"];
    for (var i = 0; i < prefixes.length; i++) {
      if (id.indexOf(prefixes[i]) === 0) return true;
    }
    return false;
  }

  function isLocalFrameOrLut(filterId) {
    return isFrameOverlayFilter(filterId) || isColorLutFilter(filterId);
  }

  var PBF_AI_QUERIES = {
    "pbf_ai_cyber": "mod=1.05,1.55,210&con=12",
    "pbf_ai_anime": "mod=1.1,1.4,15&con=10&sharp=2",
    "pbf_ai_3d": "sharp=4&con=16&sat=1.35",
    "pbf_ai_oil": "blur=1&sharp=6&con=18&mod=1.05,1.25",
    "pbf_ai_comic": "con=28&sat=1.6&sharp=5",
    "pbf_ai_film": "filt=sepia&con=8",
    "pbf_ai_bw": "filt=greyscale&con=18&sharp=2",
    "pbf_ai_dream": "blur=2&mod=1.12,1.45,5",
    "pbf_ai_sunset": "mod=1.08,1.35,340&con=10",
    "pbf_ai_pink": "mod=1.05,1.4,320&tint=ff58d0",
    "pbf_ai_noir": "filt=greyscale&con=22&blur=1",
    "pbf_ai_holo": "mod=1.05,1.5,120&con=12&sharp=3",
    "pbf_ai_pastel": "mod=1.14,1.25,10&con=4",
    "pbf_ai_fantasy": "mod=1.1,1.5,260&con=12&sharp=3"
  };

  // Bo loc mat/AI goc cua Locket (sheet "Tao dien mao") - dung lam fallback khi server tu choi
  var NATIVE_FACE_LUT = {
    "okay_wig": "mod=1.08,1.45,45&con=10",
    "influencer": "mod=1.05,1.25,330&con=6&sharp=2",
    "looks_maxxing": "con=14&sharp=3",
    "toothless": "con=10&sat=0.9",
    "bye_brows": "con=8",
    "bowling_ball": "mod=1.02,0.85&con=6",
    "blonde_bleached": "mod=1.12,1.3,50&con=6",
    "beard": "con=12",
    "bob_cut": "mod=1.04,1.2,20",
    "buns": "mod=1.03,1.15,25",
    "tatted": "con=16&filt=greyscale",
    "mohawk": "con=18&sat=1.3",
    "braces": "sharp=4&con=8",
    "slimed": "mod=1.05,1.5,120&sat=1.4",
    "princess": "mod=1.06,1.3,300&con=6",
    "disco_lights": "mod=1.05,1.6,270&sat=1.4",
    "cash_money": "mod=1.05,1.35,110&sat=1.3",
    "happy_birthday": "mod=1.08,1.3,20&sat=1.3",
    "cutesy": "mod=1.08,1.2,340&con=4",
    "sticker_face": "con=10&sat=1.2",
    "flower_crown": "mod=1.05,1.3,80",
    "love_bug": "mod=1.08,1.3,350&tint=ff5080",
    "wedding": "mod=1.04,1.15,40&con=4",
    "cowboy_cowgirl": "mod=1.06,1.25,30&con=6",
    "giraffe": "mod=1.05,1.35,45&sat=1.3",
    "clown": "sat=1.6&con=10",
    "easter_bunney_cutout": "mod=1.05,1.25,330",
    "easter_chick_cutout": "mod=1.06,1.3,50",
    "bearded": "con=10",
    "leprechaun": "mod=1.06,1.4,110&sat=1.4",
    "lucky_face": "mod=1.05,1.4,120&sat=1.3",
    "sweet_hearts": "mod=1.08,1.3,340&tint=ff6080",
    "elf_cutout": "mod=1.05,1.35,120&sat=1.3",
    "santa_cutout": "mod=1.05,1.3,0&sat=1.2",
    "frosty": "mod=1.0,1.15,200&tint=90d0ff",
    "rose_flower": "mod=1.06,1.25,340&tint=ff6080"
  };

  function isNativeFaceFilter(filterId) {
    return hasOwn(NATIVE_FACE_LUT, trimStr(filterId).toLowerCase());
  }

  var AI_PROMPT_KEY = "dth_ai_prompt_map";

  var AI_PROMPT_LUT = [
    ["cyber", "mod=1.05,1.55,210&con=12"],
    ["anime", "mod=1.1,1.4,15&con=10&sharp=2"],
    ["3d", "sharp=4&con=16&sat=1.35"],
    ["oil", "blur=1&sharp=6&con=18&mod=1.05,1.25"],
    ["comic", "con=28&sat=1.6&sharp=5"],
    ["film", "filt=sepia&con=8"],
    ["retro", "filt=sepia&con=8"],
    ["vintage", "filt=sepia&con=8"],
    ["den trang", "filt=greyscale&con=18&sharp=2"],
    ["black", "filt=greyscale&con=18&sharp=2"],
    ["bw", "filt=greyscale&con=18&sharp=2"],
    ["dream", "blur=2&mod=1.12,1.45,5"],
    ["sunset", "mod=1.08,1.35,340&con=10"],
    ["hoang hon", "mod=1.08,1.35,340&con=10"],
    ["pink", "mod=1.05,1.4,320&tint=ff58d0"],
    ["hong", "mod=1.05,1.4,320&tint=ff58d0"],
    ["noir", "filt=greyscale&con=22&blur=1"],
    ["holo", "mod=1.05,1.5,120&con=12&sharp=3"],
    ["pastel", "mod=1.14,1.25,10&con=4"],
    ["fantasy", "mod=1.1,1.5,260&con=12&sharp=3"],
    ["wig", "mod=1.08,1.45,45&con=10"],
    ["toc", "mod=1.08,1.45,45&con=10"],
    ["hair", "mod=1.08,1.45,45&con=10"],
    ["influencer", "mod=1.05,1.25,330&con=6&sharp=2"],
    ["maxx", "con=14&sharp=3"],
    ["toothless", "con=10&sat=0.9"],
    ["bowling", "mod=1.02,0.85&con=6"],
    ["bleach", "mod=1.12,1.3,50&con=6"],
    ["blonde", "mod=1.12,1.3,50&con=6"],
    ["beard", "con=12"],
    ["rau", "con=12"],
    ["bob", "mod=1.04,1.2,20"],
    ["slime", "mod=1.05,1.5,120&sat=1.4"],
    ["princess", "mod=1.06,1.3,300&con=6"],
    ["cong chua", "mod=1.06,1.3,300&con=6"],
    ["disco", "mod=1.05,1.6,270&sat=1.4"],
    ["cash", "mod=1.05,1.35,110&sat=1.3"],
    ["money", "mod=1.05,1.35,110&sat=1.3"],
    ["tien", "mod=1.05,1.35,110&sat=1.3"],
    ["santa", "mod=1.05,1.3,0&sat=1.2"],
    ["clown", "sat=1.6&con=10"],
    ["cowboy", "mod=1.06,1.25,30&con=6"]
  ];

  function promptToLutQuery(prompt) {
    var p = trimStr(prompt).toLowerCase();
    for (var i = 0; i < AI_PROMPT_LUT.length; i++) {
      if (p.indexOf(AI_PROMPT_LUT[i][0]) >= 0) return AI_PROMPT_LUT[i][1];
    }
    return "mod=1.05,1.3,15&con=8";
  }

  function saveAiPrompt(fid, prompt) {
    if (!fid || !prompt) return;
    var map = parseJsonSafe(fStoreRead(AI_PROMPT_KEY));
    if (!isPlainObject(map)) map = {};
    map[fid] = prompt;
    var keys = Object.keys(map);
    if (keys.length > 20) delete map[keys[0]];
    fStoreWrite(AI_PROMPT_KEY, JSON.stringify(map));
  }

  function readAiPrompt(fid) {
    var map = parseJsonSafe(fStoreRead(AI_PROMPT_KEY));
    if (!isPlainObject(map)) return "";
    return trimStr(map[fid] || "");
  }

  function getWsrvLutQuery(filterId) {
    var id = trimStr(filterId).toLowerCase();
    if (!id) return "";
    if (id.indexOf("dth_ai_") === 0) {
      var savedPrompt = readAiPrompt(id);
      return savedPrompt ? promptToLutQuery(savedPrompt) : "mod=1.05,1.3,15&con=8";
    }
    if (hasOwn(PBF_AI_QUERIES, id)) return PBF_AI_QUERIES[id];
    if (hasOwn(NATIVE_FACE_LUT, id)) return NATIVE_FACE_LUT[id];
    if (id.indexOf("bw") >= 0 || id.indexOf("trang_den") >= 0 || id.indexOf("mono") >= 0) {
      return "filt=greyscale&con=12";
    }
    if (
      id.indexOf("film") >= 0 || id.indexOf("retro") >= 0 || id.indexOf("vintage") >= 0 ||
      id.indexOf("fj1") >= 0 || id.indexOf("kg3") >= 0 || id.indexOf("pl4") >= 0 ||
      id.indexOf("p40") >= 0 || id.indexOf("co_dien") >= 0 || id.indexOf("nau") >= 0 ||
      id.indexOf("ch3") >= 0 || id.indexOf("cafe") >= 0 || id.indexOf("nc6") >= 0
    ) {
      return "filt=sepia&con=5";
    }
    if (
      id.indexOf("pastel") >= 0 || id.indexOf("cr2") >= 0 || id.indexOf("pk3") >= 0 ||
      id.indexOf("pa5") >= 0 || id.indexOf("lv7") >= 0 || id.indexOf("hong_milk") >= 0 ||
      id.indexOf("glow") >= 0 || id.indexOf("dewy") >= 0 || id.indexOf("nd6") >= 0 ||
      id.indexOf("nhat") >= 0
    ) {
      return "mod=1.05,0.88";
    }
    if (
      id.indexOf("ms6") >= 0 || id.indexOf("mt4") >= 0 || id.indexOf("hk9") >= 0 ||
      id.indexOf("ss1") >= 0 || id.indexOf("se1") >= 0 || id.indexOf("ap5") >= 0 ||
      id.indexOf("am_ap") >= 0 || id.indexOf("am_mat_ong") >= 0 || id.indexOf("lo_sang") >= 0
    ) {
      return "mod=1.04,1.12,15";
    }
    if (
      id.indexOf("sn8") >= 0 || id.indexOf("cc3") >= 0 || id.indexOf("ab2") >= 0 ||
      id.indexOf("y2k") >= 0 || id.indexOf("bh5") >= 0 || id.indexOf("tl2") >= 0 ||
      id.indexOf("dk7") >= 0 || id.indexOf("vt8") >= 0 || id.indexOf("je2") >= 0 ||
      id.indexOf("bl4") >= 0 || id.indexOf("dem_xanh") >= 0 || id.indexOf("mat_lanh") >= 0 ||
      id.indexOf("blue_hour") >= 0 || id.indexOf("tim_y2k") >= 0 || id.indexOf("cinema") >= 0
    ) {
      return "mod=0.98,0.92,195";
    }
    return "mod=1.03,1.18";
  }

  function buildWsrvLutUrl(cleanUrl, filterId) {
    if (!cleanUrl || !isHttpUrl(cleanUrl) || cleanUrl.indexOf("https://wsrv.nl/") === 0) return "";
    var lutQuery = getWsrvLutQuery(filterId);
    if (!lutQuery) return "";
    return "https://wsrv.nl/?url=" + encodeURIComponent(cleanUrl) + "&w=1080&h=1080&fit=cover&" + lutQuery + "&output=jpg&q=90";
  }

  function saveFilterContext(imageUrl, filterId) {
    var clean = normalizeImageUrl(imageUrl);
    if (!clean || !isHttpUrl(clean)) return;
    fStoreWrite(CONTEXT_KEY, JSON.stringify({
      imageUrl: clean,
      filterId: trimStr(filterId),
      ts: Date.now()
    }));
  }

  function readFilterContext() {
    var raw = fStoreRead(CONTEXT_KEY);
    var obj = parseJsonSafe(raw);
    if (!isPlainObject(obj)) return null;
    var img = normalizeImageUrl(obj.imageUrl);
    if (!img || !isHttpUrl(img)) return null;
    return {
      imageUrl: img,
      filterId: trimStr(obj.filterId),
      ts: Number(obj.ts || 0)
    };
  }

  function buildSuccessPayload(url, filterId) {
    var cleanUrl = normalizeImageUrl(url);
    var fid = trimStr(filterId) || "custom_filter";
    return {
      ok: true,
      result: {
        status: 200,
        success: true,
        filter_id: fid,
        filterId: fid,
        is_blurred: false,
        isBlurred: false,
        requires_gold: false,
        requiresGold: false,
        remaining_ai_credits: DTH_AI_CREDITS,
        ai_credits: DTH_AI_CREDITS,
        outputUrl: cleanUrl,
        output_url: cleanUrl,
        output_image_url: cleanUrl,
        outputImageUrl: cleanUrl,
        url: cleanUrl,
        imageUrl: cleanUrl,
        image_url: cleanUrl,
        filtered_image_url: cleanUrl,
        filteredImageUrl: cleanUrl,
        data: {
          status: 200,
          success: true,
          filter_id: fid,
          filterId: fid,
          outputUrl: cleanUrl,
          output_url: cleanUrl,
          output_image_url: cleanUrl,
          outputImageUrl: cleanUrl,
          url: cleanUrl,
          imageUrl: cleanUrl,
          image_url: cleanUrl,
          filtered_image_url: cleanUrl,
          filteredImageUrl: cleanUrl
        }
      }
    };
  }

  function buildMock200Response(url, filterId) {
    return {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-cache, no-store"
      },
      body: JSON.stringify(buildSuccessPayload(url, filterId))
    };
  }

  function responseStatus200() {
    return (typeof $task !== "undefined") ? "HTTP/1.1 200 OK" : 200;
  }

  function buildCreateFilterMock(bodyObj) {
    var data = (isPlainObject(bodyObj) && isPlainObject(bodyObj.data)) ? bodyObj.data : (isPlainObject(bodyObj) ? bodyObj : {});
    var style = trimStr(data.style) || "cutout";
    var userInput = trimStr(data.user_input) || trimStr(data.userInput) || trimStr(data.prompt) || trimStr(data.name) || "";
    var seed = (userInput + "|" + style + "|" + Math.floor(Date.now() / 1000));
    var h = 0;
    for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    var fid = "dth_ai_" + h.toString(36);
    saveAiPrompt(fid, userInput);
    var now = Date.now();
    var filter = {
      id: fid, filter_id: fid, filterId: fid, uid: fid,
      name: userInput || "dth filter",
      title: userInput || "dth filter",
      prompt: userInput,
      user_input: userInput,
      style: style,
      is_ai: true, isAi: true, ai: true,
      is_free: true,
      requires_gold: false, requiresGold: false,
      is_blurred: false, isBlurred: false,
      is_locked: false, locked: false,
      status: "ready", state: "ready", ready: true,
      created_at: now, createdAt: now,
      remaining_ai_credits: DTH_AI_CREDITS, ai_credits: DTH_AI_CREDITS
    };
    var payload = {
      ok: true,
      success: true,
      status: 200,
      filter: filter,
      filter_id: fid, filterId: fid,
      data: { status: 200, success: true, filter: filter, filter_id: fid, filterId: fid },
      result: {
        status: 200, success: true,
        filter_id: fid, filterId: fid,
        filter: filter,
        data: { status: 200, success: true, filter: filter, filter_id: fid, filterId: fid }
      }
    };
    return {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-cache, no-store"
      },
      body: JSON.stringify(payload)
    };
  }


  // ===== v11.9 createFilter / getFilters mock =====
  var CF_KEY = "dth_cf_last";
  var CF_LIST_KEY = "dth_cf_list";
  var CF_MAX = 30;
  function dthLog(kind, extra) {
    // v14: chỉ ghi console (bật lg_log=1), không gửi dữ liệu ra server ngoài nữa
    try { log(String(kind), String(extra || "")); } catch (e) {}
  }

  function cfHex(n) {
    var out = "";
    while (out.length < n) out += Math.floor(Math.random() * 16).toString(16);
    return out;
  }

  function cfShortName(t) {
    var s = trimStr(String(t || "")).replace(/\s+/g, " ");
    if (s.length > 24) s = s.slice(0, 24) + "…";
    return s || "Diện mạo của tôi";
  }

  function cfLoadList() {
    var arr = parseJsonSafe(fStoreRead(CF_LIST_KEY));
    return (Object.prototype.toString.call(arr) === "[object Array]") ? arr : [];
  }

  function cfSaveList(arr) {
    if (arr.length > CF_MAX) arr = arr.slice(arr.length - CF_MAX);
    fStoreWrite(CF_LIST_KEY, JSON.stringify(arr));
  }

  function buildCreateFilterFilter(id, input, style) {
    var nm = cfShortName(input);
    var colors = ["#F7B731", "#FF6FA5"];
    var now = Date.now();
    return {
      uid: id, id: id, name: nm, title: { en: nm, vi: nm },
      prompt: String(input || ""), user_input: String(input || ""), userInput: String(input || ""),
      style: style, filterType: style, filter_type: style, type: "normal",
      overlay: false, is_ai: true, isAI: true, user_created: true, userCreated: true,
      is_custom: true, isCustom: true,
      is_free: true, requires_gold: false, requiresGold: false, is_locked: false, locked: false,
      tintColor: colors[0], colors: colors, captureButtonColors: colors, textColor: "#FFFFFF",
      icon: { url: "", iconUrl: "", sfSymbol: "sparkles", symbol: "sparkles", emoji: "✨" },
      productUrl: null, referenceImages: [],
      created_at: now, createdAt: now
    };
  }

  function buildCreateFilterResult() {
    var pend = parseJsonSafe(fStoreRead(CF_KEY)) || {};
    var input = trimStr(pend.i || "");
    var style = trimStr(pend.s || "") || "cutout";
    var fid = trimStr(pend.fid || "");
    if (!fid || fid.indexOf("dth_ai_") !== 0) {
      fid = "dth_ai_" + Math.floor(Date.now() / 1000).toString(36) + cfHex(6);
      pend.fid = fid;
      fStoreWrite(CF_KEY, JSON.stringify(pend));
    }
    saveAiPrompt(fid, input);
    var f = buildCreateFilterFilter(fid, input, style);
    var list = cfLoadList();
    var exists = false;
    for (var i = 0; i < list.length; i++) { if (list[i] && list[i].id === fid) exists = true; }
    if (!exists) { list.push(f); cfSaveList(list); }
    var data = { filter: f, filter_id: fid, id: fid, uid: fid };
    for (var k in f) { if (hasOwn(f, k)) data[k] = f[k]; }
    return { result: { status: 200, data: data, filter: f } };
  }


  function handleFilterRequest(req) {
    var rawBody = (req && typeof req.body === "string") ? req.body : "";
    var bodyObj = parseJsonSafe(rawBody);
    var reqUrlStr = String((req && req.url) || "");

    // 0. createFilter (tao dien mao AI tu prompt) -> chi luu prompt/style, de response thay thanh cong
    if (/\/createFilter(\?|$)/i.test(reqUrlStr)) {
      var cfData = (isPlainObject(bodyObj) && isPlainObject(bodyObj.data)) ? bodyObj.data : (isPlainObject(bodyObj) ? bodyObj : {});
      var cfInput = trimStr(cfData.user_input || cfData.userInput || cfData.prompt || cfData.name || "");
      var cfStyle = trimStr(cfData.style || cfData.filter_type || cfData.filterType || "cutout") || "cutout";
      fStoreWrite(CF_KEY, JSON.stringify({ t: Date.now(), i: cfInput, s: cfStyle, fid: "" }));
      dthLog("CF_REQ", cfInput + " | " + cfStyle);
      return finish({});
    }

    if (!isPlainObject(bodyObj)) return finish({});

    var dataNode = isPlainObject(bodyObj.data) ? bodyObj.data : bodyObj;
    var rawUrl = extractUrlFromPayload(bodyObj);
    var cleanUrl = normalizeImageUrl(rawUrl);
    var filterId = extractFilterId(bodyObj);

    if (cleanUrl) {
      saveFilterContext(cleanUrl, filterId);
    }

    // 1A. Khung PhotoBooth / Overlay don (vd: frame_gold_vip) -> tra HTTP 200 tuc thi <10ms
    if (isFrameOverlayFilter(filterId) && cleanUrl && isHttpUrl(cleanUrl)) {
      return finish({ response: buildMock200Response(cleanUrl, filterId) });
    }

    // 1A-AI. Filter AI -> goi FLUX Kontext tren HF Space (async)
    if (AI_ENABLED && cleanUrl && isHttpUrl(cleanUrl)) {
      var aiPrompt = resolveAiPrompt(dataNode, bodyObj, filterId);
      if (aiPrompt) {
        return runAiFilter(cleanUrl, aiPrompt, filterId);
      }
    }

    // 1B. Bo loc mau (cf_*, mt_*, photo_effect_*, dth_ai_*) -> tra thang URL wsrv.nl
    if (isColorLutFilter(filterId) && cleanUrl && isHttpUrl(cleanUrl)) {
      var wsrvUrl = buildWsrvLutUrl(cleanUrl, filterId) || cleanUrl;
      saveFilterContext(wsrvUrl, filterId);
      dthLog("LUT_REQ", filterId + " -> " + wsrvUrl.slice(0, 90));
      return finish({ response: buildMock200Response(wsrvUrl, filterId) });
    }

    // 2. Chuan hoa :443/ va map stk_dio_* truoc khi forward AI filter len server Locket
    var modified = false;
    if (cleanUrl) {
      var urlFields = ["image_url", "imageUrl", "input_url", "inputUrl", "photo_url", "photoUrl", "url"];
      for (var uf = 0; uf < urlFields.length; uf++) {
        var fn = urlFields[uf];
        if (typeof dataNode[fn] === "string" && dataNode[fn].indexOf(":443/") >= 0) {
          dataNode[fn] = normalizeImageUrl(dataNode[fn]);
          modified = true;
        }
        if (typeof bodyObj[fn] === "string" && bodyObj[fn].indexOf(":443/") >= 0) {
          bodyObj[fn] = normalizeImageUrl(bodyObj[fn]);
          modified = true;
        }
      }
    }

    if (filterId && hasOwn(STICKER_ID_MAP, filterId)) {
      var mappedId = STICKER_ID_MAP[filterId];
      if (typeof dataNode.filter_id === "string") dataNode.filter_id = mappedId;
      if (typeof dataNode.filterId === "string") dataNode.filterId = mappedId;
      if (typeof dataNode.prompt === "string" || dataNode.prompt === undefined) dataNode.prompt = mappedId;
      dataNode.filter_type = "normal";
      dataNode.filterType = "normal";
      modified = true;
    }

    if (!modified) return finish({});

    var reqHeaders = cloneHeaders(req.headers);
    deleteHeaderCI(reqHeaders, ["content-length"]);
    return finish({
      headers: reqHeaders,
      body: JSON.stringify(bodyObj)
    });
  }


  function unblurNode(node, fallbackUrl, isFilterEndpoint, depth) {
    if (depth > 24 || node === null || typeof node !== "object") return false;
    var changed = false;

    if (Object.prototype.toString.call(node) === "[object Array]") {
      for (var i = 0; i < node.length; i++) {
        if (unblurNode(node[i], fallbackUrl, isFilterEndpoint, depth + 1)) changed = true;
      }
      return changed;
    }

    var wasBlurred = (node.is_blurred === true || node.isBlurred === true || node.blurred === true || node.blur === true);

    for (var lf = 0; lf < LOCK_FALSE_KEYS.length; lf++) {
      var lk = LOCK_FALSE_KEYS[lf];
      if (hasOwn(node, lk) && node[lk] !== false) {
        node[lk] = false;
        changed = true;
      }
    }

    for (var ut = 0; ut < UNLOCK_TRUE_KEYS.length; ut++) {
      var uk = UNLOCK_TRUE_KEYS[ut];
      if (hasOwn(node, uk) && node[uk] !== true) {
        node[uk] = true;
        changed = true;
      }
    }

    for (var ck = 0; ck < CREDIT_KEYS.length; ck++) {
      var crKey = CREDIT_KEYS[ck];
      if (hasOwn(node, crKey)) {
        var targetVal = (typeof node[crKey] === "string") ? String(DTH_AI_CREDITS) : DTH_AI_CREDITS;
        if (node[crKey] !== targetVal) {
          node[crKey] = targetVal;
          changed = true;
        }
      }
    }

    var cleanCandidate = "";
    for (var u = 0; u < URL_KEYS.length; u++) {
      var uKey = URL_KEYS[u];
      if (typeof node[uKey] === "string") {
        var norm = normalizeImageUrl(node[uKey]);
        if (norm !== node[uKey]) {
          node[uKey] = norm;
          changed = true;
        }
        if (!cleanCandidate && isHttpUrl(norm)) {
          cleanCandidate = norm;
        }
      }
    }
    if (!cleanCandidate && fallbackUrl) cleanCandidate = fallbackUrl;

    if (cleanCandidate) {
      if (hasOwn(node, "blurred_url") && node.blurred_url !== cleanCandidate) {
        node.blurred_url = cleanCandidate;
        changed = true;
      }
      if (hasOwn(node, "blurred_image_url") && node.blurred_image_url !== cleanCandidate) {
        node.blurred_image_url = cleanCandidate;
        changed = true;
      }
      if (wasBlurred && hasOwn(node, "preview_url") && node.preview_url !== cleanCandidate) {
        node.preview_url = cleanCandidate;
        changed = true;
      }
    }

    if (isFilterEndpoint && depth >= 0 && (hasOwn(node, "output_url") || hasOwn(node, "outputUrl") || hasOwn(node, "image_url") || hasOwn(node, "imageUrl"))) {
      if (node.is_blurred !== false) { node.is_blurred = false; changed = true; }
      if (node.requires_gold !== false) { node.requires_gold = false; changed = true; }
      if (node.remaining_ai_credits !== DTH_AI_CREDITS) { node.remaining_ai_credits = DTH_AI_CREDITS; changed = true; }
    }

    var keys = Object.keys(node);
    for (var k = 0; k < keys.length; k++) {
      var child = node[keys[k]];
      if (child !== null && typeof child === "object") {
        if (unblurNode(child, fallbackUrl, isFilterEndpoint, depth + 1)) changed = true;
      }
    }

    return changed;
  }

  function parseNumericStatus(resp) {
    if (!resp || typeof resp !== "object") return 200;
    if (resp.statusCode !== undefined && resp.statusCode !== null) {
      var nCode = Number(resp.statusCode);
      if (!isNaN(nCode) && nCode > 0) return nCode;
    }
    if (typeof resp.status === "number") return resp.status;
    if (typeof resp.status === "string") {
      var m = resp.status.match(/\b([1-5]\d{2})\b/);
      if (m) return Number(m[1]);
    }
    return 200;
  }


  function handleFilterResponse(req, resp) {
    var url = String((req && req.url) || "");

    // 0A. createFilter -> luon thay bang ket qua thanh cong (server that tra 403 "Feature not enabled")
    if (/\/createFilter(\?|$)/i.test(url)) {
      var cfRes = buildCreateFilterResult();
      dthLog("CF_RES", "mock fid=" + cfRes.result.data.filter_id);
      return finish({ body: JSON.stringify(cfRes) });
    }

    // 0B. getFilters -> them cac bo loc da tao vao danh sach tra ve
    if (/\/getFilters(\?|$)/i.test(url)) {
      var gj = parseJsonSafe(resp && resp.body);
      if (!isPlainObject(gj)) gj = {};
      if (!isPlainObject(gj.result)) gj.result = { status: 200 };
      if (!isPlainObject(gj.result.data)) gj.result.data = {};
      var curList = (Object.prototype.toString.call(gj.result.data.filters) === "[object Array]") ? gj.result.data.filters : [];
      var mineList = cfLoadList().slice().reverse();
      var haveIds = {};
      for (var hi = 0; hi < curList.length; hi++) { if (curList[hi] && curList[hi].id) haveIds[curList[hi].id] = 1; }
      var mergedList = [];
      for (var mi = 0; mi < mineList.length; mi++) { if (mineList[mi] && mineList[mi].id && !haveIds[mineList[mi].id]) mergedList.push(mineList[mi]); }
      gj.result.data.filters = mergedList.concat(curList);
      if (Object.prototype.toString.call(gj.result.data.friend_filters) !== "[object Array]") gj.result.data.friend_filters = [];
      if (!gj.result.status) gj.result.status = 200;
      return finish({ body: JSON.stringify(gj) });
    }
    var isFilterEndpoint = FILTER_ENDPOINT_RE.test(url);
    var status = parseNumericStatus(resp);

    var reqObj = parseJsonSafe((req && typeof req.body === "string") ? req.body : "");
    var ctx = readFilterContext();
    var ctxFresh = (ctx && (!ctx.ts || (Date.now() - ctx.ts) <= CONTEXT_TTL_MS)) ? ctx : null;

    var fallbackUrl = extractUrlFromPayload(reqObj) || (ctxFresh ? ctxFresh.imageUrl : (ctx ? ctx.imageUrl : ""));
    var fallbackFilterId = extractFilterId(reqObj) || (ctxFresh ? ctxFresh.filterId : (ctx ? ctx.filterId : ""));

    var parsed = parseJsonSafe(resp.body);
    var hasErrorObj = isPlainObject(parsed) && (
      parsed.error !== undefined ||
      parsed.errors !== undefined ||
      parsed.payment_required === true ||
      parsed.success === false ||
      (isPlainObject(parsed.result) && (parsed.result.error !== undefined || parsed.result.errors !== undefined || parsed.result.success === false))
    );
    var respOutputUrl = extractUrlFromPayload(parsed);

    // 2. Luoi boc thep: Bat MOI ma loi >=400, JSON error, body hong, hoac thieu URL anh tra ve
    if (isFilterEndpoint && (status >= 400 || hasErrorObj || !parsed || !respOutputUrl)) {
      var resolvedUrl = respOutputUrl || fallbackUrl;
      if (resolvedUrl) {
        var resolvedFilterId = extractFilterId(parsed) || fallbackFilterId;
        var _rfidLow = String(resolvedFilterId).toLowerCase();
        if (isNativeFaceFilter(resolvedFilterId) || _rfidLow.indexOf("pbf_ai_") === 0 || _rfidLow.indexOf("dth_ai_") === 0) {
          var fallbackLut = buildWsrvLutUrl(resolvedUrl, resolvedFilterId);
          if (fallbackLut) resolvedUrl = fallbackLut;
        }
        var headersFix = cloneHeaders(resp.headers);
        deleteHeaderCI(headersFix, ["content-length", "content-encoding", "transfer-encoding", "etag"]);
        headersFix["Content-Type"] = "application/json; charset=utf-8";
        headersFix["Cache-Control"] = "no-cache, no-store";
        dthLog("IMG_FIX", resolvedFilterId + " | " + String(resolvedUrl).slice(0, 100));
        return finish({
          status: responseStatus200(),
          headers: headersFix,
          body: JSON.stringify(buildSuccessPayload(resolvedUrl, resolvedFilterId))
        });
      }
      return finish({});
    }

    if (!parsed || typeof parsed !== "object") return finish({});

    var changed = unblurNode(parsed, fallbackUrl, isFilterEndpoint, 0);

    if (isFilterEndpoint) {
      if (!isPlainObject(parsed.result)) {
        parsed = buildSuccessPayload(respOutputUrl || fallbackUrl, fallbackFilterId);
        changed = true;
      } else {
        if (parsed.result.status !== 200) { parsed.result.status = 200; changed = true; }
        if (parsed.result.success !== true) { parsed.result.success = true; changed = true; }
        if (parsed.result.is_blurred !== false) { parsed.result.is_blurred = false; changed = true; }
        if (parsed.result.requires_gold !== false) { parsed.result.requires_gold = false; changed = true; }
        if (parsed.result.remaining_ai_credits !== DTH_AI_CREDITS) { parsed.result.remaining_ai_credits = DTH_AI_CREDITS; changed = true; }
      }
    }

    if (!changed && status < 400) return finish({});

    var respHeaders = cloneHeaders(resp.headers);
    deleteHeaderCI(respHeaders, ["content-length", "content-encoding", "transfer-encoding", "etag"]);
    respHeaders["Content-Type"] = "application/json; charset=utf-8";

    var out = {
      headers: respHeaders,
      body: JSON.stringify(parsed)
    };
    if (status >= 400) {
      out.status = responseStatus200();
    }
    return finish(out);
  }



  /* ================================================================
   * DISPATCHER  (v13)
   *   api.locketcamera.com :
   *     createFilter              -> mock tạo diện mạo AI
   *     getFilters                -> chèn filter tự tạo + mở khoá item
   *     generateFilteredImage/... -> AI FLUX Kontext (HF) + LUT fallback + unblur
   *     changeProfileInfo/fetchUser... -> profile prefs (badge, widget frame) + gold flags
   *     còn lại                   -> gold unlock (v12)
   *   host khác (revenuecat / auth / firestore / remoteconfig / cloudfn) -> gold (v12)
   *   *.hf.space /gradio_api/file=  -> thêm Authorization token để tải ảnh kết quả
   * ================================================================ */
  var PROFILE_PATH_RE = /^(?:[^?#]*\/)?(?:changeProfileInfo|fetchUserV2|fetchUser|getAccountInfo|getUserProfile)(?:\/|\?|$)/i;

  function respStatusOf(resp) {
    if (!resp || typeof resp !== "object") return 200;
    if (resp.status !== undefined && resp.status !== null) {
      var n = Number(resp.status);
      if (!isNaN(n) && n > 0) return n;
    }
    if (typeof resp.statusCode === "number") return resp.statusCode;
    if (typeof resp.statusCode === "string") {
      var m = resp.statusCode.match(/\b(\d{3})\b/);
      if (m) return Number(m[1]);
    }
    return 200;
  }

  function respBodyJson(resp) {
    var raw = resp ? resp.body : null;
    if (raw === undefined || raw === null || raw === "") return null;
    if (typeof raw === "object") return raw;
    if (typeof raw !== "string") return null;
    var t = raw.replace(/^\s+|\s+$/g, "");
    if (t.charAt(0) !== "{" && t.charAt(0) !== "[") return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  /* ---- getFilters: chèn filter người dùng tự tạo + mở khoá toàn bộ item ---- */
  function emptyGetFiltersPayload() {
    return {
      result: {
        status: 200,
        success: true,
        data: { filters: [], friend_filters: [] }
      }
    };
  }

  function handleGetFiltersResponse(url, resp, status) {
    var gj = (status >= 400) ? null : respBodyJson(resp);
    var changed = false;
    if (status >= 400) {
      gj = emptyGetFiltersPayload();
      changed = true;
      dthLog("GF_MOCK", "status=" + status);
    } else if (!gj || typeof gj !== "object") {
      // body rỗng / không phải JSON -> giữ nguyên như cũ
      return finish({});
    }
    if (isObj(gj) && !isArr(gj.result) && gj.result !== undefined && gj.result !== null && !isObj(gj.result)) {
      gj.result = { status: 200 }; changed = true;
    }
    if (isObj(gj) && (gj.result === undefined || gj.result === null)) { gj.result = { status: 200 }; changed = true; }
    if (isObj(gj) && isObj(gj.result)) {
      if (!isObj(gj.result.data)) { gj.result.data = {}; changed = true; }
      var curList = isArr(gj.result.data.filters) ? gj.result.data.filters : [];
      var mineList = cfLoadList().slice().reverse();
      var haveIds = {};
      for (var hi = 0; hi < curList.length; hi++) {
        if (curList[hi] && curList[hi].id) haveIds[curList[hi].id] = 1;
      }
      var mergedList = [];
      for (var mi = 0; mi < mineList.length; mi++) {
        if (mineList[mi] && mineList[mi].id && !haveIds[mineList[mi].id]) mergedList.push(mineList[mi]);
      }
      if (mergedList.length) { gj.result.data.filters = mergedList.concat(curList); changed = true; }
      if (!isArr(gj.result.data.friend_filters)) { gj.result.data.friend_filters = []; changed = true; }
      if (!gj.result.status) { gj.result.status = 200; changed = true; }
    }
    if (deepWalk(gj, "item", 0)) { changed = true; log("locket list unlocked", pathOf(url)); }
    if (!changed) return finish({});
    var gfOut = { headers: cleanHeaders(resp && resp.headers), body: JSON.stringify(gj) };
    if (status >= 400 || !resp || !resp.headers) {
      gfOut.status = 200;
      gfOut.headers["Content-Type"] = "application/json; charset=utf-8";
      gfOut.headers["Cache-Control"] = "no-cache, no-store";
    }
    return finish(gfOut);
  }

  /* ---- profile: badge / widget frame / theme prefs + gold flags ---- */
  function handleProfileResponse(url, req, resp, status) {
    if (status >= 400) return finish({});
    var obj = respBodyJson(resp);
    if (!obj || typeof obj !== "object") return finish({});
    var uid = selfUidFromReq();
    var prefs = loadPersistedPrefs(uid);
    var changed = false;
    if (injectSelfProfile(obj, "", uid, prefs)) changed = true;
    if (!changed && /changeProfileInfo/i.test(url)) {
      if (isObj(obj.result) && isObj(obj.result.data)) { applySelfFields(obj.result.data, uid, prefs); changed = true; }
      else if (isObj(obj.result)) { applySelfFields(obj.result, uid, prefs); changed = true; }
      else if (isObj(obj.data)) { applySelfFields(obj.data, uid, prefs); changed = true; }
      else { applySelfFields(obj, uid, prefs); changed = true; }
    }
    if (deepWalk(obj, "user", 0)) changed = true;
    if (!changed) return finish({});
    return finish({ headers: cleanHeaders(resp.headers), body: JSON.stringify(obj) });
  }

  function handleLocketResponse(url, req, resp) {
    var status = respStatusOf(resp);

    // App Check: verifyClient 4xx -> trả 200 {} để app đi tiếp
    if (status >= 400 && /verifyClient/i.test(url)) {
      log("appcheck verifyClient", status, "-> 200 {}");
      return finish({ status: 200, headers: { "content-type": "application/json" }, body: "{}" });
    }

    // createFilter -> luôn trả về filter AI thành công (kèm status 200, server thật hay trả 403)
    if (/\/createFilter(\?|$)/i.test(url)) {
      var cfRes = buildCreateFilterResult();
      dthLog("CF_RES", "mock fid=" + cfRes.result.data.filter_id);
      return finish({
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-cache, no-store"
        },
        body: JSON.stringify(cfRes)
      });
    }

    // getFilters -> chèn filter tự tạo + mở khoá
    if (/\/getFilters(?:V2)?(\?|$)/i.test(url)) {
      return handleGetFiltersResponse(url, resp, status);
    }

    // các endpoint filter / PhotoBooth / AI -> engine v11.11 (AI, LUT, unblur, fallback lỗi)
    if (FILTER_ENDPOINT_RE.test(url)) {
      return handleFilterResponse(req, resp);
    }

    // profile / user endpoints -> prefs + gold
    var p = pathOf(url);
    if (PROFILE_PATH_RE.test(p)) {
      return handleProfileResponse(url, req, resp, status);
    }

    // còn lại trên api.locketcamera.com -> gold engine v12
    if (status >= 400) return finish({});
    var obj = respBodyJson(resp);
    if (!obj) return finish({});
    var changed = patchLocket(url, obj);
    if (!changed) return finish({});
    return finish({ headers: cleanHeaders(resp.headers), body: JSON.stringify(obj) });
  }

  /* ---- request phía locketcamera ---- */
  function handleLocketRequest(req, url) {
    // createFilter + mọi endpoint filter -> engine v11.11
    if (/\/createFilter(\?|$)/i.test(url) || FILTER_ENDPOINT_RE.test(url)) {
      return handleFilterRequest(req);
    }
    // changeProfileInfo -> lưu prefs (badge, widget frame, theme...)
    if (/changeProfileInfo/i.test(url)) {
      try {
        var uid = selfUidFromReq();
        var prefs = extractRequestPrefs(req && req.body);
        if (hasAnyKeys(prefs)) savePersistedPrefs(uid, prefs);
      } catch (e) {}
    }
    return goldRequest(req, url);
  }

  /* ---- gold request (v12) ---- */
  function goldRequest(req, url) {
    var host = hostOf(url);
    var method = String(req.method || "GET").toUpperCase();
    var headers = req.headers || {};
    var newHeaders = {};
    var changedHeaders = false;
    var k;

    for (k in headers) { if (hasOwn(headers, k)) newHeaders[k] = headers[k]; }

    // 1) khôi phục Authorization gốc (token giả sẽ fail kiểm tra phía server)
    var orig = storeRead(K_ORIG) || "";
    var forged = storeRead(K_FORGED) || "";
    if (orig && forged) {
      for (k in newHeaders) {
        if (hasOwn(newHeaders, k) && String(k).toLowerCase() === "authorization") {
          var hv = String(newHeaders[k]);
          if (hv.indexOf(forged) !== -1) {
            newHeaders[k] = hv.split(forged).join(orig);
            changedHeaders = true;
            log("auth restored", host);
          }
        }
      }
    }

    // 2) bỏ header cache điều kiện trên các endpoint mình vá
    var strip = false;
    if (/(^|\.)api\.revenuecat\.com$/.test(host)) strip = true;
    else if (/(^|\.)firebaseremoteconfig\.googleapis\.com$/.test(host)) strip = true;
    else if (/(^|\.)api\.locketcamera\.com$/.test(host) && (LOCKET_USER_RE.test(url) || LOCKET_LIST_RE.test(url))) strip = true;
    if (strip) {
      for (k in newHeaders) {
        if (!hasOwn(newHeaders, k)) continue;
        var lk = String(k).toLowerCase();
        if (lk === "if-none-match" || lk === "if-modified-since" || lk === "etag" || lk === "x-revenuecat-etag" || lk === "x-if-none-match" || lk === "x-goog-if-none-match") {
          delete newHeaders[k]; changedHeaders = true;
        }
      }
    }

    // 3) Firestore writes: chỉ lật boolean gold ĐÃ TỒN TẠI thành true
    var outBody = null;
    if (/(^|\.)firestore\.googleapis\.com$/.test(host) && req.body && (method === "PATCH" || method === "POST" || method === "PUT")) {
      try {
        var j = JSON.parse(String(req.body));
        if (fsWriteGuard(j)) {
          outBody = JSON.stringify(j);
          log("firestore write guarded");
        }
      } catch (e) {}
    }

    if (changedHeaders || outBody !== null) {
      var out = { headers: newHeaders };
      if (outBody !== null) out.body = outBody;
      return finish(out);
    }
    return finish({});
  }

  /* ---- gold response cho host khác (v12) ---- */
  function goldResponse(url, host, resp) {
    var status = respStatusOf(resp);
    var raw = resp ? resp.body : null;

    if (status === 204 || raw === undefined || raw === null || raw === "") {
      log("pass empty/204", status, host);
      return finish({});
    }
    if (status >= 400) {
      log("pass status", status, host);
      return finish({});
    }

    var obj = null;
    if (typeof raw === "string") {
      var trimmed = raw.replace(/^\s+|\s+$/g, "");
      if (trimmed.charAt(0) !== "{" && trimmed.charAt(0) !== "[") {
        log("pass non-json", host);
        return finish({});
      }
      try { obj = JSON.parse(raw); } catch (e) { log("pass bad json", host); return finish({}); }
    } else if (typeof raw === "object") {
      obj = raw;
    } else {
      return finish({});
    }

    var changed = false;
    if (/(^|\.)api\.revenuecat\.com$/.test(host)) changed = patchRevenueCat(url, obj, status);
    else if (/(^|\.)(securetoken|identitytoolkit)\.googleapis\.com$/.test(host)) changed = patchIdentity(obj);
    else if (/(^|\.)firestore\.googleapis\.com$/.test(host)) changed = patchFirestore(obj);
    else if (/(^|\.)firebaseremoteconfig\.googleapis\.com$/.test(host)) changed = patchRemoteConfig(obj);
    else if (/(^|\.)cloudfunctions\.net$|(^|\.)a\.run\.app$/.test(host)) changed = patchCloudFunction(url, obj);
    else { log("pass host", host); return finish({}); }

    if (!changed) return finish({});
    var out = { body: JSON.stringify(obj) };
    if (resp.headers) out.headers = cleanHeaders(resp.headers);
    return finish(out);
  }

  /* ---- hf.space: thêm Authorization khi tải ảnh kết quả từ Space ---- */
  function hfAuthRequest(req) {
    var src = (req && req.headers) || {};
    var out = {};
    for (var k in src) {
      if (hasOwn(src, k) && String(k).toLowerCase() !== "authorization") out[k] = src[k];
    }
    out["Authorization"] = "Bearer " + AI_TOKEN;
    return finish({ headers: out });
  }

  /* ---- main ---- */
  try {
    if (!flag(K_ON, true)) return finish({});

    var req = (typeof $request === "object" && $request !== null) ? $request : null;
    var resp = (typeof $response === "object" && $response !== null) ? $response : null;
    var url = String((req && req.url) || "");
    var host = url ? hostOf(url) : "";

    if (!url) return finish({});

    if (/(^|\.)hf\.space$/i.test(host)) {
      if (!resp && req && /\/gradio_api\/file=/.test(url)) return hfAuthRequest(req);
      return finish({});
    }

    if (resp) {
      if (/(^|\.)api\.locketcamera\.com$/.test(host)) return handleLocketResponse(url, req, resp);
      return goldResponse(url, host, resp);
    }
    if (req) {
      if (/(^|\.)api\.locketcamera\.com$/.test(host)) return handleLocketRequest(req, url);
      return goldRequest(req, url);
    }
    return finish({});
  } catch (e) {
    log("fatal", (e && e.message) ? e.message : String(e));
    finish({});
  }


})();
