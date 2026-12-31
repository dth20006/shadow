// dth206 - Locket Endpoint Sniffer v1
// Bat moi request HTTPS -> loc bo host rac (quang cao/analytics) -> luu endpoint la + ban thong bao niem yet.
// Khong sua request: $done({}) tra request y nguyen, app chay binh thuong.
// Ban quyen: dth206 | https://github.com/dth20006/shadow

(function () {
  "use strict";

  var SEEN_KEY = "dth_sniff_seen_v1";
  var MAX_SEEN = 400;

  // Host rac: bo qua hoan toan (khong luu, khong bao)
  var NOISE = /appsflyer|moloco|vungle|app-analytics|app-measurement|snapkit|revenuecat|apple\.com|gstatic|googleapis\.com|google\.com|doubleclick|icloud|telegram|t\.me|ams\.|ads\.|mopub|unityads|applovin|facebook\.net|googleads/i;

  // Host / path dang can xem: co thong bao
  var IMPORTANT_HOST = /locketcamera|cloudfunctions|a\.run\.app|firestore/i;
  var IMPORTANT_PATH = /filter|effect|look|makeover|ai|face|beauty|photo|booth|collage|strip|gold|premium|credit|subscription|purchase/i;

  function finish(o) {
    try { $done(o || {}); } catch (e) {}
  }

  try {
    var req = (typeof $request === "object" && $request) ? $request : null;
    if (!req) return finish({});

    var rawUrl = String(req.url || "");
    if (!rawUrl) return finish({});

    var m = rawUrl.match(/^https?:\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?/i);
    if (!m) return finish({});

    var host = String(m[1] || "").toLowerCase();
    var path = m[2] || "/";
    var query = m[3] || "";
    var method = String(req.method || "GET").toUpperCase();

    if (NOISE.test(host)) return finish({});

    var key = method + " " + host + path;

    var seen = [];
    try {
      var raw = $persistentStore.read(SEEN_KEY);
      if (raw) seen = JSON.parse(raw) || [];
    } catch (e) { seen = []; }
    if (!(seen instanceof Array)) seen = [];

    if (seen.indexOf(key) === -1) {
      seen.push(key);
      if (seen.length > MAX_SEEN) seen = seen.slice(seen.length - MAX_SEEN);
      try { $persistentStore.write(JSON.stringify(seen), SEEN_KEY); } catch (e) {}

      var interesting = IMPORTANT_HOST.test(host) || IMPORTANT_PATH.test(path);
      if (interesting) {
        var tag = "🔎 Locket sniff";
        var low = path.toLowerCase();
        if (/photobooth|photo_booth|photo-booth|collage|strip/i.test(low)) tag = "📸 PhotoBooth";
        else if (/filter|effect|look|makeover|ai|face|beauty/i.test(low)) tag = "🎨 Filter";

        var title = tag + " · " + method;
        var sub = (path.length > 96 ? path.slice(0, 96) + "…" : path);
        var body = host + (query ? (" " + query.slice(0, 70)) : "");

        try { $notification.post(title, sub, body); } catch (e) {}
      }
    }

    return finish({});
  } catch (err) {
    return finish({});
  }
})();
