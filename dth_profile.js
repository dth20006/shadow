/****************************************************************
 * 👑 Locket Gold Profile & Widget Frame Synchronizer (v10.7)
 * --------------------------------------------------------------
 * Author: dth206
 * Repository: https://github.com/dth20006/shadow
 * Features:
 *  1. Strict endpoint allowlist (changeProfileInfo, fetchUserV2, fetchUser,
 *     getAccountInfo, getUserProfile); immediately skips moment/feed URLs.
 *  2. Zero fake JSON fabrication on non-200, empty body, or parse errors.
 *  3. Extracts Bearer JWT user_id/uid/sub to scope mutations strictly to
 *     the authenticated user (never overwrites friend/friends nodes).
 *  4. Persists badge, theme, camera_theme, widget_frame & frame IDs across
 *     $persistentStore / $prefs on changeProfileInfo and re-injects on fetch.
 *  5. Swift Decodable safe (omits boolean unlocked_themes) & strips
 *     Content-Length / ETag headers on modified HTTP responses.
 *  6. 100% DOM-free, ES5/JScript/JSCore compatible, outer try/catch guard.
 ****************************************************************/

var DTH_AI_CREDITS = 999999;

(function () {
  "use strict";

  var ENDPOINT_REGEX = /^https?:\/\/api\.locketcamera\.com\/(?:[^?#]*\/)?(?:changeProfileInfo|fetchUserV2|fetchUser|getAccountInfo|getUserProfile)(?:\/|\?|$)/i;
  var MOMENT_REGEX = /moment|postMoment|getLatestMoment/i;
  var CHANGE_PROFILE_REGEX = /changeProfileInfo/i;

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

  function finish(val) {
    if (typeof $done === "function") {
      return $done(val);
    }
    return val;
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isObject(val) {
    return val !== null && typeof val === "object" && Object.prototype.toString.call(val) !== "[object Array]";
  }

  function isArray(val) {
    return Object.prototype.toString.call(val) === "[object Array]";
  }

  function trimStr(str) {
    return String(str).replace(/^\s+|\s+$/g, "");
  }

  function cloneHeaders(headers) {
    var out = {};
    if (!headers || typeof headers !== "object") return out;
    for (var k in headers) {
      if (hasOwn(headers, k)) {
        out[k] = headers[k];
      }
    }
    return out;
  }

  function stripResponseHeaders(headers) {
    var out = cloneHeaders(headers);
    var targets = {
      "content-length": true,
      "etag": true,
      "content-encoding": true,
      "transfer-encoding": true
    };
    for (var k in out) {
      if (hasOwn(out, k) && targets[String(k).toLowerCase()]) {
        delete out[k];
      }
    }
    return out;
  }

  function readStore(key) {
    try {
      if (typeof $persistentStore === "object" && $persistentStore && typeof $persistentStore.read === "function") {
        return $persistentStore.read(key);
      }
      if (typeof $prefs === "object" && $prefs && typeof $prefs.valueForKey === "function") {
        return $prefs.valueForKey(key);
      }
    } catch (e) {}
    return null;
  }

  function writeStore(key, val) {
    try {
      if (typeof $persistentStore === "object" && $persistentStore && typeof $persistentStore.write === "function") {
        return $persistentStore.write(String(val), key);
      }
      if (typeof $prefs === "object" && $prefs && typeof $prefs.setValueForKey === "function") {
        return $prefs.setValueForKey(String(val), key);
      }
    } catch (e) {}
    return false;
  }

  function base64UrlDecode(str) {
    try {
      var b64 = String(str).replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) {
        b64 += "=";
      }
      if (typeof atob === "function") {
        try { return atob(b64); } catch (e) {}
      }
      var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
      var output = "";
      var i = 0;
      b64 = b64.replace(/[^A-Za-z0-9\+\/\=]/g, "");
      while (i < b64.length) {
        var enc1 = chars.indexOf(b64.charAt(i++));
        var enc2 = chars.indexOf(b64.charAt(i++));
        var enc3 = chars.indexOf(b64.charAt(i++));
        var enc4 = chars.indexOf(b64.charAt(i++));
        var chr1 = (enc1 << 2) | (enc2 >> 4);
        var chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
        var chr3 = ((enc3 & 3) << 6) | enc4;
        output += String.fromCharCode(chr1);
        if (enc3 !== 64 && enc3 !== -1) output += String.fromCharCode(chr2);
        if (enc4 !== 64 && enc4 !== -1) output += String.fromCharCode(chr3);
      }
      return output;
    } catch (err) {
      return "";
    }
  }

  function parseJwt(token) {
    try {
      if (!token || typeof JSON === "undefined") return null;
      var match = String(token).match(/Bearer\s+([A-Za-z0-9_\-\.]+)/i);
      var rawJwt = match ? match[1] : String(token);
      var parts = rawJwt.split(".");
      if (parts.length >= 2) {
        var decoded = base64UrlDecode(parts[1]);
        return JSON.parse(decoded);
      }
    } catch (e) {}
    return null;
  }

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
      var raw = readStore(keysToTry[i]);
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
        writeStore("DTH_PROFILE_PREFS_" + uid, serialized);
      }
      writeStore("DTH_PROFILE_PREFS_default", serialized);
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

  try {
    var req = (typeof $request === "object" && $request !== null) ? $request : null;
    var resp = (typeof $response === "object" && $response !== null) ? $response : null;
    var url = req && req.url ? String(req.url) : "";

    if (!url || MOMENT_REGEX.test(url) || !ENDPOINT_REGEX.test(url)) {
      return finish({});
    }

    var authHeader = "";
    if (req && req.headers && typeof req.headers === "object") {
      for (var h in req.headers) {
        if (hasOwn(req.headers, h) && String(h).toLowerCase() === "authorization") {
          authHeader = String(req.headers[h]);
          break;
        }
      }
    }
    var jwtPayload = parseJwt(authHeader);
    var currentUserId = (jwtPayload && (jwtPayload.user_id || jwtPayload.uid || jwtPayload.sub))
      ? String(jwtPayload.user_id || jwtPayload.uid || jwtPayload.sub)
      : "";

    var isChangeProfile = CHANGE_PROFILE_REGEX.test(url);
    var reqPrefs = {};
    if (isChangeProfile && req && req.body) {
      reqPrefs = extractRequestPrefs(req.body);
    }

    var activePrefs = isChangeProfile
      ? savePersistedPrefs(currentUserId, reqPrefs)
      : loadPersistedPrefs(currentUserId);

    // HTTP Request phase: persist changeProfileInfo prefs and pass request cleanly
    if (!resp) {
      return finish({});
    }

    // HTTP Response phase: strictly refuse non-200, empty body, or invalid JSON
    var rawStatus = (resp.status !== undefined && resp.status !== null) ? resp.status : resp.statusCode;
    var status = 200;
    if (typeof rawStatus === "number" && !isNaN(rawStatus)) {
      status = rawStatus;
    } else if (typeof rawStatus === "string" && rawStatus) {
      var sm = rawStatus.match(/\b(\d{3})\b/);
      status = sm ? parseInt(sm[1], 10) : Number(rawStatus);
    }
    if (status !== 200) {
      return finish({});
    }

    var rawBody = resp.body;
    if (typeof rawBody !== "string" || trimStr(rawBody) === "") {
      return finish({});
    }

    if (typeof JSON === "undefined") {
      return finish({});
    }

    var dataObj = null;
    try {
      dataObj = JSON.parse(rawBody);
    } catch (parseErr) {
      return finish({});
    }

    if (!isObject(dataObj)) {
      return finish({});
    }

    var didMutate = injectSelfProfile(dataObj, "", currentUserId, activePrefs);
    if (!didMutate) {
      // If changeProfileInfo returned a clean minimal wrapper like { result: { status: 200, data: {} } }
      if (isChangeProfile) {
        if (isObject(dataObj.result) && isObject(dataObj.result.data)) {
          applySelfFields(dataObj.result.data, currentUserId, activePrefs);
          didMutate = true;
        } else if (isObject(dataObj.result)) {
          applySelfFields(dataObj.result, currentUserId, activePrefs);
          didMutate = true;
        } else if (isObject(dataObj.data)) {
          applySelfFields(dataObj.data, currentUserId, activePrefs);
          didMutate = true;
        } else {
          applySelfFields(dataObj, currentUserId, activePrefs);
          didMutate = true;
        }
      }
    }

    if (!didMutate) {
      return finish({});
    }

    var cleanedHeaders = stripResponseHeaders(resp.headers);
    return finish({
      headers: cleanedHeaders,
      body: JSON.stringify(dataObj)
    });
  } catch (err) {
    return finish({});
  }
})();
