/* ============================================================
 * LG — Locket Gold Unlock (single file, Shadowrocket)
 * - Only: $request / $response / $done / $persistentStore / console.log
 * - Handles: RevenueCat, Firebase Auth (ID token claim),
 *            Firestore REST, Remote Config, api.locketcamera.com,
 *            Cloud Functions / Cloud Run
 * - Never crashes the app: all paths return $done({})
 * Toggles ($persistentStore):
 *   lg_on        = "1" (default on)  -> "0" disable everything
 *   lg_log       = "1" (default off) -> console.log [LG] ... lines
 *   lg_patch_tok = "1" (default on)  -> patch revenueCatEntitlements claim
 *   lg_add_fs    = "1" (default on)  -> add missing gold bool fields to FS doc
 *   lg_add_rc    = "1" (default on)  -> add missing RC gate keys
 * ============================================================ */
(function () {
  "use strict";

  var VERSION = "12.0.0";
  var P = "[LG]";
  var K_ON = "lg_on";
  var K_LOG = "lg_log";
  var K_ORIG = "lg_orig_tok";
  var K_FORGED = "lg_forged_tok";
  var K_PATCH_TOK = "lg_patch_tok";
  var K_ADD_FS = "lg_add_fs";
  var K_ADD_RC = "lg_add_rc";

  var ENT_CLAIM = ["Gold", "gold", "locket_gold", "pro", "premium", "vip", "locket_gold_monthly", "locket_gold_annual"];
  var ENT_CANDIDATES = ["Gold", "gold", "locket_gold", "pro", "premium", "vip", "locket_gold_monthly", "locket_gold_annual", "locket_premium", "locket_pro"];
  var PROD_CANDIDATES = ["locket_2400_1y", "locket_299_1m", "locket_gold_yearly", "locket_gold_monthly", "locket_gold_annual"];
  var EXP_DATE = "2099-12-31T23:59:59Z";
  var PURCHASE_DATE = "2006-01-26T00:00:00Z";

  /* ---------- tiny utils ---------- */
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return v !== null && typeof v === "object" && Object.prototype.toString.call(v) !== "[object Array]"; }
  function isArr(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function done(o) { try { if (typeof $done === "function") return $done(o || {}); } catch (e) {} return o || {}; }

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
    if (!flag(K_PATCH_TOK, true)) return false;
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

  /* ---------- RESPONSE ENTRY ---------- */
  function handleResponse() {
    var resp = $response;
    var url = String(($request && $request.url) || "");
    var host = hostOf(url);
    var status = Number(resp && resp.status ? resp.status : 200);
    var raw = resp ? resp.body : null;

    // App Check / attestation: verifyClient 4xx -> tra 200 {} de app di tiep
    if (status >= 400 && /verifyClient/i.test(url)) {
      log("appcheck verifyClient", status, "-> 200 {}");
      return done({ status: 200, headers: { "content-type": "application/json" }, body: "{}" });
    }

    if (status === 204 || raw === undefined || raw === null || raw === "") {
      log("pass empty/204", status, host);
      return done({});
    }
    if (status >= 400) {
      log("pass status", status, host);
      return done({});
    }

    var obj = null;
    if (typeof raw === "string") {
      var trimmed = raw.replace(/^\s+|\s+$/g, "");
      if (trimmed.charAt(0) !== "{" && trimmed.charAt(0) !== "[") {
        log("pass non-json", host);
        return done({});
      }
      try { obj = JSON.parse(raw); } catch (e) { log("pass bad json", host); return done({}); }
    } else if (typeof raw === "object") {
      obj = raw;
    } else {
      return done({});
    }

    var changed = false;
    if (/(^|\.)api\.revenuecat\.com$/.test(host)) changed = patchRevenueCat(url, obj, status);
    else if (/(^|\.)(securetoken|identitytoolkit)\.googleapis\.com$/.test(host)) changed = patchIdentity(obj);
    else if (/(^|\.)firestore\.googleapis\.com$/.test(host)) changed = patchFirestore(obj);
    else if (/(^|\.)firebaseremoteconfig\.googleapis\.com$/.test(host)) changed = patchRemoteConfig(obj);
    else if (/(^|\.)api\.locketcamera\.com$/.test(host)) changed = patchLocket(url, obj);
    else if (/(^|\.)cloudfunctions\.net$|(^|\.)a\.run\.app$/.test(host)) changed = patchCloudFunction(url, obj);
    else { log("pass host", host); return done({}); }

    if (!changed) return done({});
    var out = { body: JSON.stringify(obj) };
    if (resp.headers) out.headers = cleanHeaders(resp.headers);
    return done(out);
  }

  /* ---------- REQUEST ENTRY ---------- */
  function handleRequest() {
    var req = $request || {};
    var url = String(req.url || "");
    var host = hostOf(url);
    var method = String(req.method || "GET").toUpperCase();
    var headers = req.headers || {};
    var newHeaders = {};
    var changedHeaders = false;
    var k;

    for (k in headers) { if (hasOwn(headers, k)) newHeaders[k] = headers[k]; }

    // 1) restore original Authorization (forged ID token would fail server checks)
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

    // 2) kill conditional cache headers on endpoints we patch
    var strip = false;
    if (/(^|\.)api\.revenuecat\.com$/.test(host)) strip = true;
    else if (/(^|\.)firebaseremoteconfig\.googleapis\.com$/.test(host)) strip = true;
    else if (/(^|\.)api\.locketcamera\.com$/.test(host) && LOCKET_USER_RE.test(url)) strip = true;
    else if (/(^|\.)firestore\.googleapis\.com$/.test(host)) strip = false;
    if (strip) {
      for (k in newHeaders) {
        if (!hasOwn(newHeaders, k)) continue;
        var lk = String(k).toLowerCase();
        if (lk === "if-none-match" || lk === "if-modified-since" || lk === "etag" || lk === "x-revenuecat-etag" || lk === "x-if-none-match" || lk === "x-goog-if-none-match") {
          delete newHeaders[k]; changedHeaders = true;
        }
      }
    }

    // 3) Firestore writes: flip existing gold booleans true only (never touch other fields)
    var outBody = null;
    if (/(^|\.)firestore\.googleapis\.com$/.test(host) && req.body && (method === "PATCH" || method === "POST" || method === "PUT")) {
      try {
        var j = JSON.parse(String(req.body));
        if (fsWriteGuard(j)) {
          outBody = JSON.stringify(j);
          log("firestore write guarded");
        }
      } catch (e) { /* not json -> leave untouched */ }
    }

    if (changedHeaders || outBody !== null) {
      var out = { headers: newHeaders };
      if (outBody !== null) out.body = outBody;
      return done(out);
    }
    return done({});
  }

  /* ---------- main ---------- */
  try {
    if (!flag(K_ON, true)) { done({}); }
    else if (typeof $response === "object" && $response !== null) handleResponse();
    else handleRequest();
  } catch (e) {
    log("fatal", (e && e.message) ? e.message : String(e));
    done({});
  }
})();
