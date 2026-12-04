/***********************************************
 * 👑 dth206 - Locket Gold VIP RevenueCat Unlock
 * Author: dth206
 * Repository: https://github.com/dth20006/shadow
 * Supports: /subscribers, /receipts, /product_entitlement_mapping, /offerings
 * Gold Since: 2006-01-26
 ***********************************************/
(function () {
  "use strict";

  var GOLD_SINCE = "2006-01-26T00:00:00Z";
  var GOLD_UNTIL = "2099-12-31T23:59:59Z";
  var PRODUCT_ID = "locket_2400_1y";

  var ENT_KEYS = [
    "Gold", "gold", "locket_gold", "pro", "photobooth", "video_60s", "vip",
    "ai_features", "ai_camera", "filters", "filter", "Filters", "Filter",
    "camera_filters", "all_filters", "effects", "effect_pack_20",
    "video", "video_upload", "camera_roll", "camera_roll_enabled",
    "camera_roll_video", "extended_video", "longer_video", "longer_videos",
    "video_15s", "video_30s", "video_duration", "longer_video_30s",
    "camera_roll_video_30s", "video_upload_30s", "upload_video_30s",
    "upload_video", "video_trim", "video_trimming", "captions", "caption",
    "custom_captions", "long_captions", "dynamic_captions", "overlays",
    "overlay", "overlay_picker", "overlay_items", "overlay_navigator",
    "unlimited_friends", "custom_widget_frames", "widget_frames",
    "custom_frames", "widget_frame", "frames", "custom_widget_frame",
    "streak_recovery", "streakRecovery", "app_icon_picker", "app_icons",
    "camera_theme", "camera_themes", "themes", "theme", "locket_views",
    "moment_views", "profile_badge", "profileBadge", "gold_since_badge",
    "goldSinceBadge", "gold_badge", "badge", "remove_ads", "groups",
    "qr_code", "user_qr"
  ];

  var SUB_KEYS = [
    "locket_2400_1y",
    "locket_1600_1y",
    "locket_299_1m",
    "locket_199_1m",
    "locket_gold_annual",
    "locket_gold_monthly",
    "locket_gold_yearly",
    "com.locket02.premium.yearly"
  ];

  var PEM_PRODUCTS = [
    "locket_2400_1y",
    "locket_1600_1y",
    "locket_299_1m",
    "locket_199_1m",
    "locket_gold_annual",
    "locket_gold_monthly",
    "locket_gold_yearly",
    "Gold"
  ];

  var OFFERINGS_DATA = {
    current_offering_id: "locket_299",
    custom_web_checkout_enabled: true,
    offerings: [
      {
        description: "Locket Gold (Monthly + Yearly)",
        identifier: "locket_299",
        metadata: null,
        packages: [
          { identifier: "$rc_monthly", platform_product_identifier: "locket_299_1m" },
          { identifier: "$rc_annual", platform_product_identifier: "locket_2400_1y" }
        ]
      },
      {
        description: "Locket Gold $1.99 (Monthly + Yearly)",
        identifier: "locket_199",
        metadata: null,
        packages: [
          { identifier: "$rc_monthly", platform_product_identifier: "locket_199_1m" },
          { identifier: "$rc_annual", platform_product_identifier: "locket_1600_1y" }
        ]
      }
    ],
    placements: { fallback_offering_id: "locket_299" }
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

  function stripResponseHeaders(headers) {
    var out = {};
    if (!headers || typeof headers !== "object") return out;
    var stripMap = {
      "content-length": true,
      "etag": true,
      "content-encoding": true,
      "transfer-encoding": true
    };
    for (var k in headers) {
      if (hasOwn(headers, k) && !stripMap[String(k).toLowerCase()]) {
        out[k] = headers[k];
      }
    }
    return out;
  }

  function formatNowIso() {
    try {
      if (typeof Date.prototype.toISOString === "function") {
        return new Date().toISOString();
      }
    } catch (e) {}
    return "2026-01-01T00:00:00Z";
  }

  try {
    var req = (typeof $request === "object" && $request !== null) ? $request : null;
    var resp = (typeof $response === "object" && $response !== null) ? $response : null;
    if (!resp) {
      return finish({});
    }

    var rawStatus = resp.status !== undefined ? resp.status : resp.statusCode;
    if (rawStatus !== undefined && rawStatus !== null && Number(rawStatus) >= 500) {
      return finish({});
    }

    var url = req && req.url ? String(req.url) : "";
    if (url && url.toLowerCase().indexOf("revenuecat.com") === -1) {
      return finish({});
    }

    if (typeof JSON === "undefined") {
      return finish({});
    }

    var cleanedHeaders = stripResponseHeaders(resp.headers);

    if (url.indexOf("product_entitlement_mapping") !== -1) {
      var pemMap = {};
      var i;
      for (i = 0; i < PEM_PRODUCTS.length; i++) {
        var pid = PEM_PRODUCTS[i];
        pemMap[pid] = {
          product_identifier: pid,
          entitlements: ENT_KEYS
        };
      }
      return finish({
        headers: cleanedHeaders,
        body: JSON.stringify({ product_entitlement_mapping: pemMap })
      });
    }

    if (url.indexOf("/offerings") !== -1) {
      return finish({
        headers: cleanedHeaders,
        body: JSON.stringify(OFFERINGS_DATA)
      });
    }

    if (!url || url.indexOf("/subscribers") !== -1 || url.indexOf("/receipts") !== -1) {
      var rawBody = (typeof resp.body === "string" && resp.body) ? resp.body : "{}";
      var obj = {};
      try {
        obj = JSON.parse(rawBody);
      } catch (e) {
        return finish({});
      }
      if (!obj || typeof obj !== "object") {
        obj = {};
      }

      var uidMatch = url.match(/\/subscribers\/([^/?]+)/);
      var extractedUid = uidMatch ? decodeURIComponent(uidMatch[1]) : "dth206_gold_vip";
      var nowIso = formatNowIso();
      var nowMs = new Date().getTime();

      obj.Attention = "Locket Gold VIP - Kich hoat thanh cong boi dth206!";
      obj.request_date = nowIso;
      obj.request_date_ms = nowMs;
      obj.subscriber = obj.subscriber && typeof obj.subscriber === "object" ? obj.subscriber : {};
      obj.subscriber.first_seen = GOLD_SINCE;
      obj.subscriber.last_seen = nowIso;
      obj.subscriber.original_app_user_id = obj.subscriber.original_app_user_id || extractedUid;
      obj.subscriber.original_purchase_date = GOLD_SINCE;
      obj.subscriber.management_url = "https://apps.apple.com/account/subscriptions";
      obj.subscriber.non_subscriptions = obj.subscriber.non_subscriptions || {};
      obj.subscriber.other_purchases = obj.subscriber.other_purchases || {};
      obj.subscriber.subscriber_attributes = obj.subscriber.subscriber_attributes || {};
      obj.subscriber.subscriptions = obj.subscriber.subscriptions || {};
      obj.subscriber.entitlements = obj.subscriber.entitlements || {};

      var subTemplate = {
        auto_resume_date: null,
        billing_issues_detected_at: null,
        expires_date: GOLD_UNTIL,
        grace_period_expires_date: null,
        is_sandbox: false,
        management_url: "https://apps.apple.com/account/subscriptions",
        original_purchase_date: GOLD_SINCE,
        ownership_type: "PURCHASED",
        period_type: "normal",
        price: { amount: 399000.0, currency: "VND" },
        product_plan_identifier: null,
        purchase_date: GOLD_SINCE,
        refunded_at: null,
        store: "app_store",
        store_transaction_id: "2000001108724193",
        unsubscribe_detected_at: null
      };

      var sIdx;
      for (sIdx = 0; sIdx < SUB_KEYS.length; sIdx++) {
        obj.subscriber.subscriptions[SUB_KEYS[sIdx]] = subTemplate;
      }

      var entTemplate = {
        expires_date: GOLD_UNTIL,
        grace_period_expires_date: null,
        original_purchase_date: GOLD_SINCE,
        ownership_type: "PURCHASED",
        product_identifier: PRODUCT_ID,
        purchase_date: GOLD_SINCE,
        store: "app_store"
      };

      var eIdx;
      for (eIdx = 0; eIdx < ENT_KEYS.length; eIdx++) {
        obj.subscriber.entitlements[ENT_KEYS[eIdx]] = entTemplate;
      }

      return finish({
        headers: cleanedHeaders,
        body: JSON.stringify(obj)
      });
    }

    return finish({});
  } catch (err) {
    return finish({});
  }
})();
