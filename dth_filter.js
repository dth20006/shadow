// dth206 - Locket AI Filter, PhotoBooth & Unblur Engine (v10.6)
// Xu ly /generateFilteredImage (http-request & http-response), chong 422/402/403 & unblur feed
// Ban quyen thuoc ve dth206 | https://github.com/dth20006/shadow

(function () {
  "use strict";

  var DTH_AI_CREDITS = 999999;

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
    "output_url", "outputUrl", "filtered_image_url", "filteredImageUrl",
    "image_url", "imageUrl", "url"
  ];

  function finish(obj) {
    if (typeof $done === "function") return $done(obj || {});
    return obj || {};
  }

  function isPlainObject(val) {
    return val !== null && typeof val === "object" && Object.prototype.toString.call(val) === "[object Object]";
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

  function normalizeImageUrl(raw) {
    if (typeof raw !== "string") return "";
    var trimmed = raw.replace(/^\s+|\s+$/g, "");
    if (!trimmed) return "";
    return trimmed.replace(/:443\//g, "/");
  }

  function isLocalFrameOrLut(filterId) {
    if (!filterId || typeof filterId !== "string") return false;
    var id = filterId.replace(/^\s+|\s+$/g, "");
    if (!id) return false;
    if (id === "frame_photobooth_kr" || id === "frame_photobooth_retro" ||
        id === "photobooth_frame" || id === "frame_gold_vip") {
      return true;
    }
    var prefixes = ["frame_photobooth_", "photobooth_", "cf_", "mt_", "photo_effect_", "khung_", "pb_"];
    for (var i = 0; i < prefixes.length; i++) {
      if (id.indexOf(prefixes[i]) === 0) return true;
    }
    return false;
  }

  function parseJsonSafe(raw) {
    if (typeof raw !== "string") return null;
    var trimmed = raw.replace(/^\s+|\s+$/g, "");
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
    var inner = isPlainObject(obj.data) ? obj.data : (isPlainObject(obj.result) ? obj.result : null);
    var candidates = [
      obj.output_url, obj.outputUrl, obj.filtered_image_url, obj.filteredImageUrl,
      obj.unblurred_url, obj.unlocked_url, obj.image_url, obj.imageUrl, obj.url
    ];
    if (inner) {
      candidates.push(
        inner.output_url, inner.outputUrl, inner.filtered_image_url, inner.filteredImageUrl,
        inner.unblurred_url, inner.unlocked_url, inner.image_url, inner.imageUrl, inner.url
      );
      if (isPlainObject(inner.data)) {
        candidates.push(
          inner.data.output_url, inner.data.outputUrl,
          inner.data.image_url, inner.data.imageUrl, inner.data.url
        );
      }
    }
    for (var i = 0; i < candidates.length; i++) {
      var u = normalizeImageUrl(candidates[i]);
      if (u && /^https?:\/\//i.test(u)) return u;
    }
    return "";
  }

  function buildSuccessPayload(url) {
    var cleanUrl = normalizeImageUrl(url);
    return {
      result: {
        status: 200,
        success: true,
        is_blurred: false,
        isBlurred: false,
        requires_gold: false,
        requiresGold: false,
        remaining_ai_credits: DTH_AI_CREDITS,
        ai_credits: DTH_AI_CREDITS,
        outputUrl: cleanUrl,
        output_url: cleanUrl,
        url: cleanUrl,
        imageUrl: cleanUrl,
        image_url: cleanUrl,
        filtered_image_url: cleanUrl,
        filteredImageUrl: cleanUrl,
        data: {
          status: 200,
          outputUrl: cleanUrl,
          output_url: cleanUrl,
          url: cleanUrl,
          imageUrl: cleanUrl,
          image_url: cleanUrl,
          filtered_image_url: cleanUrl,
          filteredImageUrl: cleanUrl
        }
      }
    };
  }

  function handleRequest(req) {
    var rawBody = (req && typeof req.body === "string") ? req.body : "";
    var bodyObj = parseJsonSafe(rawBody);
    if (!isPlainObject(bodyObj)) return finish({});

    var dataNode = isPlainObject(bodyObj.data) ? bodyObj.data : bodyObj;
    var rawUrl = dataNode.image_url || dataNode.imageUrl || dataNode.url || bodyObj.image_url || bodyObj.imageUrl || "";
    var cleanUrl = normalizeImageUrl(rawUrl);
    var filterId = String(
      dataNode.filter_id || dataNode.filterId || dataNode.prompt ||
      dataNode.filter || bodyObj.filter_id || bodyObj.filterId || ""
    );

    // 1. Static PhotoBooth / Color LUT frames -> Instant HTTP 200 mock (anti-422)
    if (isLocalFrameOrLut(filterId) && cleanUrl && /^https?:\/\//i.test(cleanUrl)) {
      var mockBody = JSON.stringify(buildSuccessPayload(cleanUrl));
      return finish({
        response: {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-cache, no-store"
          },
          body: mockBody
        }
      });
    }

    // 2. Normalize stk_dio_* / :443/ before forwarding native AI filter request
    var modified = false;
    if (cleanUrl && rawUrl !== cleanUrl) {
      if (typeof dataNode.image_url === "string") { dataNode.image_url = cleanUrl; modified = true; }
      if (typeof dataNode.imageUrl === "string") { dataNode.imageUrl = cleanUrl; modified = true; }
      if (typeof bodyObj.image_url === "string") { bodyObj.image_url = cleanUrl; modified = true; }
      if (typeof bodyObj.imageUrl === "string") { bodyObj.imageUrl = cleanUrl; modified = true; }
    }

    if (filterId && STICKER_ID_MAP.hasOwnProperty(filterId)) {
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
      if (node.hasOwnProperty(lk) && node[lk] !== false) {
        node[lk] = false;
        changed = true;
      }
    }

    for (var ut = 0; ut < UNLOCK_TRUE_KEYS.length; ut++) {
      var uk = UNLOCK_TRUE_KEYS[ut];
      if (node.hasOwnProperty(uk) && node[uk] !== true) {
        node[uk] = true;
        changed = true;
      }
    }

    for (var ck = 0; ck < CREDIT_KEYS.length; ck++) {
      var crKey = CREDIT_KEYS[ck];
      if (node.hasOwnProperty(crKey)) {
        var targetVal = (typeof node[crKey] === "string") ? String(DTH_AI_CREDITS) : DTH_AI_CREDITS;
        if (node[crKey] !== targetVal) {
          node[crKey] = targetVal;
          changed = true;
        }
      }
    }

    // Resolve cleanest available unblurred URL on this node
    var cleanCandidate = "";
    for (var u = 0; u < URL_KEYS.length; u++) {
      var uKey = URL_KEYS[u];
      if (typeof node[uKey] === "string") {
        var norm = normalizeImageUrl(node[uKey]);
        if (norm !== node[uKey]) {
          node[uKey] = norm;
          changed = true;
        }
        if (!cleanCandidate && /^https?:\/\//i.test(norm)) {
          cleanCandidate = norm;
        }
      }
    }
    if (!cleanCandidate && fallbackUrl) cleanCandidate = fallbackUrl;

    if (cleanCandidate) {
      if (node.hasOwnProperty("blurred_url") && node.blurred_url !== cleanCandidate) {
        node.blurred_url = cleanCandidate;
        changed = true;
      }
      if (node.hasOwnProperty("blurred_image_url") && node.blurred_image_url !== cleanCandidate) {
        node.blurred_image_url = cleanCandidate;
        changed = true;
      }
      if (wasBlurred && node.hasOwnProperty("preview_url") && node.preview_url !== cleanCandidate) {
        node.preview_url = cleanCandidate;
        changed = true;
      }
    }

    if (isFilterEndpoint && (depth === 0 || node === null ? false : (node.hasOwnProperty("output_url") || node.hasOwnProperty("outputUrl") || node.hasOwnProperty("image_url") || node.hasOwnProperty("imageUrl")))) {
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

  function handleResponse(req, resp) {
    var url = String((req && req.url) || "");
    var isFilterEndpoint = /generateFilteredImage/i.test(url);
    var status = (resp.status !== undefined) ? Number(resp.status) : (resp.statusCode !== undefined ? Number(resp.statusCode) : 200);

    var reqObj = parseJsonSafe((req && typeof req.body === "string") ? req.body : "");
    var fallbackUrl = extractUrlFromPayload(reqObj);

    var parsed = parseJsonSafe(resp.body);
    var hasErrorObj = isPlainObject(parsed) && (parsed.error !== undefined || parsed.errors !== undefined || parsed.payment_required === true);

    // 1. Intercept 402/403/422 or error payloads on /generateFilteredImage
    if (isFilterEndpoint && (status === 402 || status === 403 || status === 422 || status >= 400 || hasErrorObj)) {
      var resolvedUrl = extractUrlFromPayload(parsed) || fallbackUrl;
      if (resolvedUrl) {
        var headersFix = cloneHeaders(resp.headers);
        deleteHeaderCI(headersFix, ["content-length", "content-encoding", "transfer-encoding", "etag"]);
        headersFix["Content-Type"] = "application/json; charset=utf-8";
        headersFix["Cache-Control"] = "no-cache, no-store";
        return finish({
          status: 200,
          headers: headersFix,
          body: JSON.stringify(buildSuccessPayload(resolvedUrl))
        });
      }
      return finish({});
    }

    if (!parsed || typeof parsed !== "object") return finish({});

    var changed = unblurNode(parsed, fallbackUrl, isFilterEndpoint, 0);

    if (isFilterEndpoint && isPlainObject(parsed.result)) {
      if (parsed.result.status !== 200) { parsed.result.status = 200; changed = true; }
      if (parsed.result.is_blurred !== false) { parsed.result.is_blurred = false; changed = true; }
      if (parsed.result.requires_gold !== false) { parsed.result.requires_gold = false; changed = true; }
      if (parsed.result.remaining_ai_credits !== DTH_AI_CREDITS) { parsed.result.remaining_ai_credits = DTH_AI_CREDITS; changed = true; }
    }

    if (!changed && status < 400) return finish({});

    var respHeaders = cloneHeaders(resp.headers);
    deleteHeaderCI(respHeaders, ["content-length", "content-encoding", "transfer-encoding", "etag"]);

    var out = {
      headers: respHeaders,
      body: JSON.stringify(parsed)
    };
    if (status === 402 || status === 403 || status === 422) {
      out.status = 200;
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
