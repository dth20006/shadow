/***********************************************
 * 👑 dth206 - Locket Gold VIP RevenueCat Activator (v11.1)
 * Author: dth206
 * Repository: https://github.com/dth20006/shadow
 * Hosts: api.revenuecat.com, rc-backup.com
 * Endpoints: /subscribers, /receipts, /product_entitlement_mapping, /offerings
 * Gold Since: 2006-01-26
 ***********************************************/
(function () {
  "use strict";

  var SETTINGS = {
    goldSince: "2006-01-26T00:00:00Z",
    goldSinceTz: "2006-01-26T00:00:00+07:00",
    goldUntil: "2099-12-31T23:59:59Z",
    productId: "locket_2400_1y"
  };

  var ENT_KEYS = [
    "Gold", "gold", "locket_gold", "pro", "photobooth", "video_60s", "vip",
    "ai_features", "ai_camera", "ai_lens", "ai_effects",
    "filters", "filter", "Filters", "Filter", "camera_filters", "all_filters",
    "effects", "effect_pack_20", "video", "video_upload", "camera_roll_video",
    "extended_video", "longer_video", "longer_videos", "video_15s", "video_30s",
    "video_duration", "longer_video_30s", "camera_roll_video_30s", "video_upload_30s",
    "upload_video_30s", "upload_video", "longer_video_upload", "extended_video_upload",
    "upload_longer_video", "upload_extended_video", "camera_roll_longer_video",
    "camera_roll_extended_video", "camera_roll_30s", "camera_roll_15s",
    "allow_30s_video", "allow_longer_video", "30s_video", "30s_video_upload",
    "30s_camera_roll", "video_trim", "video_trimming", "video_trimmer",
    "camera_roll_trim", "camera_roll_video_trim", "gallery_video", "gallery_video_30s",
    "gallery_upload", "library_video", "library_video_30s", "photo_library_video",
    "photo_library_video_30s", "gold_camera_roll", "gold_camera_roll_video",
    "gold_video_upload", "gold_video_30s", "gold_video_15s", "gold_longer_video",
    "gold_extended_video", "captions", "caption", "custom_captions", "custom_caption",
    "extended_captions", "extended_caption", "long_captions", "long_caption",
    "dynamic_captions", "dynamic_caption", "caption_styles", "caption_icons",
    "caption_options", "caption_prompts", "zodiac_captions", "holiday_captions",
    "quote_captions", "breaking_news", "breaking_news_caption", "color_palette",
    "music_caption", "link_caption", "poll_caption", "weather_caption",
    "location_caption", "time_caption", "review_caption", "streak_caption",
    "locket_count_caption", "unlimited_captions", "all_captions", "all_overlays",
    "overlays", "overlay", "overlay_picker", "overlay_items", "overlay_navigator",
    "music", "poll", "links", "link", "comments", "comment", "rollcall",
    "private_mode", "viewer_mode", "private_viewing", "close_friends", "best_friends",
    "privacy", "unlimited_friends", "custom_widget_frames", "widget_frames",
    "custom_frames", "widget_frame", "frames", "custom_widget_frame", "widget",
    "widgets", "streak_recovery", "streakRecovery", "app_icon_picker", "app_icons",
    "custom_app_icons", "app_icon", "camera_roll", "camera_roll_enabled",
    "camera_theme", "camera_themes", "themes", "theme", "locket_views",
    "moment_views", "locket_view", "moment_view", "profile_badge", "profileBadge",
    "gold_since_badge", "goldSinceBadge", "gold_badge_profile_menu", "gold_badge",
    "badge", "crown", "gold_crown", "crown_badge", "gold_profile_badge",
    "profile_gold_badge", "gold_crown_badge", "vip_badge", "subscriber_badge",
    "membership_badge", "gold_member", "gold_status", "profile_badge_enabled",
    "badge_enabled", "gold_badge_enabled", "locket_badge", "locket_crown",
    "locket_gold_badge", "remove_ads", "groups", "qr_code", "user_qr", "qr_user"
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

  var PEM_ENTITLEMENTS = [
    "Gold", "pro", "photobooth", "video_60s", "ai_features", "unlimited_friends",
    "custom_widget_frames", "streak_recovery", "streakRecovery", "app_icon_picker",
    "camera_roll", "camera_roll_video", "video_upload", "camera_theme",
    "locket_views", "long_captions", "longer_video", "longer_videos",
    "video_15s", "video_30s", "video_duration", "video_upload_30s",
    "camera_roll_video_30s", "longer_video_30s", "upload_video_30s",
    "longer_video_upload", "extended_video_upload", "upload_longer_video",
    "upload_extended_video", "camera_roll_longer_video", "camera_roll_30s",
    "30s_video_upload", "video_trim", "video_trimming", "photo_library_video",
    "photo_library_video_30s", "gallery_video_30s", "profile_badge", "profileBadge",
    "gold_since_badge", "goldSinceBadge", "remove_ads", "groups", "filters",
    "camera_filters", "effect_pack_20", "captions", "overlays", "qr_code", "user_qr"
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
        description: "Locket Gold (Monthly only)",
        identifier: "locket_299_monthly",
        metadata: null,
        packages: [
          { identifier: "$rc_monthly", platform_product_identifier: "locket_299_1m_only" }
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
    var lowerUrl = url.toLowerCase();
    if (!lowerUrl || (lowerUrl.indexOf("revenuecat.com") === -1 && lowerUrl.indexOf("rc-backup.com") === -1)) {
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
          entitlements: PEM_ENTITLEMENTS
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

    if (url.indexOf("/subscribers") !== -1 || url.indexOf("/receipts") !== -1) {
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

      obj.request_date = nowIso;
      obj.request_date_ms = nowMs;
      obj.subscriber = obj.subscriber && typeof obj.subscriber === "object" ? obj.subscriber : {};
      obj.subscriber.first_seen = SETTINGS.goldSince;
      obj.subscriber.last_seen = nowIso;
      obj.subscriber.management_url = "https://apps.apple.com/account/subscriptions";
      obj.subscriber.non_subscriptions = obj.subscriber.non_subscriptions || {};
      obj.subscriber.original_app_user_id = obj.subscriber.original_app_user_id || extractedUid;
      obj.subscriber.original_application_version = obj.subscriber.original_application_version || null;
      obj.subscriber.original_purchase_date = SETTINGS.goldSince;
      obj.subscriber.other_purchases = obj.subscriber.other_purchases || {};
      obj.subscriber.subscriber_attributes = obj.subscriber.subscriber_attributes || {};
      obj.subscriber.entitlements = obj.subscriber.entitlements || {};
      obj.subscriber.subscriptions = obj.subscriber.subscriptions || {};

      var entTemplate = {
        expires_date: SETTINGS.goldUntil,
        grace_period_expires_date: null,
        original_purchase_date: SETTINGS.goldSince,
        ownership_type: "PURCHASED",
        product_identifier: SETTINGS.productId,
        purchase_date: SETTINGS.goldSince,
        store: "app_store"
      };
      var j;
      for (j = 0; j < ENT_KEYS.length; j++) {
        obj.subscriber.entitlements[ENT_KEYS[j]] = entTemplate;
      }

      var subTemplate = {
        auto_resume_date: null,
        billing_issues_detected_at: null,
        expires_date: SETTINGS.goldUntil,
        grace_period_expires_date: null,
        is_sandbox: false,
        original_purchase_date: SETTINGS.goldSince,
        ownership_type: "PURCHASED",
        period_type: "normal",
        product_plan_identifier: null,
        purchase_date: SETTINGS.goldSince,
        refunded_at: null,
        store: "app_store",
        unsubscribe_detected_at: null
      };
      var k;
      for (k = 0; k < SUB_KEYS.length; k++) {
        obj.subscriber.subscriptions[SUB_KEYS[k]] = subTemplate;
      }

      return finish({
        headers: cleanedHeaders,
        body: JSON.stringify(obj)
      });
    }

    return finish({});
  } catch (error) {
    return finish({});
  }
})();
