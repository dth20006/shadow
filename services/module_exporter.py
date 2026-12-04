"""Module 3: Config Exporter for Shadowrocket (.sgmodule), Loon (.module/.plugin), and Surge/QX (.conf)."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

DEFAULT_BASE_URL = "https://raw.githubusercontent.com/dth20006/shadow/main"
DEFAULT_MITM_HOSTS = (
    "api.revenuecat.com, rc-cdn.revenuecat.com, sdk.revenuecat.com, revenuecat.com, "
    "firebaseremoteconfig.googleapis.com, api.locketcamera.com, *.locketcamera.com, "
    "us-central1-locket-4252a.cloudfunctions.net"
)


def _normalize_params(params: dict[str, Any] | None) -> dict[str, str]:
    raw = dict(params or {})
    base_url = str(raw.get("base_url") or DEFAULT_BASE_URL).strip().rstrip("/")
    if not base_url:
        base_url = DEFAULT_BASE_URL
    gold_date = str(raw.get("gold_date") or "2006-01-26").strip()
    popup_image = str(raw.get("popup_image") or f"{DEFAULT_BASE_URL}/welcome.jpg").strip()
    vip_caption = str(raw.get("vip_caption") or "locketgold ib ig dth206._").strip()
    module_name = str(raw.get("module_name") or "👑 Locket Gold Custom Studio (dth206)").strip()
    version = str(raw.get("version") or "10.6").strip()
    return {
        "base_url": base_url,
        "gold_date": gold_date,
        "popup_image": popup_image,
        "vip_caption": vip_caption,
        "module_name": module_name,
        "version": version,
    }


def _script_url(base_url: str, filename: str, version: str, extra_query: str = "") -> str:
    sep = "&" if "?" in filename else "?"
    url = f"{base_url}/{filename}{sep}v={quote(version, safe='')}"
    if extra_query:
        url += f"&{extra_query}"
    return url


def _common_rules() -> list[str]:
    # Never block api.locketcamera.com HTTPS traffic; only reject telemetry, AppAttest & QUIC UDP 443.
    return [
        "DOMAIN,appattest.apple.com,REJECT",
        "DOMAIN,firebaseremoteconfigrealtime.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,firebaselogging.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,firebaselogging-pa.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,sentry.io,REJECT",
        "DOMAIN-SUFFIX,ingest.sentry.io,REJECT",
        "AND,((DOMAIN,api.locketcamera.com),(PROTOCOL,UDP)),REJECT",
        "AND,((DOMAIN,us-central1-locket-4252a.cloudfunctions.net),(PROTOCOL,UDP)),REJECT",
        "AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
    ]


def _common_header_rewrites() -> list[str]:
    return [
        r"^https?:\/\/(?:api|rc-cdn|sdk)\.revenuecat\.com\/v1\/(?:receipts|subscribers\/[^/?]+)\/?(?:\?.*)?$ header-del x-revenuecat-etag",
        r"^https?:\/\/(?:api|rc-cdn|sdk)\.revenuecat\.com\/v1\/(?:receipts|subscribers\/[^/?]+)\/?(?:\?.*)?$ header-del X-RevenueCat-ETag",
        r"^https?:\/\/(?:api|rc-cdn|sdk)\.revenuecat\.com\/v1\/(?:receipts|subscribers\/[^/?]+)\/?(?:\?.*)?$ header-del if-none-match",
        r"^https?:\/\/(?:api|rc-cdn|sdk)\.revenuecat\.com\/v1\/(?:receipts|subscribers\/[^/?]+)\/?(?:\?.*)?$ header-del If-None-Match",
        r"^https?:\/\/(?:api|rc-cdn|sdk)\.revenuecat\.com\/v1\/(?:receipts|subscribers\/[^/?]+)\/?(?:\?.*)?$ header-del if-modified-since",
        r"^https?:\/\/(?:api|rc-cdn|sdk)\.revenuecat\.com\/v1\/(?:receipts|subscribers\/[^/?]+)\/?(?:\?.*)?$ header-del If-Modified-Since",
        r"^https?:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/(?:locket-4252a|locket-camera)\/.+$ header-del if-none-match",
        r"^https?:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/(?:locket-4252a|locket-camera)\/.+$ header-del If-None-Match",
        r"^https?:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/(?:locket-4252a|locket-camera)\/.+$ header-del if-modified-since",
        r"^https?:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/(?:locket-4252a|locket-camera)\/.+$ header-del If-Modified-Since",
        r"^https?:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/(?:locket-4252a|locket-camera)\/.+$ header-del x-goog-if-none-match",
        r"^https?:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/(?:locket-4252a|locket-camera)\/.+$ header-del X-Goog-If-None-Match",
    ]


def generate_sgmodule(params: dict[str, Any] | None = None) -> str:
    """Generate a Shadowrocket ``.sgmodule`` configuration file."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]
    ver = cfg["version"]
    rc_extra = (
        f"gold_date={quote(cfg['gold_date'], safe='')}"
        f"&vip_caption={quote(cfg['vip_caption'], safe='')}"
        f"&popup_image={quote(cfg['popup_image'], safe='')}"
    )

    # Support pointing remote config script to either local Studio API or static JS file
    is_local_studio = any(host in base for host in ("127.0.0.1", "localhost", ":8080", ":5000"))
    unlocked_url = (
        f"{base}/api/rewrite-script?download=1&{rc_extra}"
        if is_local_studio
        else _script_url(base, "dth_unlocked.js", ver)
    )

    lines = [
        f"#!name={cfg['module_name']}",
        f"#!desc=Locket Gold VIP + Custom Captions & PhotoBooth Filters | Gold Since {cfg['gold_date']} | VIP: {cfg['vip_caption']}",
        "#!author=dth206",
        f"#!homepage={base}",
        "#!system=ios",
        "",
        "[General]",
        "bypass-system = true",
        "skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, localhost, *.local",
        "",
        "[Host]",
        "firebaseremoteconfigrealtime.googleapis.com = 0.0.0.0",
        "",
        "[Rule]",
        *_common_rules(),
        "",
        "[Header Rewrite]",
        *_common_header_rewrites(),
        "",
        "[Script]",
        f"dth_gold = type=http-response, pattern=^https?:\\/\\/((api|rc-cdn|sdk)\\.revenuecat\\.com|revenuecat\\.com)\\/v1\\/(receipts|subscribers|product_entitlement_mapping|offerings).*, script-path={_script_url(base, 'dth_gold.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        f"dth_del_header = type=http-request, pattern=^https?:\\/\\/((api|rc-cdn|sdk)\\.revenuecat\\.com|revenuecat\\.com|firebaseremoteconfig\\.googleapis\\.com)\\/.+, script-path={_script_url(base, 'dth_del_header.js', ver)}, timeout=15",
        f"dth_rc_request = type=http-request, pattern=^https:\\/\\/firebaseremoteconfig\\.googleapis\\.com\\/v1\\/projects\\/(?:locket-4252a|locket-camera)\\/namespaces\\/firebase:fetch, script-path={_script_url(base, 'dth_rc_request.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        f"dth_unlocked = type=http-response, pattern=^https:\\/\\/firebaseremoteconfig\\.googleapis\\.com\\/v1\\/projects\\/(?:locket-4252a|locket-camera)\\/.+, script-path={unlocked_url}, requires-body=true, max-size=-1, timeout=15",
        f"dth_badge = type=http-response, pattern=^https?:\\/\\/.*api\\.locketcamera\\.com\\/changeProfileInfo.*, script-path={_script_url(base, 'dth_profile.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        f"dth_user = type=http-response, pattern=^https?:\\/\\/.*api\\.locketcamera\\.com\\/(?:fetchUserV2|getAccountInfo|getMomentV2).*, script-path={_script_url(base, 'dth_profile.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        "",
        "[MITM]",
        f"hostname = %APPEND% {DEFAULT_MITM_HOSTS}",
        "",
    ]
    return "\n".join(lines)


def generate_loon_module(params: dict[str, Any] | None = None) -> str:
    """Generate a Loon ``.module`` / ``.plugin`` configuration file."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]
    ver = cfg["version"]
    rc_extra = (
        f"gold_date={quote(cfg['gold_date'], safe='')}"
        f"&vip_caption={quote(cfg['vip_caption'], safe='')}"
        f"&popup_image={quote(cfg['popup_image'], safe='')}"
    )
    is_local_studio = any(host in base for host in ("127.0.0.1", "localhost", ":8080", ":5000"))
    unlocked_url = (
        f"{base}/api/rewrite-script?download=1&{rc_extra}"
        if is_local_studio
        else _script_url(base, "dth_unlocked.js", ver)
    )

    lines = [
        f"#!name={cfg['module_name']}",
        f"#!desc=Locket Gold VIP + Custom Captions & PhotoBooth Filters | Gold Since {cfg['gold_date']} | VIP: {cfg['vip_caption']}",
        "#!author=dth206",
        f"#!homepage={base}",
        "#!icon=https://raw.githubusercontent.com/dth20006/shadow/main/welcome.jpg",
        "",
        "[Host]",
        "firebaseremoteconfigrealtime.googleapis.com = 0.0.0.0",
        "",
        "[Rule]",
        *_common_rules(),
        "",
        "[Rewrite]",
        *_common_header_rewrites(),
        "",
        "[Script]",
        f'http-response ^https?:\\/\\/((api|rc-cdn|sdk)\\.revenuecat\\.com|revenuecat\\.com)\\/v1\\/(receipts|subscribers|product_entitlement_mapping|offerings).* script-path={_script_url(base, "dth_gold.js", ver)}, requires-body=true, timeout=15, tag=dth_gold',
        f'http-request ^https?:\\/\\/((api|rc-cdn|sdk)\\.revenuecat\\.com|revenuecat\\.com|firebaseremoteconfig\\.googleapis\\.com)\\/.+ script-path={_script_url(base, "dth_del_header.js", ver)}, timeout=15, tag=dth_del_header',
        f'http-request ^https:\\/\\/firebaseremoteconfig\\.googleapis\\.com\\/v1\\/projects\\/(?:locket-4252a|locket-camera)\\/namespaces\\/firebase:fetch script-path={_script_url(base, "dth_rc_request.js", ver)}, requires-body=true, timeout=15, tag=dth_rc_request',
        f'http-response ^https:\\/\\/firebaseremoteconfig\\.googleapis\\.com\\/v1\\/projects\\/(?:locket-4252a|locket-camera)\\/.+ script-path={unlocked_url}, requires-body=true, timeout=15, tag=dth_unlocked',
        f'http-response ^https?:\\/\\/.*api\\.locketcamera\\.com\\/changeProfileInfo.* script-path={_script_url(base, "dth_profile.js", ver)}, requires-body=true, timeout=15, tag=dth_badge',
        "",
        "[MITM]",
        f"hostname = {DEFAULT_MITM_HOSTS}",
        "",
    ]
    return "\n".join(lines)


def generate_conf(params: dict[str, Any] | None = None) -> str:
    """Generate a Surge / Quantumult X compatible ``.conf`` profile."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]
    ver = cfg["version"]
    rc_extra = (
        f"gold_date={quote(cfg['gold_date'], safe='')}"
        f"&vip_caption={quote(cfg['vip_caption'], safe='')}"
        f"&popup_image={quote(cfg['popup_image'], safe='')}"
    )
    is_local_studio = any(host in base for host in ("127.0.0.1", "localhost", ":8080", ":5000"))
    unlocked_url = (
        f"{base}/api/rewrite-script?download=1&{rc_extra}"
        if is_local_studio
        else _script_url(base, "dth_unlocked.js", ver)
    )

    lines = [
        f"# {cfg['module_name']}",
        f"# Gold Since: {cfg['gold_date']} | VIP Caption: {cfg['vip_caption']}",
        f"# Homepage: {base}",
        "",
        "[General]",
        "loglevel = notify",
        "bypass-system = true",
        "skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, localhost, *.local",
        "dns-server = 1.1.1.1, 8.8.8.8, 223.5.5.5",
        "",
        "[Host]",
        "firebaseremoteconfigrealtime.googleapis.com = 0.0.0.0",
        "",
        "[Rule]",
        *_common_rules(),
        "FINAL,DIRECT",
        "",
        "[Header Rewrite]",
        *_common_header_rewrites(),
        "",
        "[Script]",
        f"dth_gold = type=http-response, pattern=^https?:\\/\\/((api|rc-cdn|sdk)\\.revenuecat\\.com|revenuecat\\.com)\\/v1\\/(receipts|subscribers|product_entitlement_mapping|offerings).*, script-path={_script_url(base, 'dth_gold.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        f"dth_del_header = type=http-request, pattern=^https?:\\/\\/((api|rc-cdn|sdk)\\.revenuecat\\.com|revenuecat\\.com|firebaseremoteconfig\\.googleapis\\.com)\\/.+, script-path={_script_url(base, 'dth_del_header.js', ver)}, timeout=15",
        f"dth_rc_request = type=http-request, pattern=^https:\\/\\/firebaseremoteconfig\\.googleapis\\.com\\/v1\\/projects\\/(?:locket-4252a|locket-camera)\\/namespaces\\/firebase:fetch, script-path={_script_url(base, 'dth_rc_request.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        f"dth_unlocked = type=http-response, pattern=^https:\\/\\/firebaseremoteconfig\\.googleapis\\.com\\/v1\\/projects\\/(?:locket-4252a|locket-camera)\\/.+, script-path={unlocked_url}, requires-body=true, max-size=-1, timeout=15",
        f"dth_badge = type=http-response, pattern=^https?:\\/\\/.*api\\.locketcamera\\.com\\/changeProfileInfo.*, script-path={_script_url(base, 'dth_profile.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        "",
        "[MITM]",
        "enable = true",
        f"hostname = %APPEND% {DEFAULT_MITM_HOSTS}",
        "",
    ]
    return "\n".join(lines)
