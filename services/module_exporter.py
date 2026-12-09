"""Module 3: Config Exporter for Shadowrocket (.sgmodule), Loon (.module/.plugin), and Surge/QX (.conf)."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

DEFAULT_BASE_URL = "https://raw.githubusercontent.com/dth20006/shadow/main"
DEFAULT_DOH_URL = "https://dns.adguard-dns.com/dns-query"
DEFAULT_MITM_HOSTS = (
    "api.revenuecat.com, rc-backup.com, *.rc-backup.com, "
    "firebaseremoteconfig.googleapis.com, "
    "api.locketcamera.com, *.locketcamera.com, "
    "us-central1-locket-4252a.cloudfunctions.net, "
    "us-central1-locket-img.cloudfunctions.net, "
    "*.cloudfunctions.net, *.a.run.app"
)
YOUTUBE_MITM_HOSTS = ("youtubei.googleapis.com",)
SPOTIFY_MITM_HOSTS = (
    "spclient.wg.spotify.com",
    "gae2-spclient.spotify.com",
    "gew4-spclient.spotify.com",
    "guc3-spclient.spotify.com",
    "gue1-spclient.spotify.com",
)
SPOTIFY_AD_DOMAINS = (
    "ads-fa.spotify.com",
    "adeventtracker.spotify.com",
    "ads-akp.spotify.com",
    "pixel.spotify.com",
)

RC_PATTERN = (
    r"^https?:\/\/(?:api\.)?(?:revenuecat\.com|rc-backup\.com)\/.+\/"
    r"(?:receipts|subscribers(?:\/[^?]*)?|offerings|product_entitlement_mapping)(?:\?.*)?$"
)
YOUTUBE_PATTERN = (
    r"^https?:\/\/youtubei\.googleapis\.com\/youtubei\/v1\/"
    r"(?:player|next|browse|search|get_watch|reel\/reel_watch_sequence)(?:\?.*)?$"
)
YOUTUBE_AD_BREAK_PATTERN = (
    r"^https?:\/\/youtubei\.googleapis\.com\/youtubei\/v1\/player\/ad_break(?:\?.*)?$"
)
SPOTIFY_AD_REWRITE_PATTERN = (
    r"^https?:\/\/(?:spclient\.wg|[a-z0-9]+-spclient)\.spotify\.com\/"
    r"(?:ads|ad-logic|gabo-receiver-service)\/"
)
SPOTIFY_SCRIPT_PATTERN = (
    r"^https?:\/\/(?:spclient\.wg|[a-z0-9]+-spclient)\.spotify\.com\/"
    r"(?:ads|ad-logic|sponsored|homeview|dac-view)(?:\/.*)?(?:\?.*)?$"
)

ADBLOCK_DOMAINS: tuple[str, ...] = (
    # Google / YouTube Ads (11)
    "googlesyndication.com",
    "doubleclick.net",
    "googleadservices.com",
    "adservice.google.com",
    "adservice.google.com.vn",
    "2mdn.net",
    "pagead.l.google.com",
    "admob.com",
    "imasdk.googleapis.com",
    "ads.youtube.com",
    "ad.youtube.com",
    # Meta Ads (2)
    "ads.facebook.com",
    "pixel.facebook.com",
    # Mobile Ad Networks (24)
    "unityads.unity3d.com",
    "ads.unity3d.com",
    "applovin.com",
    "applvn.com",
    "ironsrc.com",
    "supersonicads.com",
    "vungle.com",
    "liftoff.io",
    "chartboost.com",
    "inmobi.com",
    "mintegral.com",
    "rayjump.com",
    "mobvista.com",
    "adcolony.com",
    "digitalturbine.com",
    "mopub.com",
    "fyber.com",
    "inner-active.mobi",
    "smaato.com",
    "smaato.net",
    "tapjoy.com",
    "pangleglobal.com",
    "pglstatp-toutiao.com",
    "amazon-adsystem.com",
)

FIREBASE_FETCH_PATTERN = (
    r"^https?:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/.*\/namespaces\/firebase:fetch(?:\?.*)?$"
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


def _clean_single_line(value: Any, default: str) -> str:
    """Strip CR/LF characters to prevent INI/config injection across lines."""
    if value is None:
        return default
    cleaned = str(value).replace("\r", " ").replace("\n", " ").strip()
    return cleaned if cleaned else default


def _parse_bool(val: Any, default: bool = True) -> bool:
    """Parse boolean/string/numeric toggle values with a safe default."""
    if val is None:
        return default
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val != 0
    if isinstance(val, str):
        lowered = val.strip().lower()
        if not lowered:
            return default
        if lowered in {"0", "false", "no", "off"}:
            return False
        if lowered in {"1", "true", "yes", "on"}:
            return True
    return default


def _normalize_params(params: dict[str, Any] | None) -> dict[str, Any]:
    raw = dict(params or {})
    base_url = _clean_single_line(raw.get("base_url"), DEFAULT_BASE_URL).rstrip("/")
    if not base_url:
        base_url = DEFAULT_BASE_URL
    gold_date = _clean_single_line(raw.get("gold_date"), "2006-01-26")
    popup_image = _clean_single_line(raw.get("popup_image"), f"{DEFAULT_BASE_URL}/welcome.jpg")
    vip_caption = _clean_single_line(raw.get("vip_caption"), "locketgold ib ig dth206._")
    module_name = _clean_single_line(raw.get("module_name"), "👑 Locket Gold All-In-One (dth206)")
    version = _clean_single_line(raw.get("version"), "11.2")

    raw_doh = raw.get("doh_url")
    doh_url = DEFAULT_DOH_URL
    if raw_doh is not None:
        candidate_doh = str(raw_doh).strip()
        if (
            candidate_doh
            and "\r" not in candidate_doh
            and "\n" not in candidate_doh
            and candidate_doh.startswith("https://")
            and len(candidate_doh) > len("https://")
        ):
            doh_url = candidate_doh

    return {
        "base_url": base_url,
        "gold_date": gold_date,
        "popup_image": popup_image,
        "vip_caption": vip_caption,
        "module_name": module_name,
        "version": version,
        "doh_url": doh_url,
        "adblock": _parse_bool(raw.get("adblock"), default=True),
        "youtube_adblock": _parse_bool(raw.get("youtube_adblock"), default=True),
        "spotify_adblock": _parse_bool(raw.get("spotify_adblock"), default=True),
    }


def _script_url(base_url: str, filename: str, version: str, extra_query: str = "") -> str:
    sep = "&" if "?" in filename else "?"
    url = f"{base_url}/{filename}{sep}v={quote(version, safe='')}"
    if extra_query:
        url += f"&{extra_query}"
    return url


def _mitm_hosts(cfg: dict[str, Any]) -> str:
    hosts = [DEFAULT_MITM_HOSTS]
    if cfg.get("youtube_adblock", True):
        hosts.extend(YOUTUBE_MITM_HOSTS)
    if cfg.get("spotify_adblock", True):
        hosts.extend(SPOTIFY_MITM_HOSTS)
    return ", ".join(hosts)


def _common_hosts(cfg: dict[str, Any]) -> list[str]:
    hosts = ["firebaseremoteconfigrealtime.googleapis.com = 0.0.0.0"]
    if cfg.get("youtube_adblock", True):
        hosts.extend(
            [
                "ads.youtube.com = 0.0.0.0",
                "ad.youtube.com = 0.0.0.0",
            ]
        )
    if cfg.get("spotify_adblock", True):
        hosts.extend(
            [
                "ads-fa.spotify.com = 0.0.0.0",
                "adeventtracker.spotify.com = 0.0.0.0",
            ]
        )
    return hosts


def _common_rules(
    enable_adblock: bool = True,
    enable_youtube: bool = True,
    enable_spotify: bool = True,
) -> list[str]:
    # Never block api.locketcamera.com HTTPS, googlevideo.com, Spotify login/CDN, or global UDP 443.
    rules = [
        "DOMAIN,appattest.apple.com,REJECT",
        "DOMAIN,firebaseremoteconfigrealtime.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,firebaselogging.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,firebaselogging-pa.googleapis.com,REJECT",
        "DOMAIN-SUFFIX,sentry.io,REJECT",
        "DOMAIN-SUFFIX,ingest.sentry.io,REJECT",
        "AND,((DOMAIN,api.revenuecat.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN-SUFFIX,rc-backup.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,firebaseremoteconfig.googleapis.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,api.locketcamera.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,us-central1-locket-4252a.cloudfunctions.net),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN,us-central1-locket-img.cloudfunctions.net),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN-SUFFIX,cloudfunctions.net),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
        "AND,((DOMAIN-SUFFIX,a.run.app),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
    ]
    if enable_youtube:
        rules.append("AND,((DOMAIN,youtubei.googleapis.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT")
    if enable_spotify:
        rules.extend(f"DOMAIN-SUFFIX,{domain},REJECT" for domain in SPOTIFY_AD_DOMAINS)
        rules.extend(
            f"AND,((DOMAIN,{host}),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT"
            for host in SPOTIFY_MITM_HOSTS
        )
    if enable_adblock:
        rules.extend(f"DOMAIN-SUFFIX,{domain},REJECT" for domain in ADBLOCK_DOMAINS)
    return rules


def _common_url_rewrites(cfg: dict[str, Any]) -> list[str]:
    rewrites: list[str] = []
    if cfg.get("youtube_adblock", True):
        rewrites.append(f"{YOUTUBE_AD_BREAK_PATTERN} - reject-200")
    if cfg.get("spotify_adblock", True):
        rewrites.append(f"{SPOTIFY_AD_REWRITE_PATTERN} - reject-200")
    return rewrites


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


def _resolve_unlocked_url(cfg: dict[str, Any]) -> str:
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


def _surge_style_scripts(cfg: dict[str, Any]) -> list[str]:
    base = cfg["base_url"]
    ver = cfg["version"]
    unlocked_url = _resolve_unlocked_url(cfg)
    scripts = [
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
    if cfg.get("youtube_adblock", True):
        scripts.extend(
            [
                "",
                "# 7. YouTube AdBlock Engine (Protobuf + JSON Stripper)",
                f"dth_youtube = type=http-response, pattern={YOUTUBE_PATTERN}, script-path={_script_url(base, 'dth_youtube.js', ver)}, requires-body=true, binary-body-mode=true, max-size=-1, timeout=15",
            ]
        )
    if cfg.get("spotify_adblock", True):
        scripts.extend(
            [
                "",
                "# 8. Spotify AdBlock Engine (spclient Ads & Sponsored Stripper)",
                f"dth_spotify_req = type=http-request, pattern={SPOTIFY_SCRIPT_PATTERN}, script-path={_script_url(base, 'dth_spotify.js', ver)}, requires-body=true, max-size=-1, timeout=15",
                f"dth_spotify_resp = type=http-response, pattern={SPOTIFY_SCRIPT_PATTERN}, script-path={_script_url(base, 'dth_spotify.js', ver)}, requires-body=true, max-size=-1, timeout=15",
            ]
        )
    return scripts


def generate_sgmodule(params: dict[str, Any] | None = None) -> str:
    """Generate a Shadowrocket ``.sgmodule`` configuration file."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]
    url_rewrites = _common_url_rewrites(cfg)

    lines = [
        f"#!name={cfg['module_name']}",
        f"#!desc=Locket Gold VIP + YouTube & Spotify AdBlock + 37-Domain Ultra AdBlock + DoH | Gold Since {cfg['gold_date']} | VIP: {cfg['vip_caption']}",
        "#!author=dth206",
        f"#!homepage={base}",
        "#!system=ios",
        "",
        "[General]",
        "bypass-system = true",
        "skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, localhost, *.local",
        "dns-server = 1.1.1.1, 8.8.8.8, 223.5.5.5",
        f"doh-server = {cfg['doh_url']}",
        "",
        "[Host]",
        *_common_hosts(cfg),
        "",
        "[Rule]",
        *_common_rules(
            enable_adblock=bool(cfg["adblock"]),
            enable_youtube=bool(cfg["youtube_adblock"]),
            enable_spotify=bool(cfg["spotify_adblock"]),
        ),
        "",
    ]
    if url_rewrites:
        lines.extend(["[URL Rewrite]", *url_rewrites, ""])
    lines.extend(
        [
            "[Header Rewrite]",
            *_common_header_rewrites(),
            "",
            "[Script]",
            *_surge_style_scripts(cfg),
            "",
            "[MITM]",
            f"hostname = %APPEND% {_mitm_hosts(cfg)}",
            "",
        ]
    )
    return "\n".join(lines)


def generate_loon_module(params: dict[str, Any] | None = None) -> str:
    """Generate a Loon ``.module`` / ``.plugin`` configuration file."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]
    ver = cfg["version"]
    unlocked_url = _resolve_unlocked_url(cfg)

    loon_scripts = [
        f'http-request {RC_PATTERN} script-path={_script_url(base, "dth_del_header.js", ver)}, timeout=15, tag=dth_del_header',
        f'http-response {RC_PATTERN} script-path={_script_url(base, "dth_locket_rc.js", ver)}, requires-body=true, timeout=15, tag=dth_locket_rc',
        f'http-request {FIREBASE_FETCH_PATTERN} script-path={_script_url(base, "dth_rc_request.js", ver)}, requires-body=true, timeout=15, tag=dth_rc_request',
        f'http-response {FIREBASE_FETCH_PATTERN} script-path={unlocked_url}, requires-body=true, timeout=15, tag=dth_unlocked',
        f'http-request {PROFILE_ALL_PATTERN} script-path={_script_url(base, "dth_del_header.js", ver)}, timeout=15, tag=dth_locket_header',
        f'http-request {PROFILE_CHANGE_PATTERN} script-path={_script_url(base, "dth_profile.js", ver)}, requires-body=true, timeout=15, tag=dth_profile_req',
        f'http-response {PROFILE_ALL_PATTERN} script-path={_script_url(base, "dth_profile.js", ver)}, requires-body=true, timeout=30, tag=dth_profile_resp',
        f'http-request {FILTER_PATTERN} script-path={_script_url(base, "dth_filter.js", ver)}, requires-body=true, timeout=30, tag=dth_filter_req',
        f'http-response {FILTER_PATTERN} script-path={_script_url(base, "dth_filter.js", ver)}, requires-body=true, timeout=30, tag=dth_filter_resp',
    ]
    if cfg.get("youtube_adblock", True):
        loon_scripts.append(
            f'http-response {YOUTUBE_PATTERN} script-path={_script_url(base, "dth_youtube.js", ver)}, requires-body=true, binary-body-mode=true, timeout=15, tag=dth_youtube'
        )
    if cfg.get("spotify_adblock", True):
        loon_scripts.extend(
            [
                f'http-request {SPOTIFY_SCRIPT_PATTERN} script-path={_script_url(base, "dth_spotify.js", ver)}, requires-body=true, timeout=15, tag=dth_spotify_req',
                f'http-response {SPOTIFY_SCRIPT_PATTERN} script-path={_script_url(base, "dth_spotify.js", ver)}, requires-body=true, timeout=15, tag=dth_spotify_resp',
            ]
        )

    lines = [
        f"#!name={cfg['module_name']}",
        f"#!desc=Locket Gold VIP + YouTube & Spotify AdBlock + 37-Domain Ultra AdBlock | Gold Since {cfg['gold_date']} | VIP: {cfg['vip_caption']}",
        "#!author=dth206",
        f"#!homepage={base}",
        "#!icon=https://raw.githubusercontent.com/dth20006/shadow/main/welcome.jpg",
        "",
        "[Host]",
        *_common_hosts(cfg),
        "",
        "[Rule]",
        *_common_rules(
            enable_adblock=bool(cfg["adblock"]),
            enable_youtube=bool(cfg["youtube_adblock"]),
            enable_spotify=bool(cfg["spotify_adblock"]),
        ),
        "",
        "[Rewrite]",
        *_common_url_rewrites(cfg),
        *_common_header_rewrites(),
        "",
        "[Script]",
        *loon_scripts,
        "",
        "[MITM]",
        f"hostname = %APPEND% {_mitm_hosts(cfg)}",
        "",
    ]
    return "\n".join(lines)


def generate_conf(params: dict[str, Any] | None = None) -> str:
    """Generate a Surge / Quantumult X compatible ``.conf`` profile."""
    cfg = _normalize_params(params)
    base = cfg["base_url"]
    url_rewrites = _common_url_rewrites(cfg)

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
        f"doh-server = {cfg['doh_url']}",
        "",
        "[Host]",
        *_common_hosts(cfg),
        "",
        "[Rule]",
        *_common_rules(
            enable_adblock=bool(cfg["adblock"]),
            enable_youtube=bool(cfg["youtube_adblock"]),
            enable_spotify=bool(cfg["spotify_adblock"]),
        ),
        "FINAL,DIRECT",
        "",
    ]
    if url_rewrites:
        lines.extend(["[URL Rewrite]", *url_rewrites, ""])
    lines.extend(
        [
            "[Header Rewrite]",
            *_common_header_rewrites(),
            "",
            "[Script]",
            *_surge_style_scripts(cfg),
            "",
            "[MITM]",
            "enable = true",
            f"hostname = %APPEND% {_mitm_hosts(cfg)}",
            "",
        ]
    )
    return "\n".join(lines)
