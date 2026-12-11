"""Module 3: Config Exporter for Shadowrocket (.sgmodule), Loon (.module/.plugin), and Surge/QX (.conf)."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

DEFAULT_BASE_URL = "https://raw.githubusercontent.com/dth20006/shadow/main"
DEFAULT_MITM_HOSTS = (
    "api.revenuecat.com, firebaseremoteconfig.googleapis.com, "
    "api.locketcamera.com, *.locketcamera.com, "
    "us-central1-locket-4252a.cloudfunctions.net, "
    "us-central1-locket-img.cloudfunctions.net, "
    "*.cloudfunctions.net, *.a.run.app"
)

RC_PATTERN = (
    r"^https?:\/\/api\.revenuecat\.com\/.+\/"
    r"(?:receipts|subscribers(?:\/[^?]*)?|offerings|product_entitlement_mapping)(?:\?.*)?$"
)
FIREBASE_FETCH_PATTERN = (
    r"^https?:\/\/firebaseremoteconfig\.googleapis\.com(?::\d+)?\/v1\/projects\/.*\/namespaces\/firebase:fetch(?:\?.*)?$"
)
PROFILE_ALL_PATTERN = (
    r"^https?:\/\/api\.locketcamera\.com\/"
    r"(?:changeProfileInfo|fetchUserV2|fetchUser|getAccountInfo|getUserProfile)(?:\?.*)?$"
)
PROFILE_CHANGE_PATTERN = r"^https?:\/\/api\.locketcamera\.com\/changeProfileInfo(?:\?.*)?$"
FILTER_PATTERN = (
    r"^https?:\/\/(?:[^\/]+\.)?(?:locketcamera\.com|cloudfunctions\.net|a\.run\.app)(?::\d+)?\/"
    r"(?:[^?#]*\/)?(?:generateFilteredImage|applyFilter|generateCameraFilter)(?:\?.*)?$"
)


def _normalize_params(params: dict[str, Any] | None) -> dict[str, str]:
    raw = dict(params or {})
    base_url = str(raw.get("base_url") or DEFAULT_BASE_URL).strip().rstrip("/")
    if not base_url:
        base_url = DEFAULT_BASE_URL
    gold_date = str(raw.get("gold_date") or "2006-01-26").strip()
    popup_image = str(raw.get("popup_image") or f"{DEFAULT_BASE_URL}/welcome.jpg").strip()
    vip_caption = str(raw.get("vip_caption") or "locketgold ib ig dth206._").strip()
    module_name = str(raw.get("module_name") or "👑 Locket Gold All-In-One (dth206)").strip()
    version = str(raw.get("version") or "11.3").strip()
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
    # Never block api.locketcamera.com HTTPS or global UDP 443; scope QUIC blocks strictly to MITM domains.
    return [
        "DOMAIN,appattest.apple.com,REJECT",
        "DOMAIN,firebaseremoteconfigrealtime.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,firebaselogging.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,firebaselogging-pa.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,sentry.io,REJECT",
        "DOMAIN-SUFFIX,ingest.sentry.io,REJECT",
        "AND,((DOMAIN,api.revenuecat.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,firebaseremoteconfig.googleapis.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,api.locketcamera.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,us-central1-locket-4252a.cloudfunctions.net),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,us-central1-locket-img.cloudfunctions.net),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN-SUFFIX,cloudfunctions.net),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN-SUFFIX,a.run.app),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
    ]


def _common_header_rewrites() -> list[str]:
    return [
        f"{RC_PATTERN} header-del x-revenuecat-etag",
        f"{RC_PATTERN} header-del if-none-match",
        f"{RC_PATTERN} header-del if-modified-since",
        f"{RC_PATTERN} header-del etag",
        f"{RC_PATTERN} header-del x-if-none-match",
        f"{FIREBASE_FETCH_PATTERN} header-del if-none-match",
        f"{FIREBASE_FETCH_PATTERN} header-del if-modified-since",
        f"{FIREBASE_FETCH_PATTERN} header-del x-goog-if-none-match",
        f"{FIREBASE_FETCH_PATTERN} header-del etag",
        f"{PROFILE_ALL_PATTERN} header-del if-none-match",
        f"{PROFILE_ALL_PATTERN} header-del if-modified-since",
        f"{PROFILE_ALL_PATTERN} header-del etag",
    ]


def _resolve_unlocked_url(cfg: dict[str, str]) -> str:
    base = cfg["base_url"]
    ver = cfg["version"]
    rc_extra = (
        f"gold_date={quote(cfg['gold_date'], safe='')}"
        f"&vip_caption={quote(cfg['vip_caption'], safe='')}"
        f"&popup_image={quote(cfg['popup_image'], safe='')}"
    )
    is_local_studio = any(host in base for host in ("127.0.0.1", "localhost", ":8080", ":5000"))
    if is_local_studio:
        return f"{base}/api/rewrite-script?download=1&{rc_extra}"
    return _script_url(base, "dth_unlocked.js", ver)


def _surge_style_scripts(cfg: dict[str, str]) -> list[str]:
    base = cfg["base_url"]
    ver = cfg["version"]
    unlocked_url = _resolve_unlocked_url(cfg)
    return [
        "# 1. RevenueCat Header Cache Killer (http-request)",
        f"dth_del_header = type=http-request, pattern={RC_PATTERN}, script-path={_script_url(base, 'dth_del_header.js', ver)}, timeout=15",
        "",
        "# 2. RevenueCat Gold Unlock (http-response)",
        f"dth_locket_rc = type=http-response, pattern={RC_PATTERN}, script-path={_script_url(base, 'dth_locket_rc.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        "",
        "# 3. Firebase Remote Config Header Killer (http-request)",
        f"dth_rc_request = type=http-request, pattern={FIREBASE_FETCH_PATTERN}, script-path={_script_url(base, 'dth_rc_request.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        "",
        "# 4. Firebase Remote Config Rewrite (http-response)",
        f"dth_unlocked = type=http-response, pattern={FIREBASE_FETCH_PATTERN}, script-path={unlocked_url}, requires-body=true, max-size=-1, timeout=15",
        "",
        "# 5. Profile & Widget Frame Sync (strict endpoint allowlist, no wildcard)",
        f"dth_locket_header = type=http-request, pattern={PROFILE_ALL_PATTERN}, script-path={_script_url(base, 'dth_del_header.js', ver)}, timeout=15",
        f"dth_profile_req = type=http-request, pattern={PROFILE_CHANGE_PATTERN}, script-path={_script_url(base, 'dth_profile.js', ver)}, requires-body=true, max-size=-1, timeout=15",
        f"dth_profile_resp = type=http-response, pattern={PROFILE_ALL_PATTERN}, script-path={_script_url(base, 'dth_profile.js', ver)}, requires-body=true, max-size=-1, timeout=30",
        "",
        "# 6. Camera Filter & PhotoBooth Engine",
        f"dth_filter_req = type=http-request, pattern={FILTER_PATTERN}, script-path={_script_url(base, 'dth_filter.js', ver)}, requires-body=true, max-size=-1, timeout=30",
        f"dth_filter_resp = type=http-response, pattern={FILTER_PATTERN}, script-path={_script_url(base, 'dth_filter.js', ver)}, requires-body=true, max-size=-1, timeout=30",
    ]


def generate_sgmodule(params: dict[str, Any] | None = None) -> str:
    """Generate a Shadowrocket ``.sgmodule`` configuration file."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]

    lines = [
        f"#!name={cfg['module_name']}",
        f"#!desc=Locket Gold VIP + Custom Captions, Widget Frame & PhotoBooth Filters | Gold Since {cfg['gold_date']} | VIP: {cfg['vip_caption']}",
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
        *_surge_style_scripts(cfg),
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
    unlocked_url = _resolve_unlocked_url(cfg)

    lines = [
        f"#!name={cfg['module_name']}",
        f"#!desc=Locket Gold VIP + Custom Captions, Widget Frame & PhotoBooth Filters | Gold Since {cfg['gold_date']} | VIP: {cfg['vip_caption']}",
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
        f'http-request {RC_PATTERN} script-path={_script_url(base, "dth_del_header.js", ver)}, timeout=15, tag=dth_del_header',
        f'http-response {RC_PATTERN} script-path={_script_url(base, "dth_locket_rc.js", ver)}, requires-body=true, max-size=-1, timeout=15, tag=dth_locket_rc',
        f'http-request {FIREBASE_FETCH_PATTERN} script-path={_script_url(base, "dth_rc_request.js", ver)}, requires-body=true, max-size=-1, timeout=15, tag=dth_rc_request',
        f'http-response {FIREBASE_FETCH_PATTERN} script-path={unlocked_url}, requires-body=true, max-size=-1, timeout=15, tag=dth_unlocked',
        f'http-request {PROFILE_ALL_PATTERN} script-path={_script_url(base, "dth_del_header.js", ver)}, timeout=15, tag=dth_locket_header',
        f'http-request {PROFILE_CHANGE_PATTERN} script-path={_script_url(base, "dth_profile.js", ver)}, requires-body=true, max-size=-1, timeout=15, tag=dth_profile_req',
        f'http-response {PROFILE_ALL_PATTERN} script-path={_script_url(base, "dth_profile.js", ver)}, requires-body=true, max-size=-1, timeout=30, tag=dth_profile_resp',
        f'http-request {FILTER_PATTERN} script-path={_script_url(base, "dth_filter.js", ver)}, requires-body=true, max-size=-1, timeout=30, tag=dth_filter_req',
        f'http-response {FILTER_PATTERN} script-path={_script_url(base, "dth_filter.js", ver)}, requires-body=true, max-size=-1, timeout=30, tag=dth_filter_resp',
        "",
        "[MITM]",
        f"hostname = %APPEND% {DEFAULT_MITM_HOSTS}",
        "",
    ]
    return "\n".join(lines)


def generate_conf(params: dict[str, Any] | None = None) -> str:
    """Generate a Surge / Quantumult X compatible ``.conf`` profile."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]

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
        *_surge_style_scripts(cfg),
        "",
        "[MITM]",
        "enable = true",
        f"hostname = %APPEND% {DEFAULT_MITM_HOSTS}",
        "",
    ]
    return "\n".join(lines)
