/***********************************************
 * dth206 - Spotify AdBlock Engine (v11.2)
 * Author: dth206
 * Repository: https://github.com/dth20006/shadow
 * Hosts: spclient.wg.spotify.com, *-spclient.spotify.com
 * Mode: http-request & http-response
 ***********************************************/
(function () {
  "use strict";

  var hasOwn = Object.prototype.hasOwnProperty;
  var toStr = Object.prototype.toString;

  var MAX_JSON_DEPTH = 24;
  var SPCLIENT_HOST_RE = /^(?:spclient\.wg|[a-z0-9-]+-spclient)\.spotify\.com$/i;

  var BLOCKED_URL_SUBSTRINGS = [
    "accounts.spotify.com",
    "login5.spotify.com",
    "dealer.spotify.com",
    "scdn.co",
    "akamaized.net"
  ];

  var STRIP_HEADER_MAP = {
    "content-length": true,
    "etag": true,
    "content-encoding": true,
    "transfer-encoding": true
  };

  var AD_OBJECT_KEYS = {
    "ads": true,
    "ad_slots": true,
    "adSlots": true,
    "sponsored": true,
    "sponsored_recommendation": true,
    "sponsorship": true,
    "audio_ad": true,
    "video_ad": true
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

  function isAdEndpointPath(lowerPath) {
    return lowerPath.indexOf("/ads/") !== -1 ||
      lowerPath.indexOf("/ad-logic/") !== -1 ||
      lowerPath.indexOf("/gabo-receiver-service/") !== -1;
  }

  function isAdArrayObject(item) {
    if (!isPlainObject(item)) {
      return false;
    }
    if (hasOwn.call(item, "is_ad") && item.is_ad === true) {
      return true;
    }
    if (hasOwn.call(item, "isAd") && item.isAd === true) {
      return true;
    }
    if (hasOwn.call(item, "ad_id") && Boolean(item.ad_id)) {
      return true;
    }
    return false;
  }

  function cleanSpotifyNode(node, depth, state) {
    if (depth > MAX_JSON_DEPTH || node === null || typeof node !== "object") {
      return;
    }

    if (isArray(node)) {
      var writeIdx = 0;
      var i;
      for (i = 0; i < node.length; i++) {
        var item = node[i];
        if (isAdArrayObject(item)) {
          state.changed = true;
          continue;
        }
        cleanSpotifyNode(item, depth + 1, state);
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
        cleanSpotifyNode(child, depth + 1, state);
      }
    }
  }

  try {
    var req = (typeof $request === "object" && $request !== null) ? $request : null;
    if (!req || !req.url) {
      return finish({});
    }

    var url = String(req.url);
    var lowerUrl = url.toLowerCase();
    var i;
    for (i = 0; i < BLOCKED_URL_SUBSTRINGS.length; i++) {
      if (lowerUrl.indexOf(BLOCKED_URL_SUBSTRINGS[i]) !== -1) {
        return finish({});
      }
    }

    var parsedUrl = url.match(/^https?:\/\/([^/?#]+)(\/[^?#]*)?/i);
    if (!parsedUrl) {
      return finish({});
    }

    var hostPort = parsedUrl[1].toLowerCase();
    if (hostPort.indexOf("@") !== -1) {
      return finish({});
    }
    var colonIdx = hostPort.indexOf(":");
    var host = colonIdx !== -1 ? hostPort.slice(0, colonIdx) : hostPort;
    if (!SPCLIENT_HOST_RE.test(host)) {
      return finish({});
    }

    var lowerPath = parsedUrl[2] ? parsedUrl[2].toLowerCase() : "/";
    var resp = (typeof $response === "object" && $response !== null) ? $response : null;

    if (!resp) {
      if (isAdEndpointPath(lowerPath)) {
        return finish({
          response: {
            status: 200,
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: "{}"
          }
        });
      }
      return finish({});
    }

    var rawStatus = resp.status !== undefined ? resp.status : resp.statusCode;
    if (rawStatus !== undefined && rawStatus !== null && rawStatus !== "") {
      var numStatus = Number(rawStatus);
      if (!isNaN(numStatus) && numStatus >= 400) {
        return finish({});
      }
    }

    if (isAdEndpointPath(lowerPath)) {
      return finish({
        headers: stripResponseHeaders(resp.headers),
        body: "{}"
      });
    }

    if (typeof resp.body !== "string" || resp.body.length === 0 || typeof JSON === "undefined") {
      return finish({});
    }

    var data;
    try {
      data = JSON.parse(resp.body);
    } catch (e) {
      return finish({});
    }

    if (!data || typeof data !== "object") {
      return finish({});
    }

    var state = { changed: false };
    cleanSpotifyNode(data, 0, state);

    if (!state.changed) {
      return finish({});
    }

    return finish({
      headers: stripResponseHeaders(resp.headers),
      body: JSON.stringify(data)
    });
  } catch (err) {
    return finish({});
  }
})();
