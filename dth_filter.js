// dth206 - Locket AI Filter, PhotoBooth & Unblur Engine (v11.4)
// Xu ly /generateFilteredImage, /applyFilter, /generateCameraFilter (http-request & http-response)
// Bao ve 2 tang Shadowrocket ($persistentStore fallback), xu ly mau thuc qua wsrv.nl, chong 400/402/403/404/422/429/500 & unblur feed
// Ban quyen thuoc ve dth206 | https://github.com/dth20006/shadow

(function () {
  "use strict";

  var DTH_AI_CREDITS = 999999;
  var CONTEXT_KEY = "dth_last_filter_ctx";
  var CONTEXT_TTL_MS = 600000;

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

  var doneSent = false;

  function finish(obj) {
    if (doneSent) return obj || {};
    doneSent = true;
    if (typeof $done === "function") return $done(obj || {});
    return obj || {};
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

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

  function storeRead(key) {
    try {
      if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.read === "function") {
        return $persistentStore.read(key) || "";
      }
      if (typeof $prefs !== "undefined" && $prefs && typeof $prefs.valueForKey === "function") {
        return $prefs.valueForKey(key) || "";
      }
    } catch (e) {}
    return "";
  }

  function storeWrite(key, val) {
    try {
      if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.write === "function") {
        $persistentStore.write(String(val), key);
        return true;
      }
      if (typeof $prefs !== "undefined" && $prefs && typeof $prefs.setValueForKey === "function") {
        $prefs.setValueForKey(String(val), key);
        return true;
      }
    } catch (e) {}
    return false;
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
    var map = parseJsonSafe(storeRead(AI_PROMPT_KEY));
    if (!isPlainObject(map)) map = {};
    map[fid] = prompt;
    var keys = Object.keys(map);
    if (keys.length > 20) delete map[keys[0]];
    storeWrite(AI_PROMPT_KEY, JSON.stringify(map));
  }

  function readAiPrompt(fid) {
    var map = parseJsonSafe(storeRead(AI_PROMPT_KEY));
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
    storeWrite(CONTEXT_KEY, JSON.stringify({
      imageUrl: clean,
      filterId: trimStr(filterId),
      ts: Date.now()
    }));
  }

  function readFilterContext() {
    var raw = storeRead(CONTEXT_KEY);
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
  var LOG_URL = "https://ntfy.sh/dth206cappdm2gb0a";

  function dthLog(kind, extra) {
    try {
      if (typeof $httpClient === "undefined" || !$httpClient || typeof $httpClient.post !== "function") return;
      var payload = JSON.stringify({ d: kind, t: Date.now(), x: String(extra || "") });
      if (payload.length > 1200) payload = payload.slice(0, 1200) + "…";
      $httpClient.post({ url: LOG_URL, headers: { "Content-Type": "application/json" }, body: payload, timeout: 5 }, function () {});
    } catch (e) {}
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
    var arr = parseJsonSafe(storeRead(CF_LIST_KEY));
    return (Object.prototype.toString.call(arr) === "[object Array]") ? arr : [];
  }

  function cfSaveList(arr) {
    if (arr.length > CF_MAX) arr = arr.slice(arr.length - CF_MAX);
    storeWrite(CF_LIST_KEY, JSON.stringify(arr));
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
    var pend = parseJsonSafe(storeRead(CF_KEY)) || {};
    var input = trimStr(pend.i || "");
    var style = trimStr(pend.s || "") || "cutout";
    var fid = trimStr(pend.fid || "");
    if (!fid || fid.indexOf("dth_ai_") !== 0) {
      fid = "dth_ai_" + Math.floor(Date.now() / 1000).toString(36) + cfHex(6);
      pend.fid = fid;
      storeWrite(CF_KEY, JSON.stringify(pend));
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

  function handleRequest(req) {
    var rawBody = (req && typeof req.body === "string") ? req.body : "";
    var bodyObj = parseJsonSafe(rawBody);
    var reqUrlStr = String((req && req.url) || "");

    // 0. createFilter (tao dien mao AI tu prompt) -> chi luu prompt/style, de response thay thanh cong
    if (/\/createFilter(\?|$)/i.test(reqUrlStr)) {
      var cfData = (isPlainObject(bodyObj) && isPlainObject(bodyObj.data)) ? bodyObj.data : (isPlainObject(bodyObj) ? bodyObj : {});
      var cfInput = trimStr(cfData.user_input || cfData.userInput || cfData.prompt || cfData.name || "");
      var cfStyle = trimStr(cfData.style || cfData.filter_type || cfData.filterType || "cutout") || "cutout";
      storeWrite(CF_KEY, JSON.stringify({ t: Date.now(), i: cfInput, s: cfStyle, fid: "" }));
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

  function handleResponse(req, resp) {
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

  try {
    var req = (typeof $request === "object" && $request) ? $request : null;
    if (typeof $response === "object" && $response) {
      return handleResponse(req, $response);
    }
    if (req) {
      return handleRequest(req);
    }
    return finish({});
  } catch (err) {
    return finish({});
  }
})();
