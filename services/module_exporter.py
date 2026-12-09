"""Module 3: Config Exporter for Shadowrocket (.sgmodule), Loon (.module/.plugin), Surge/QX (.conf), and iOS DoH (.mobileconfig)."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote
from xml.sax.saxutils import escape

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

RC_PATTERN = (
    r"^https?:\/\/(?:api\.)?(?:revenuecat\.com|rc-backup\.com)\/.+\/"
    r"(?:receipts|subscribers(?:\/[^?]*)?|offerings|product_entitlement_mapping)(?:\?.*)?$"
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

TELEMETRY_ADBLOCK_DOMAINS: tuple[str, ...] = (
    "firebaselogging.googleapis.com",
    "firebaselogging-pa.googleapis.com",
    "sentry.io",
    "ingest.sentry.io",
)

DNS_ADBLOCK_MATCH_DOMAINS: tuple[str, ...] = ADBLOCK_DOMAINS + TELEMETRY_ADBLOCK_DOMAINS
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


def _normalize_params(params: dict[str, Any] | None) -> dict[str, Any]:
    raw = dict(params or {})
    base_url = _clean_single_line(raw.get("base_url"), DEFAULT_BASE_URL).rstrip("/")
    if not base_url:
        base_url = DEFAULT_BASE_URL
    gold_date = _clean_single_line(raw.get("gold_date"), "2006-01-26")
    popup_image = _clean_single_line(raw.get("popup_image"), f"{DEFAULT_BASE_URL}/welcome.jpg")
    vip_caption = _clean_single_line(raw.get("vip_caption"), "locketgold ib ig dth206._")
    module_name = _clean_single_line(raw.get("module_name"), "👑 Locket Gold All-In-One (dth206)")
    version = _clean_single_line(raw.get("version"), "11.1")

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

    raw_adblock = raw.get("adblock")
    if raw_adblock is False or raw_adblock == 0:
        adblock = False
    elif isinstance(raw_adblock, str) and raw_adblock.strip().lower() in {"0", "false", "no", "off"}:
        adblock = False
    else:
        adblock = True

    return {
        "base_url": base_url,
        "gold_date": gold_date,
        "popup_image": popup_image,
        "vip_caption": vip_caption,
        "module_name": module_name,
        "version": version,
        "doh_url": doh_url,
        "adblock": adblock,
    }


def _script_url(base_url: str, filename: str, version: str, extra_query: str = "") -> str:
    sep = "&" if "?" in filename else "?"
    url = f"{base_url}/{filename}{sep}v={quote(version, safe='')}"
    if extra_query:
        url += f"&{extra_query}"
    return url


def _common_rules(enable_adblock: bool = True) -> list[str]:
    # Never block api.locketcamera.com HTTPS or global UDP 443; scope QUIC blocks strictly to MITM domains.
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
    if enable_adblock:
        rules.extend(f"DOMAIN-SUFFIX,{domain},REJECT" for domain in ADBLOCK_DOMAINS)
    return rules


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
        *_common_rules(enable_adblock=bool(cfg["adblock"])),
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
        *_common_rules(enable_adblock=bool(cfg["adblock"])),
        "",
        "[Rewrite]",
        *_common_header_rewrites(),
        "",
        "[Script]",
        f'http-request {RC_PATTERN} script-path={_script_url(base, "dth_del_header.js", ver)}, timeout=15, tag=dth_del_header',
        f'http-response {RC_PATTERN} script-path={_script_url(base, "dth_locket_rc.js", ver)}, requires-body=true, timeout=15, tag=dth_locket_rc',
        f'http-request {FIREBASE_FETCH_PATTERN} script-path={_script_url(base, "dth_rc_request.js", ver)}, requires-body=true, timeout=15, tag=dth_rc_request',
        f'http-response {FIREBASE_FETCH_PATTERN} script-path={unlocked_url}, requires-body=true, timeout=15, tag=dth_unlocked',
        f'http-request {PROFILE_ALL_PATTERN} script-path={_script_url(base, "dth_del_header.js", ver)}, timeout=15, tag=dth_locket_header',
        f'http-request {PROFILE_CHANGE_PATTERN} script-path={_script_url(base, "dth_profile.js", ver)}, requires-body=true, timeout=15, tag=dth_profile_req',
        f'http-response {PROFILE_ALL_PATTERN} script-path={_script_url(base, "dth_profile.js", ver)}, requires-body=true, timeout=30, tag=dth_profile_resp',
        f'http-request {FILTER_PATTERN} script-path={_script_url(base, "dth_filter.js", ver)}, requires-body=true, timeout=30, tag=dth_filter_req',
        f'http-response {FILTER_PATTERN} script-path={_script_url(base, "dth_filter.js", ver)}, requires-body=true, timeout=30, tag=dth_filter_resp',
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
        "firebaseremoteconfigrealtime.googleapis.com = 0.0.0.0",
        "",
        "[Rule]",
        *_common_rules(enable_adblock=bool(cfg["adblock"])),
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


def generate_mobileconfig(params: dict[str, Any] | None = None) -> str:
    """Generate an iOS Split-DNS HTTPS AdBlock ``.mobileconfig`` profile (plist 1.0)."""
    cfg = _normalize_params(params)
    root_display_name = escape("Locket Gold & Ultra AdBlock DNS (dth206)")
    root_description = escape(
        f"Split-DNS HTTPS AdBlock + Telemetry Guard (v{cfg['version']} • {cfg['gold_date']})"
    )
    payload_display_name = escape("DTH206 Ultra AdBlock DoH Engine (41 Domains)")
    payload_description = escape(
        "Split-DNS HTTPS AdGuard chặn quảng cáo & telemetry cho iOS (không cài Root CA lạ)."
    )
    server_url = escape(cfg["doh_url"])
    domain_lines = "\n".join(
        f"            <string>{escape(domain)}</string>" for domain in DNS_ADBLOCK_MATCH_DOMAINS
    )

    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
        '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
        '<plist version="1.0">\n'
        "<dict>\n"
        "  <key>PayloadContent</key>\n"
        "  <array>\n"
        "    <dict>\n"
        "      <key>DNSSettings</key>\n"
        "      <dict>\n"
        "        <key>DNSProtocol</key>\n"
        "        <string>HTTPS</string>\n"
        "        <key>ServerURL</key>\n"
        f"        <string>{server_url}</string>\n"
        "        <key>SupplementalMatchDomains</key>\n"
        "        <array>\n"
        f"{domain_lines}\n"
        "        </array>\n"
        "      </dict>\n"
        "      <key>OnDemandRules</key>\n"
        "      <array>\n"
        "        <dict>\n"
        "          <key>Action</key>\n"
        "          <string>Connect</string>\n"
        "        </dict>\n"
        "      </array>\n"
        "      <key>PayloadDescription</key>\n"
        f"      <string>{payload_description}</string>\n"
        "      <key>PayloadDisplayName</key>\n"
        f"      <string>{payload_display_name}</string>\n"
        "      <key>PayloadIdentifier</key>\n"
        "      <string>com.dth206.shadow.dns.adblock.doh</string>\n"
        "      <key>PayloadType</key>\n"
        "      <string>com.apple.dnsSettings.managed</string>\n"
        "      <key>PayloadUUID</key>\n"
        "      <string>D7A20600-1110-4D7A-9B01-000000000002</string>\n"
        "      <key>PayloadVersion</key>\n"
        "      <integer>1</integer>\n"
        "    </dict>\n"
        "  </array>\n"
        "  <key>PayloadDescription</key>\n"
        f"  <string>{root_description}</string>\n"
        "  <key>PayloadDisplayName</key>\n"
        f"  <string>{root_display_name}</string>\n"
        "  <key>PayloadIdentifier</key>\n"
        "  <string>com.dth206.shadow.dns.adblock</string>\n"
        "  <key>PayloadOrganization</key>\n"
        "  <string>dth206</string>\n"
        "  <key>PayloadRemovalDisallowed</key>\n"
        "  <false/>\n"
        "  <key>PayloadType</key>\n"
        "  <string>Configuration</string>\n"
        "  <key>PayloadUUID</key>\n"
        "  <string>D7A20600-1110-4D7A-9B01-000000000001</string>\n"
        "  <key>PayloadVersion</key>\n"
        "  <integer>1</integer>\n"
        "</dict>\n"
        "</plist>\n"
    )
