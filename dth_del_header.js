// dth206 - Request Header Cache Killer v10.7
// Strip ETag / If-None-Match / Cache headers case-insensitively without duplicate keys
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

  try {
    var request = (typeof $request === "object" && $request !== null) ? $request : null;
    if (!request) {
      return finish({});
    }

    var headers = (request.headers && typeof request.headers === "object") ? request.headers : {};
    var modified = {};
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

    for (var k in headers) {
      if (!hasOwn(headers, k)) continue;
      if (!stripMap[String(k).toLowerCase()]) {
        modified[k] = headers[k];
      }
    }

    modified["Cache-Control"] = "no-cache";

    return finish({ headers: modified });
  } catch (error) {
    return finish({});
  }
})();
