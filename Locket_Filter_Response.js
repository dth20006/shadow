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
    var CONTEXT_TTL_MS = 600000;

    var LOCK_FALSE_KEYS = [
        "is_locked", "locked", "requires_gold", "require_gold", "gold_only",
        "is_gold_only", "paywall", "show_paywall", "show_upsell", "upsell",
        "blurred", "is_blurred", "isBlurred", "blur", "needs_gold", "requiresGold"
    ];
    var UNLOCK_TRUE_KEYS = [
        "can_view", "unlocked", "is_unlocked", "isUnlocked", "is_free",
        "free", "can_use_filter", "can_use_filters", "allowed"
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
    var FILTER_ENDPOINT_RE = /(?:generateFilteredImage|applyFilter|generateCameraFilter)/i;
    var TARGET_HOST_RE = /^https:\/\/(?:[^/]+\.)?(?:locketcamera\.com|cloudfunctions\.net|a\.run\.app)(?::443)?\//i;

    function notifyDiagnostic(outcome, message) {
        if (!diagnosticsEnabled) return;
        try {
            if (typeof $notification === "undefined" || typeof $notification.post !== "function") return;
            var key = "locket.filter.diagnostics.response." + outcome;
            var now = Date.now();
            var store = typeof $persistentStore !== "undefined" ? $persistentStore : null;
            if (store && typeof store.read === "function") {
                var last = Number(store.read(key));
                if (last > 0 && now >= last && now - last < 60000) return;
            }
            $notification.post("Locket Filter - chẩn đoán", "Response: " + outcome, message);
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

    function cloneHeaders(headers) {
        return Object.assign({}, headers || {});
    }

    function deleteHeaderCI(headers, targets) {
        Object.keys(headers).forEach(function (key) {
            var lower = key.toLowerCase();
            if (targets.indexOf(lower) !== -1) delete headers[key];
        });
        return headers;
    }

    function storeRead(key) {
        try {
            if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.read === "function") {
                return $persistentStore.read(key) || "";
            }
        } catch (e) {}
        return "";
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

    function readFilterContext() {
        var obj = parseJsonSafe(storeRead(CONTEXT_KEY));
        if (!isPlainObject(obj)) return null;
        var img = normalizeImageUrl(obj.imageUrl);
        if (!img || !isHttpUrl(img)) return null;
        return { imageUrl: img, filterId: trimStr(obj.filterId), ts: Number(obj.ts || 0) };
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

    function unblurNode(node, fallbackUrl, depth) {
        if (depth > 24 || node === null || typeof node !== "object") return false;
        var changed = false;

        if (Object.prototype.toString.call(node) === "[object Array]") {
            for (var i = 0; i < node.length; i++) {
                if (unblurNode(node[i], fallbackUrl, depth + 1)) changed = true;
            }
            return changed;
        }

        LOCK_FALSE_KEYS.forEach(function (lk) {
            if (Object.prototype.hasOwnProperty.call(node, lk) && node[lk] !== false) { node[lk] = false; changed = true; }
        });
        UNLOCK_TRUE_KEYS.forEach(function (uk) {
            if (Object.prototype.hasOwnProperty.call(node, uk) && node[uk] !== true) { node[uk] = true; changed = true; }
        });

        var cleanCandidate = "";
        URL_KEYS.forEach(function (uKey) {
            if (typeof node[uKey] === "string") {
                var norm = normalizeImageUrl(node[uKey]);
                if (norm !== node[uKey]) { node[uKey] = norm; changed = true; }
                if (!cleanCandidate && isHttpUrl(norm)) cleanCandidate = norm;
            }
        });
        if (!cleanCandidate && fallbackUrl) cleanCandidate = fallbackUrl;

        if (Object.prototype.hasOwnProperty.call(node, "output_url") || Object.prototype.hasOwnProperty.call(node, "outputUrl") ||
            Object.prototype.hasOwnProperty.call(node, "image_url") || Object.prototype.hasOwnProperty.call(node, "imageUrl")) {
            if (node.is_blurred !== false) { node.is_blurred = false; changed = true; }
            if (node.requires_gold !== false) { node.requires_gold = false; changed = true; }
        }

        Object.keys(node).forEach(function (key) {
            var child = node[key];
            if (child !== null && typeof child === "object") {
                if (unblurNode(child, fallbackUrl, depth + 1)) changed = true;
            }
        });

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

    function rewriteFilterResponse() {
        var url = String(($request && $request.url) || "");
        if (!TARGET_HOST_RE.test(url) || !FILTER_ENDPOINT_RE.test(url)) return {};
        if (!$response) return {};

        var status = parseNumericStatus($response);
        var reqObj = parseJsonSafe(($request && typeof $request.body === "string") ? $request.body : "");
        var ctx = readFilterContext();
        var ctxFresh = (ctx && (!ctx.ts || (Date.now() - ctx.ts) <= CONTEXT_TTL_MS)) ? ctx : null;

        var fallbackUrl = extractUrlFromPayload(reqObj) || (ctxFresh ? ctxFresh.imageUrl : (ctx ? ctx.imageUrl : ""));
        var fallbackFilterId = extractFilterId(reqObj) || (ctxFresh ? ctxFresh.filterId : (ctx ? ctx.filterId : ""));

        var parsed = parseJsonSafe($response.body);
        var hasErrorObj = isPlainObject(parsed) && (
            parsed.error !== undefined || parsed.errors !== undefined ||
            parsed.payment_required === true || parsed.success === false ||
            (isPlainObject(parsed.result) && (parsed.result.error !== undefined || parsed.result.errors !== undefined || parsed.result.success === false))
        );
        var respOutputUrl = extractUrlFromPayload(parsed);

        if (status >= 400 || hasErrorObj || !parsed || !respOutputUrl) {
            var resolvedUrl = respOutputUrl || fallbackUrl;
            if (resolvedUrl) {
                var resolvedFilterId = extractFilterId(parsed) || fallbackFilterId;
                var headersFix = cloneHeaders($response.headers);
                deleteHeaderCI(headersFix, ["content-length", "content-encoding", "transfer-encoding", "etag"]);
                headersFix["Content-Type"] = "application/json; charset=utf-8";
                headersFix["Cache-Control"] = "no-cache, no-store";
                notifyDiagnostic("recovered", "Lỗi máy chủ (status>=400 hoặc thiếu URL); đã phục hồi bằng ảnh gốc.");
                return { status: 200, headers: headersFix, body: JSON.stringify(buildSuccessPayload(resolvedUrl, resolvedFilterId)) };
            }
            notifyDiagnostic("skipped", "Lỗi máy chủ nhưng không có URL ảnh để phục hồi; giữ nguyên response.");
            return {};
        }

        if (!parsed || typeof parsed !== "object") return {};

        var changed = unblurNode(parsed, fallbackUrl, 0);

        if (!isPlainObject(parsed.result)) {
            parsed = buildSuccessPayload(respOutputUrl || fallbackUrl, fallbackFilterId);
            changed = true;
        } else {
            if (parsed.result.status !== 200) { parsed.result.status = 200; changed = true; }
            if (parsed.result.success !== true) { parsed.result.success = true; changed = true; }
            if (parsed.result.is_blurred !== false) { parsed.result.is_blurred = false; changed = true; }
            if (parsed.result.requires_gold !== false) { parsed.result.requires_gold = false; changed = true; }
        }

        if (!changed && status < 400) {
            notifyDiagnostic("unchanged", "Response máy chủ đã hợp lệ; không cần chỉnh sửa.");
            return {};
        }

        var respHeaders = cloneHeaders($response.headers);
        deleteHeaderCI(respHeaders, ["content-length", "content-encoding", "transfer-encoding", "etag"]);
        respHeaders["Content-Type"] = "application/json; charset=utf-8";

        notifyDiagnostic("rewritten", "Đã mở khóa filter (is_blurred=false, requires_gold=false).");
        return { headers: respHeaders, body: JSON.stringify(parsed) };
    }

    $done(rewriteFilterResponse());
})();
