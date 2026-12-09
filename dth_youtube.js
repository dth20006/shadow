/***********************************************
 * dth206 - YouTube AdBlock Engine (v11.2)
 * Author: dth206
 * Repository: https://github.com/dth20006/shadow
 * Target: youtubei.googleapis.com/youtubei/v1/(player|next|browse|search|get_watch|reel/reel_watch_sequence)
 * Mode: http-response (requires-body=true, binary-body-mode=true)
 ***********************************************/
(function () {
  "use strict";

  var hasOwn = Object.prototype.hasOwnProperty;
  var toStr = Object.prototype.toString;

  var MAX_JSON_DEPTH = 32;
  var MAX_PROTO_FIELD_NUMBER = 536870911;

  var YOUTUBE_TARGET_RE = /^https?:\/\/youtubei\.googleapis\.com(?::\d+)?\/youtubei\/v1\/(?:player|next|browse|search|get_watch|reel\/reel_watch_sequence)(?:\/?(?:[?#]|$))/i;
  var YOUTUBE_PLAYER_RE = /^https?:\/\/youtubei\.googleapis\.com(?::\d+)?\/youtubei\/v1\/player(?:\/?(?:[?#]|$))/i;

  var STRIP_HEADER_MAP = {
    "content-length": true,
    "etag": true,
    "content-encoding": true,
    "transfer-encoding": true
  };

  var AD_OBJECT_KEYS = {
    "adPlacements": true,
    "playerAds": true,
    "adSlots": true,
    "adBreakHeartbeatParams": true,
    "adBreakParams": true
  };

  var AD_RENDERER_KEYS = {
    "adSlotRenderer": true,
    "promotedSparklesWebRenderer": true,
    "promotedSparklesTextSearchRenderer": true,
    "compactPromotedVideoRenderer": true,
    "compactPromotedItemRenderer": true,
    "promotedVideoRenderer": true,
    "displayAdRenderer": true,
    "actionCompanionAdRenderer": true,
    "bannerPromoRenderer": true,
    "mealbarPromoRenderer": true,
    "statementBannerRenderer": true,
    "brandVideoSingletonRenderer": true,
    "inFeedAdLayoutRenderer": true,
    "feedAdMetadataViewModel": true
  };

  function finish(val) {
    if (typeof $done === "function") {
      return $done(val);
    }
    return val;
  }

  function isArray(val) {
    return toStr.call(val) === "[object Array]";
  }

  function isPlainObject(val) {
    return val !== null && typeof val === "object" && !isArray(val);
  }

  function stripResponseHeaders(headers) {
    var out = {};
    if (!headers || typeof headers !== "object") {
      return out;
    }
    for (var k in headers) {
      if (!hasOwn.call(headers, k)) {
        continue;
      }
      var lower = String(k).toLowerCase();
      if (!hasOwn.call(STRIP_HEADER_MAP, lower) || STRIP_HEADER_MAP[lower] !== true) {
        out[k] = headers[k];
      }
    }
    return out;
  }

  function getHeaderCaseInsensitive(headers, targetLower) {
    if (!headers || typeof headers !== "object") {
      return "";
    }
    for (var k in headers) {
      if (hasOwn.call(headers, k) && String(k).toLowerCase() === targetLower) {
        return headers[k] !== undefined && headers[k] !== null ? String(headers[k]) : "";
      }
    }
    return "";
  }

  function bytesToUtf8(u8) {
    var len = u8.length;
    var chunks = [];
    var codeUnits = [];
    var i = 0;

    while (i < len) {
      var b0 = u8[i++];
      var cp;

      if (b0 < 0x80) {
        cp = b0;
      } else if ((b0 & 0xE0) === 0xC0) {
        if (i < len && b0 >= 0xC2 && (u8[i] & 0xC0) === 0x80) {
          cp = ((b0 & 0x1F) << 6) | (u8[i++] & 0x3F);
        } else {
          cp = 0xFFFD;
        }
      } else if ((b0 & 0xF0) === 0xE0) {
        if (i + 1 < len) {
          var b1e = u8[i];
          var b2e = u8[i + 1];
          if ((b1e & 0xC0) === 0x80 && (b2e & 0xC0) === 0x80 &&
              !(b0 === 0xE0 && b1e < 0xA0) &&
              !(b0 === 0xED && b1e >= 0xA0)) {
            i += 2;
            cp = ((b0 & 0x0F) << 12) | ((b1e & 0x3F) << 6) | (b2e & 0x3F);
          } else {
            cp = 0xFFFD;
          }
        } else {
          cp = 0xFFFD;
        }
      } else if ((b0 & 0xF8) === 0xF0) {
        if (i + 2 < len && b0 <= 0xF4) {
          var b1f = u8[i];
          var b2f = u8[i + 1];
          var b3f = u8[i + 2];
          if ((b1f & 0xC0) === 0x80 && (b2f & 0xC0) === 0x80 && (b3f & 0xC0) === 0x80 &&
              !(b0 === 0xF0 && b1f < 0x90) &&
              !(b0 === 0xF4 && b1f >= 0x90)) {
            i += 3;
            cp = ((b0 & 0x07) << 18) | ((b1f & 0x3F) << 12) | ((b2f & 0x3F) << 6) | (b3f & 0x3F);
          } else {
            cp = 0xFFFD;
          }
        } else {
          cp = 0xFFFD;
        }
      } else {
        cp = 0xFFFD;
      }

      if (cp <= 0xFFFF) {
        codeUnits.push(cp);
      } else {
        cp -= 0x10000;
        codeUnits.push(0xD800 + (cp >> 10));
        codeUnits.push(0xDC00 + (cp & 0x3FF));
      }

      if (codeUnits.length >= 2048) {
        chunks.push(String.fromCharCode.apply(null, codeUnits));
        codeUnits.length = 0;
      }
    }

    if (codeUnits.length > 0) {
      chunks.push(String.fromCharCode.apply(null, codeUnits));
    }

    return chunks.join("");
  }

  function utf8ToBytes(str) {
    var len = str.length;
    var byteLen = 0;
    var i = 0;
    var c;
    var c2;

    while (i < len) {
      c = str.charCodeAt(i++);
      if (c < 0x80) {
        byteLen += 1;
      } else if (c < 0x800) {
        byteLen += 2;
      } else if (c >= 0xD800 && c <= 0xDBFF) {
        if (i < len) {
          c2 = str.charCodeAt(i);
          if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
            i++;
            byteLen += 4;
            continue;
          }
        }
        byteLen += 3;
      } else {
        byteLen += 3;
      }
    }

    var u8 = new Uint8Array(byteLen);
    var pos = 0;
    i = 0;

    while (i < len) {
      c = str.charCodeAt(i++);
      if (c < 0x80) {
        u8[pos++] = c;
      } else if (c < 0x800) {
        u8[pos++] = 0xC0 | (c >> 6);
        u8[pos++] = 0x80 | (c & 0x3F);
      } else if (c >= 0xD800 && c <= 0xDBFF) {
        if (i < len) {
          c2 = str.charCodeAt(i);
          if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
            i++;
            var cp = 0x10000 + (((c & 0x3FF) << 10) | (c2 & 0x3FF));
            u8[pos++] = 0xF0 | (cp >> 18);
            u8[pos++] = 0x80 | ((cp >> 12) & 0x3F);
            u8[pos++] = 0x80 | ((cp >> 6) & 0x3F);
            u8[pos++] = 0x80 | (cp & 0x3F);
            continue;
          }
        }
        u8[pos++] = 0xEF;
        u8[pos++] = 0xBF;
        u8[pos++] = 0xBD;
      } else if (c >= 0xDC00 && c <= 0xDFFF) {
        u8[pos++] = 0xEF;
        u8[pos++] = 0xBF;
        u8[pos++] = 0xBD;
      } else {
        u8[pos++] = 0xE0 | (c >> 12);
        u8[pos++] = 0x80 | ((c >> 6) & 0x3F);
        u8[pos++] = 0x80 | (c & 0x3F);
      }
    }

    return u8;
  }

  function firstNonWhitespaceByte(u8) {
    var i = 0;
    var len = u8.length;
    while (i < len) {
      var b = u8[i];
      if (b !== 0x20 && b !== 0x09 && b !== 0x0A && b !== 0x0D) {
        return b;
      }
      i++;
    }
    return -1;
  }

  function hasAdRendererKey(obj) {
    if (!isPlainObject(obj)) {
      return false;
    }
    for (var k in obj) {
      if (hasOwn.call(obj, k) &&
          hasOwn.call(AD_RENDERER_KEYS, k) &&
          AD_RENDERER_KEYS[k] === true &&
          obj[k] !== null &&
          obj[k] !== undefined) {
        return true;
      }
    }
    return false;
  }

  function isAdArrayItem(item) {
    if (!isPlainObject(item)) {
      return false;
    }
    if (hasAdRendererKey(item)) {
      return true;
    }
    if (hasOwn.call(item, "richItemRenderer") && isPlainObject(item.richItemRenderer)) {
      var rich = item.richItemRenderer;
      if (hasOwn.call(rich, "content") && hasAdRendererKey(rich.content)) {
        return true;
      }
    }
    return false;
  }

  function cleanJsonNode(node, depth, state) {
    if (depth > MAX_JSON_DEPTH || node === null || typeof node !== "object") {
      return;
    }

    if (isArray(node)) {
      var writeIdx = 0;
      var i;
      for (i = 0; i < node.length; i++) {
        var item = node[i];
        if (isAdArrayItem(item)) {
          state.changed = true;
          continue;
        }
        cleanJsonNode(item, depth + 1, state);
        node[writeIdx++] = item;
      }
      if (writeIdx !== node.length) {
        node.length = writeIdx;
        state.changed = true;
      }
      return;
    }

    for (var k in node) {
      if (!hasOwn.call(node, k)) {
        continue;
      }
      if (hasOwn.call(AD_OBJECT_KEYS, k) && AD_OBJECT_KEYS[k] === true) {
        delete node[k];
        state.changed = true;
        continue;
      }
      var child = node[k];
      if (child !== null && typeof child === "object") {
        cleanJsonNode(child, depth + 1, state);
      }
    }
  }

  function processJsonPayload(jsonText, isBinaryInput, respHeaders) {
    if (typeof JSON === "undefined") {
      return finish({});
    }

    var data;
    try {
      data = JSON.parse(jsonText);
    } catch (e) {
      return finish({});
    }

    if (!data || typeof data !== "object") {
      return finish({});
    }

    var state = { changed: false };
    cleanJsonNode(data, 0, state);

    if (isPlainObject(data) &&
        hasOwn.call(data, "playabilityStatus") &&
        isPlainObject(data.playabilityStatus)) {
      var ps = data.playabilityStatus;
      if (ps.playableInBackground !== true) {
        ps.playableInBackground = true;
        state.changed = true;
      }
      if (!hasOwn.call(ps, "miniplayer") || !isPlainObject(ps.miniplayer)) {
        ps.miniplayer = {};
        state.changed = true;
      }
      if (!hasOwn.call(ps.miniplayer, "miniplayerRenderer") || !isPlainObject(ps.miniplayer.miniplayerRenderer)) {
        ps.miniplayer.miniplayerRenderer = {};
        state.changed = true;
      }
      if (ps.miniplayer.miniplayerRenderer.playbackMode !== "PLAYBACK_MODE_ALLOW") {
        ps.miniplayer.miniplayerRenderer.playbackMode = "PLAYBACK_MODE_ALLOW";
        state.changed = true;
      }
    }

    if (!state.changed) {
      return finish({});
    }

    var serialized = JSON.stringify(data);
    var outBody = isBinaryInput ? utf8ToBytes(serialized) : serialized;
    return finish({
      headers: stripResponseHeaders(respHeaders),
      body: outBody
    });
  }

  function readVarint(u8, startPos, totalLen) {
    var pos = startPos;
    var value = 0;
    var multiplier = 1;
    var count = 0;

    while (count < 10) {
      if (pos >= totalLen) {
        return null;
      }
      var b = u8[pos++];
      value += (b & 0x7F) * multiplier;
      count++;
      if ((b & 0x80) === 0) {
        return { value: value, nextPos: pos };
      }
      multiplier *= 128;
    }

    return null;
  }

  function processProtobufPlayer(u8, respHeaders) {
    var totalLen = u8.length;
    var pos = 0;
    var keepStart = 0;
    var slices = [];
    var outLen = 0;
    var dropped = false;

    while (pos < totalLen) {
      var fieldStart = pos;
      var tagRes = readVarint(u8, pos, totalLen);
      if (!tagRes) {
        return finish({});
      }

      var tag = tagRes.value;
      pos = tagRes.nextPos;

      var wireType = tag & 7;
      var fieldNumber = Math.floor(tag / 8);

      if (fieldNumber < 1 || fieldNumber > MAX_PROTO_FIELD_NUMBER) {
        return finish({});
      }

      if (wireType === 0) {
        var vRes = readVarint(u8, pos, totalLen);
        if (!vRes) {
          return finish({});
        }
        pos = vRes.nextPos;
      } else if (wireType === 1) {
        if (totalLen - pos < 8) {
          return finish({});
        }
        pos += 8;
      } else if (wireType === 2) {
        var lenRes = readVarint(u8, pos, totalLen);
        if (!lenRes) {
          return finish({});
        }
        var fieldLen = lenRes.value;
        pos = lenRes.nextPos;
        if (fieldLen < 0 || !isFinite(fieldLen) || fieldLen > totalLen - pos || pos + fieldLen > totalLen) {
          return finish({});
        }
        pos += fieldLen;
      } else if (wireType === 5) {
        if (totalLen - pos < 4) {
          return finish({});
        }
        pos += 4;
      } else {
        return finish({});
      }

      if (wireType === 2 && (fieldNumber === 7 || fieldNumber === 10 || fieldNumber === 42)) {
        if (fieldStart > keepStart) {
          slices.push({ start: keepStart, end: fieldStart });
          outLen += fieldStart - keepStart;
        }
        keepStart = pos;
        dropped = true;
      }
    }

    if (!dropped) {
      return finish({});
    }

    if (totalLen > keepStart) {
      slices.push({ start: keepStart, end: totalLen });
      outLen += totalLen - keepStart;
    }

    var out = new Uint8Array(outLen);
    var offset = 0;
    var sIdx;
    for (sIdx = 0; sIdx < slices.length; sIdx++) {
      var sl = slices[sIdx];
      var sub = u8.subarray(sl.start, sl.end);
      out.set(sub, offset);
      offset += sub.length;
    }

    return finish({
      headers: stripResponseHeaders(respHeaders),
      body: out
    });
  }

  try {
    var resp = (typeof $response === "object" && $response !== null) ? $response : null;
    if (!resp) {
      return finish({});
    }

    var rawStatus = resp.status !== undefined ? resp.status : resp.statusCode;
    if (rawStatus !== undefined && rawStatus !== null && rawStatus !== "") {
      var numStatus = Number(rawStatus);
      if (!isNaN(numStatus) && numStatus >= 400) {
        return finish({});
      }
    }

    var req = (typeof $request === "object" && $request !== null) ? $request : null;
    var url = req && req.url ? String(req.url) : "";
    if (url && !YOUTUBE_TARGET_RE.test(url)) {
      return finish({});
    }

    var rawBody = resp.body;
    if (rawBody === undefined || rawBody === null) {
      return finish({});
    }

    var isBinaryInput = false;
    var bodyStr = "";
    var u8 = null;

    if (typeof rawBody === "string") {
      if (rawBody.length === 0) {
        return finish({});
      }
      bodyStr = rawBody;
    } else {
      var rawTag = toStr.call(rawBody);
      if ((typeof Uint8Array !== "undefined" && rawBody instanceof Uint8Array) || rawTag === "[object Uint8Array]") {
        u8 = rawBody;
      } else if ((typeof ArrayBuffer !== "undefined" && rawBody instanceof ArrayBuffer) || rawTag === "[object ArrayBuffer]") {
        u8 = new Uint8Array(rawBody);
      } else if (typeof ArrayBuffer !== "undefined" && typeof ArrayBuffer.isView === "function" && ArrayBuffer.isView(rawBody)) {
        u8 = new Uint8Array(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength);
      } else {
        return finish({});
      }

      if (!u8 || u8.length === 0) {
        return finish({});
      }
      isBinaryInput = true;
    }

    var contentType = getHeaderCaseInsensitive(resp.headers, "content-type").toLowerCase();
    var ctHasJson = contentType.indexOf("json") !== -1;

    if (!isBinaryInput || ctHasJson || firstNonWhitespaceByte(u8) === 0x7B) {
      var text = isBinaryInput ? bytesToUtf8(u8) : bodyStr;
      return processJsonPayload(text, isBinaryInput, resp.headers);
    }

    if (url && YOUTUBE_PLAYER_RE.test(url)) {
      return processProtobufPlayer(u8, resp.headers);
    }

    return finish({});
  } catch (err) {
    return finish({});
  }
})();
