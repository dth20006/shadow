// Shared module control: enabled=false bypasses every rewrite in this script.
(function () {
    var diagnosticsEnabled = false;
    if (typeof $argument !== "undefined") {
        var clean = typeof $argument === "string" ? $argument.trim().replace(/^["']|["']$/g, "") : "";
        var control = /^enabled=(true|false)(?:&diagnostics=(true|false))?$/i.exec(clean);
        if (!control || control[1].toLowerCase() === "false") {
            if (typeof console !== "undefined" && typeof console.log === "function") {
                console.log("[Locket v13] bypass: " + (control ? "enabled=false" : "invalid module argument"));
            }
            $done({});
            return;
        }
        diagnosticsEnabled = !!control[2] && control[2].toLowerCase() === "true";
    }
    // Author: Nguyen Tien Thuong

    var CONTEXT_KEY = "locket.filter.context";

    // Fill in your own deployed render-server URL (see render-server/README.md).
    var PHOTOBOOTH_RENDER_SERVER = "https://locket-photobooth-server-qdub.onrender.com";
    var PHOTOBOOTH_FRAME_IDS = [
        "hpu2_red", "hpu2_pink", "hpu2_single",
        "tet_an_khang", "tet_ao_dai", "tet_meo_dao", "tet_meo_lixi", "tet_mua_lan",
        "vang_trang_ngot_ngao", "noel_santa", "noel_cay_thong", "noel_candy", "noel_gui_santa", "noel_doodle",
        "day_to_hong", "khen_che", "melody_pink"
    ];

    var URL_KEYS = [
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
    var FILTER_ENDPOINT_RE = /(?:generateFilteredImage|applyFilter|generateCameraFilter)/i;
    var TARGET_HOST_RE = /^https:\/\/(?:[^/]+\.)?(?:locketcamera\.com|cloudfunctions\.net|a\.run\.app)(?::443)?\//i;

    function notifyDiagnostic(outcome, message) {
        if (!diagnosticsEnabled) return;
        try {
            if (typeof $notification === "undefined" || typeof $notification.post !== "function") return;
            var key = "locket.filter.diagnostics.request." + outcome;
            var now = Date.now();
            var store = typeof $persistentStore !== "undefined" ? $persistentStore : null;
            if (store && typeof store.read === "function") {
                var last = Number(store.read(key));
                if (last > 0 && now >= last && now - last < 60000) return;
            }
            $notification.post("Locket Filter - chẩn đoán", "Request: " + outcome, message);
            if (store && typeof store.write === "function") store.write(String(now), key);
        } catch (e) {
            // Diagnostic API/storage failures must not block the rewrite.
        }
    }

    function isPlainObject(val) {
        return val !== null && typeof val === "object" && Object.prototype.toString.call(val) === "[object Object]";
    }

    function trimStr(val) {
        return (typeof val === "string") ? val.replace(/^\s+|\s+$/g, "") : "";
    }

    function storeWrite(key, val) {
        try {
            if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.write === "function") {
                $persistentStore.write(String(val), key);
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
        if (isPlainObject(obj.input)) buckets.push(obj.input);
        if (isPlainObject(obj.payload)) buckets.push(obj.payload);

        for (var b = 0; b < buckets.length; b++) {
            var node = buckets[b];
            for (var k = 0; k < URL_KEYS.length; k++) {
                var candidate = normalizeImageUrl(node[URL_KEYS[k]]);
                if (candidate && isHttpUrl(candidate)) return candidate;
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

    function isPhotoboothFrameFilter(filterId) {
        var id = trimStr(filterId).toLowerCase();
        if (!id) return false;
        for (var i = 0; i < PHOTOBOOTH_FRAME_IDS.length; i++) {
            if (PHOTOBOOTH_FRAME_IDS[i] === id) return true;
        }
        return false;
    }

    function isFrameOverlayFilter(filterId) {
        var id = trimStr(filterId).toLowerCase();
        if (!id) return false;
        var prefixes = ["frame_", "khung_", "pb_", "trend_", "cmt_"];
        for (var i = 0; i < prefixes.length; i++) {
            if (id.indexOf(prefixes[i]) === 0) return true;
        }
        return false;
    }

    function isColorLutFilter(filterId) {
        var id = trimStr(filterId).toLowerCase();
        if (!id) return false;
        var prefixes = ["cf_", "mt_", "photo_effect_", "lut_"];
        for (var i = 0; i < prefixes.length; i++) {
            if (id.indexOf(prefixes[i]) === 0) return true;
        }
        return false;
    }

    function getWsrvLutQuery(filterId) {
        var id = trimStr(filterId).toLowerCase();
        if (!id) return "";
        if (id.indexOf("bw") >= 0 || id.indexOf("mono") >= 0) return "filt=greyscale&con=12";
        if (id.indexOf("film") >= 0 || id.indexOf("retro") >= 0 || id.indexOf("vintage") >= 0) return "filt=sepia&con=5";
        if (id.indexOf("pastel") >= 0 || id.indexOf("glow") >= 0 || id.indexOf("dewy") >= 0) return "mod=1.05,0.88";
        if (id.indexOf("warm") >= 0 || id.indexOf("sunny") >= 0) return "mod=1.04,1.12,15";
        if (id.indexOf("cool") >= 0 || id.indexOf("blue") >= 0 || id.indexOf("cinema") >= 0) return "mod=0.98,0.92,195";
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
        storeWrite(CONTEXT_KEY, JSON.stringify({ imageUrl: clean, filterId: trimStr(filterId), ts: Date.now() }));
    }

    function buildSuccessPayload(url, filterId) {
        var cleanUrl = normalizeImageUrl(url);
        var fid = trimStr(filterId) || "custom_filter";
        return {
            ok: true,
            result: {
                status: 200, success: true, filter_id: fid, filterId: fid,
                is_blurred: false, isBlurred: false, requires_gold: false, requiresGold: false,
                outputUrl: cleanUrl, output_url: cleanUrl, output_image_url: cleanUrl, outputImageUrl: cleanUrl,
                url: cleanUrl, imageUrl: cleanUrl, image_url: cleanUrl,
                filtered_image_url: cleanUrl, filteredImageUrl: cleanUrl
            }
        };
    }

    function buildMock200Response(url, filterId) {
        return {
            status: 200,
            headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache, no-store" },
            body: JSON.stringify(buildSuccessPayload(url, filterId))
        };
    }

    function callPhotoboothCompose(cleanUrl, filterId) {
        if (typeof $httpClient === "undefined" || !$httpClient || typeof $httpClient.post !== "function") {
            notifyDiagnostic("photobooth-fallback", "Không có $httpClient khả dụng; trả ảnh gốc không ghép khung.");
            return { response: buildMock200Response(cleanUrl, filterId) };
        }
        $httpClient.post({
            url: PHOTOBOOTH_RENDER_SERVER + "/compose",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ frameId: filterId, photos: [cleanUrl] }),
            timeout: 20
        }, function (err, resp, body) {
            var code = resp ? Number(resp.status || resp.statusCode || 0) : 0;
            var parsed = (!err && code === 200) ? parseJsonSafe(body) : null;
            var resultUrl = (parsed && parsed.ok && typeof parsed.url === "string") ? parsed.url : "";
            if (resultUrl) {
                saveFilterContext(resultUrl, filterId);
                notifyDiagnostic("photobooth-rendered", "Đã ghép ảnh thật qua render-server.");
                $done({ response: buildMock200Response(resultUrl, filterId) });
            } else {
                notifyDiagnostic("photobooth-error", "Render-server lỗi hoặc không khả dụng; trả ảnh gốc không ghép khung.");
                $done({ response: buildMock200Response(cleanUrl, filterId) });
            }
        });
        return undefined;
    }

    function rewriteFilterRequest() {
        if (!$request || !TARGET_HOST_RE.test($request.url || "") || !FILTER_ENDPOINT_RE.test($request.url || "")) {
            return {};
        }
        var bodyObj = parseJsonSafe(typeof $request.body === "string" ? $request.body : "");
        if (!isPlainObject(bodyObj)) {
            notifyDiagnostic("skipped", "Body không phải JSON hợp lệ; giữ nguyên request.");
            return {};
        }

        var rawUrl = extractUrlFromPayload(bodyObj);
        var cleanUrl = normalizeImageUrl(rawUrl);
        var filterId = extractFilterId(bodyObj);

        if (cleanUrl) saveFilterContext(cleanUrl, filterId);

        if (isPhotoboothFrameFilter(filterId) && cleanUrl && isHttpUrl(cleanUrl)) {
            return callPhotoboothCompose(cleanUrl, filterId);
        }

        if (isFrameOverlayFilter(filterId) && cleanUrl && isHttpUrl(cleanUrl)) {
            notifyDiagnostic("mocked", "Khung overlay: trả 200 tức thì, không gọi máy chủ.");
            return { response: buildMock200Response(cleanUrl, filterId) };
        }

        if (isColorLutFilter(filterId) && cleanUrl && isHttpUrl(cleanUrl)) {
            var wsrvUrl = buildWsrvLutUrl(cleanUrl, filterId);
            if (wsrvUrl && typeof $httpClient !== "undefined" && $httpClient && typeof $httpClient.get === "function") {
                $httpClient.get({ url: wsrvUrl, timeout: 4 }, function (err, resp) {
                    var code = resp ? Number(resp.status || resp.statusCode || 0) : 0;
                    var chosenUrl = (!err && code === 200) ? wsrvUrl : cleanUrl;
                    saveFilterContext(chosenUrl, filterId);
                    notifyDiagnostic("lut-applied", "Bộ lọc màu đã áp qua wsrv.nl (fallback nếu lỗi).");
                    $done({ response: buildMock200Response(chosenUrl, filterId) });
                });
                return undefined;
            }
            notifyDiagnostic("lut-fallback", "Không có $httpClient khả dụng; trả ảnh gốc không áp LUT.");
            return { response: buildMock200Response(cleanUrl, filterId) };
        }

        notifyDiagnostic("passthrough", "Không khớp khung overlay hoặc LUT màu; chuyển tiếp nguyên trạng.");
        return {};
    }

    var out = rewriteFilterRequest();
    if (out !== undefined) $done(out);
})();
