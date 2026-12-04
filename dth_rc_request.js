// dth206 - Firebase Remote Config Request Optimizer v10.7
// Strips all cache/ETag headers case-insensitively and sets US region fields
// Author: dth206 | https://github.com/dth20006/shadow

(function () {
  "use strict";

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

  try {
    var req = (typeof $request === "object" && $request !== null) ? $request : null;
    if (!req) {
      return finish({});
    }

    var url = String(req.url || "");
    var target = /^https?:\/\/firebaseremoteconfig\.googleapis\.com(?::\d+)?\/v1\/projects\/[^/]+\/namespaces\/firebase:fetch(?:\?|$)/i;
    if (!target.test(url)) {
      return finish({});
    }

    if (req.method && String(req.method).toUpperCase() !== "POST") {
      return finish({});
    }

    var rawHeaders = (req.headers && typeof req.headers === "object") ? req.headers : {};
    var headers = {};
    var stripMap = {
      "if-none-match": true,
      "x-goog-if-none-match": true,
      "if-modified-since": true,
      "x-revenuecat-etag": true,
      "etag": true,
      "cache-control": true,
      "pragma": true,
      "x-if-none-match": true
    };

    for (var k in rawHeaders) {
      if (!hasOwn(rawHeaders, k)) continue;
      if (!stripMap[String(k).toLowerCase()]) {
        headers[k] = rawHeaders[k];
      }
    }

    headers["Cache-Control"] = "no-cache";

    var decoded = null;
    if (req.body && typeof JSON !== "undefined") {
      try {
        decoded = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      } catch (e) {
        decoded = null;
      }
    }

    if (isObject(decoded)) {
      var body = {};
      for (var bk in decoded) {
        if (hasOwn(decoded, bk) && bk !== "region_code") {
          body[bk] = decoded[bk];
        }
      }
      // Only set valid FetchRemoteConfigRequest Protobuf fields (region_code causes HTTP 400!)
      body.country_code = "us";
      body.time_zone = "America/New_York";
      for (var hk in headers) {
        if (hasOwn(headers, hk) && String(hk).toLowerCase() === "content-length") {
          delete headers[hk];
        }
      }
      return finish({ body: JSON.stringify(body), headers: headers });
    }

    return finish({ headers: headers });
  } catch (err) {
    return finish({});
  }
})();
