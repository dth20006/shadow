"""Module 1: Dynamic Remote Config Rewrite Script Builder & DOM/Firebase Sanitizer."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from services.filter_manager import DEFAULT_STORE_PATH, list_captions, list_filters

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_BASE_JS_PATH = ROOT_DIR / "dth_unlocked.js"
DEFAULT_WELCOME_IMAGE = "https://raw.githubusercontent.com/dth20006/shadow/main/welcome.jpg"
DEFAULT_GOLD_DATE = "2006-01-26"
DEFAULT_VIP_CAPTION = "locketgold ib ig dth206._"

# Forbidden DOM / Browser APIs that do not exist in Shadowrocket/Loon/Surge/QX JSCore
DOM_FORBIDDEN_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("window", re.compile(r"\bwindow\b")),
    ("document", re.compile(r"\bdocument\b")),
    ("localStorage", re.compile(r"\blocalStorage\b")),
    ("sessionStorage", re.compile(r"\bsessionStorage\b")),
    ("XMLHttpRequest", re.compile(r"\bXMLHttpRequest\b")),
    ("fetch(", re.compile(r"\bfetch\s*\(")),
    ("HTMLElement", re.compile(r"\bHTMLElement\b")),
    ("alert(", re.compile(r"\balert\s*\(")),
    ("console.table", re.compile(r"\bconsole\.table\b")),
]

# Firebase Remote Config keys that MUST hold serialized JSON strings (never raw "enabled")
JSON_ENTRY_KEYS: set[str] = {
    "overlay_items",
    "camera_filter_config",
    "feature_gates",
    "widget_frames",
    "all_widget_frames",
    "available_widget_frames",
    "widget_frames_list",
    "custom_widget_frame_list",
    "custom_widget_frames_list",
    "widget_frame_options",
    "frames",
    "widget_frames_map",
    "custom_widget_frames_map",
    "holiday_widget_frames",
    "widget_frame_events",
    "widget_frame",
    "custom_widget_frame",
    "holiday_widget_frame",
    "custom_frame",
    "widget_frame_config",
    "feature_discovery_popup_config",
    "camera",
    "camera_roll",
    "live_photos",
    "upsell_features",
    "paywall_presentation_config",
    "overlay_dynamic_captions",
    "friends_sheet_locket_count_config",
    "friend_locket_count_config",
    "streak_config",
    "journal_settings",
    "qr_code_config",
    "overlays_config",
    "overlays_v2_config",
    "overlay_holiday_captions",
}

DEFAULT_STRUCTURED_FALLBACKS: dict[str, Any] = {
    "overlay_items": [],
    "camera_filter_config": {
        "allows_custom_filters": True,
        "show_filter_button": True,
        "sheet_enabled": True,
        "open_sheet_immediately": False,
        "sheet_filters": [],
        "picker_filters": [],
    },
    "feature_gates": {},
    "widget_frames": [],
    "feature_discovery_popup_config": {},
}


def find_dom_violations(js_code: str) -> list[dict[str, Any]]:
    """Return every DOM/Browser API violation found in ``js_code``."""
    violations: list[dict[str, Any]] = []
    if not isinstance(js_code, str) or not js_code:
        return violations
    for lineno, line in enumerate(js_code.splitlines(), start=1):
        for label, pattern in DOM_FORBIDDEN_PATTERNS:
            if pattern.search(line):
                violations.append({"token": label, "line": lineno})
    return violations


def validate_and_strip_dom(js_code: str) -> dict[str, Any]:
    """Validate JS for JSCore safety and strip/neutralize any DOM/Browser API calls."""
    if not isinstance(js_code, str):
        raise TypeError("js_code must be a string")

    initial_violations = find_dom_violations(js_code)
    if not initial_violations:
        return {
            "code": js_code,
            "dom_free": True,
            "had_dom_violations": False,
            "violations": [],
        }

    cleaned_lines: list[str] = []
    var_decl_re = re.compile(r"^\s*(var|let|const)\s+([A-Za-z_$][\w$]*)\s*=")
    for line in js_code.splitlines():
        line_has_dom = any(pat.search(line) for _, pat in DOM_FORBIDDEN_PATTERNS)
        if not line_has_dom:
            cleaned_lines.append(line)
            continue

        decl_match = var_decl_re.match(line)
        if decl_match and line.rstrip().endswith(";"):
            kw, ident = decl_match.groups()
            cleaned_lines.append(f"{kw} {ident} = undefined; /* stripped browser api */")
        elif line.rstrip().endswith(";"):
            cleaned_lines.append("void 0; /* stripped browser api */")
        else:
            patched = line
            patched = re.sub(r"\bconsole\.table\s*\(", "(function(){return undefined;})(", patched)
            patched = re.sub(r"\bfetch\s*\(", "(function(){return undefined;})(", patched)
            patched = re.sub(r"\balert\s*\(", "(function(){return undefined;})(", patched)
            for token in ("window", "document", "localStorage", "sessionStorage", "XMLHttpRequest", "HTMLElement"):
                patched = re.sub(rf"\b{token}\b", "undefined", patched)
            cleaned_lines.append(patched)

    cleaned_code = "\n".join(cleaned_lines)
    if js_code.endswith("\n"):
        cleaned_code += "\n"

    remaining = find_dom_violations(cleaned_code)
    return {
        "code": cleaned_code,
        "dom_free": len(remaining) == 0,
        "had_dom_violations": True,
        "violations": initial_violations,
    }


def sanitize_firebase_entries(entries: dict[str, Any]) -> dict[str, str]:
    """Ensure every Firebase Remote Config entry is a valid string.

    Structured keys (``overlay_items``, ``camera_filter_config``, ``feature_gates``,
    ``widget_frames``, ``feature_discovery_popup_config``, etc.) are always serialized
    with ``json.dumps`` and never allowed to degrade to ``"enabled"`` or raw objects.
    """
    if not isinstance(entries, dict):
        raise TypeError("entries must be a dictionary")

    sanitized: dict[str, str] = {}
    for key, value in entries.items():
        skey = str(key)
        if skey in JSON_ENTRY_KEYS:
            if isinstance(value, (dict, list)):
                sanitized[skey] = json.dumps(value, ensure_ascii=False)
            elif isinstance(value, str):
                stripped = value.strip()
                if stripped.lower() in {"enabled", "disabled", "true", "false", ""}:
                    fallback = DEFAULT_STRUCTURED_FALLBACKS.get(skey, {})
                    sanitized[skey] = json.dumps(fallback, ensure_ascii=False)
                else:
                    try:
                        parsed = json.loads(stripped)
                        if isinstance(parsed, (dict, list)):
                            sanitized[skey] = json.dumps(parsed, ensure_ascii=False)
                        else:
                            fallback = DEFAULT_STRUCTURED_FALLBACKS.get(skey, {})
                            sanitized[skey] = json.dumps(fallback, ensure_ascii=False)
                    except json.JSONDecodeError:
                        fallback = DEFAULT_STRUCTURED_FALLBACKS.get(skey, {})
                        sanitized[skey] = json.dumps(fallback, ensure_ascii=False)
            else:
                fallback = DEFAULT_STRUCTURED_FALLBACKS.get(skey, {})
                sanitized[skey] = json.dumps(fallback, ensure_ascii=False)
        else:
            if isinstance(value, bool):
                sanitized[skey] = "true" if value else "false"
            elif isinstance(value, (dict, list)):
                sanitized[skey] = json.dumps(value, ensure_ascii=False)
            elif value is None:
                sanitized[skey] = ""
            else:
                sanitized[skey] = str(value)
    return sanitized


def _extract_js_literal_at(source: str, start_idx: int) -> tuple[str, int] | None:
    """Extract a balanced JS object ``{...}`` or array ``[...]`` literal starting at ``start_idx``."""
    if start_idx >= len(source) or source[start_idx] not in "{[":
        return None
    open_ch = source[start_idx]
    close_ch = "}" if open_ch == "{" else "]"
    depth = 0
    in_string = False
    quote_ch = ""
    escaped = False
    i = start_idx
    n = len(source)

    while i < n:
        ch = source[i]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == quote_ch:
                in_string = False
        else:
            if ch in ('"', "'"):
                in_string = True
                quote_ch = ch
            elif ch == "/" and i + 1 < n and source[i + 1] == "/":
                nl = source.find("\n", i + 2)
                i = n if nl < 0 else nl
                continue
            elif ch == open_ch:
                depth += 1
            elif ch == close_ch:
                depth -= 1
                if depth == 0:
                    return source[start_idx : i + 1], i + 1
        i += 1
    return None


def _extract_json_assignment(source: str, key: str) -> Any | None:
    """Extract a JSON object/array literal assigned to ``"key": ...`` in ``dth_unlocked.js``."""
    pattern = re.compile(rf'"{re.escape(key)}"\s*:\s*')
    for match in pattern.finditer(source):
        idx = match.end()
        while idx < len(source) and source[idx] in " \t\r\n":
            idx += 1
        extracted = _extract_js_literal_at(source, idx)
        if extracted:
            raw_literal, _ = extracted
            try:
                return json.loads(raw_literal)
            except json.JSONDecodeError:
                continue
    return None


def _extract_js_string_var(source: str, var_name: str) -> Any | None:
    """Extract a JSON-encoded string variable like ``var V6 = "[...]";``."""
    match = re.search(rf'\bvar\s+{re.escape(var_name)}\s*=\s*"', source)
    if not match:
        return None
    i = match.end() - 1
    escaped = False
    end = i + 1
    while end < len(source):
        ch = source[end]
        if escaped:
            escaped = False
        elif ch == "\\":
            escaped = True
        elif ch == '"':
            break
        end += 1
    raw_str_literal = source[i : end + 1]
    try:
        decoded_str = json.loads(raw_str_literal)
        return json.loads(decoded_str)
    except Exception:
        return None


def _extract_js_var_json(source: str, var_name: str) -> Any | None:
    """Extract a direct JSON object/array literal assigned to ``var NAME = ...;``."""
    match = re.search(rf"\bvar\s+{re.escape(var_name)}\s*=\s*", source)
    if not match:
        return None
    idx = match.end()
    while idx < len(source) and source[idx] in " \t\r\n":
        idx += 1
    extracted = _extract_js_literal_at(source, idx)
    if not extracted:
        return None
    raw_literal, _ = extracted
    try:
        return json.loads(raw_literal)
    except json.JSONDecodeError:
        return None


def extract_base_config_from_js(base_js_path: Path | str | None = None) -> dict[str, Any]:
    """Read core VIP sections, camera filters, frames and popup config from ``dth_unlocked.js``."""
    path = Path(base_js_path) if base_js_path else DEFAULT_BASE_JS_PATH
    if not path.exists():
        return {
            "overlay_items": [],
            "camera_filter_config": dict(DEFAULT_STRUCTURED_FALLBACKS["camera_filter_config"]),
            "widget_frames": [],
            "feature_gates": {},
            "feature_discovery_popup_config": {
                "campaign": "dth206_gold_welcome_v10.0",
                "tag": "👑 LOCKET GOLD • DTH206",
                "tag_gradient": True,
                "tag_style": "gold_gradient",
                "title": "Locket Gold v10.0 của DTH206 💛",
                "primary_button_title": "Bắt đầu trải nghiệm",
                "feature_set": [
                    {
                        "title": "Chào mừng bạn! ✨",
                        "body": "Đã mở khóa 160 Quyền VIP, 24 Khung Widget, 40+ Stickers & 230+ Captions! 💛",
                        "imageURL": DEFAULT_WELCOME_IMAGE,
                    },
                    {
                        "title": "Đã mở khoá GOLD thành công! ✨",
                        "body": "Bạn đã mở khoá GOLD thành công, hãy tận hưởng những tính năng cao cấp của Locket nhé! 💛",
                        "imageURL": DEFAULT_WELCOME_IMAGE,
                    },
                ],
                "start_at": "2020-01-01T00:00:00",
                "end_at": "2099-12-31T23:59:59",
                "use_local_time_zone": True,
            },
            "base_caption_count": 0,
            "base_filter_count": 0,
            "base_frame_count": 0,
        }

    text = path.read_text(encoding="utf-8", errors="replace")
    overlay_items = _extract_js_var_json(text, "OVERLAY_OBJ")
    if not isinstance(overlay_items, list):
        overlay_items = _extract_json_assignment(text, "overlay_items")
    if not isinstance(overlay_items, list):
        overlay_items = _extract_js_string_var(text, "V1") or []

    camera_filter_config = _extract_json_assignment(text, "camera_filter_config")
    if not isinstance(camera_filter_config, dict):
        picker_ids = _extract_js_var_json(text, "PICKER_IDS")
        remote_filters = _extract_js_var_json(text, "REMOTE_FILTERS")
        sheet_groups = _extract_js_var_json(text, "SHEET_GROUPS_SNAKE")
        if isinstance(picker_ids, list):
            camera_filter_config = {
                "allows_custom_filters": True,
                "show_filter_button": True,
                "sheet_enabled": True,
                "open_sheet_immediately": False,
                "picker_filters": picker_ids,
                "sheet_filters": sheet_groups if isinstance(sheet_groups, list) else [],
                "remote_filters": remote_filters if isinstance(remote_filters, list) else [],
            }
        else:
            camera_filter_config = dict(DEFAULT_STRUCTURED_FALLBACKS["camera_filter_config"])

    widget_frames = _extract_js_var_json(text, "V6_OBJ")
    if not isinstance(widget_frames, list):
        widget_frames = _extract_js_string_var(text, "V6")
    if not isinstance(widget_frames, list):
        widget_frames = []

    feature_gates = _extract_js_var_json(text, "FEATURE_GATES_OBJ")
    if not isinstance(feature_gates, dict):
        feature_gates = _extract_js_string_var(text, "V0")
    if not isinstance(feature_gates, dict):
        feature_gates = {}

    popup_config = _extract_js_var_json(text, "POPUP_OBJ")
    if not isinstance(popup_config, dict):
        popup_config = _extract_json_assignment(text, "feature_discovery_popup_config")
    if not isinstance(popup_config, dict):
        popup_config = {}

    base_caption_count = sum(
        len(sec.get("items", [])) for sec in overlay_items if isinstance(sec, dict) and isinstance(sec.get("items"), list)
    )
    base_filter_count = len(camera_filter_config.get("picker_filters", [])) if isinstance(camera_filter_config, dict) else 0
    return {
        "overlay_items": overlay_items,
        "camera_filter_config": camera_filter_config,
        "widget_frames": widget_frames,
        "feature_gates": feature_gates,
        "feature_discovery_popup_config": popup_config,
        "base_caption_count": base_caption_count,
        "base_filter_count": base_filter_count,
        "base_frame_count": len(widget_frames),
    }


def _merge_captions(base_sections: list[dict[str, Any]], custom_captions: list[dict[str, Any]], vip_caption: str) -> list[dict[str, Any]]:
    """Preserve all base sections (including VIP & GenZ) and append custom user captions."""
    sections: list[dict[str, Any]] = json.loads(json.dumps(base_sections, ensure_ascii=False))

    # Ensure VIP caption stays intact or reflects user's chosen vip_caption
    vip_updated = False
    for sec in sections:
        for item in sec.get("items", []):
            if item.get("overlay_id") == "caption:dth206_ibox_instagram" and isinstance(item.get("caption"), dict):
                item["caption"]["text"] = vip_caption
                vip_updated = True
                break
        if vip_updated:
            break

    if not vip_updated:
        sections.insert(
            0,
            {
                "section": "👑 LOCKET GOLD VIP • DTH206 👑",
                "items": [
                    {
                        "overlay_id": "caption:dth206_ibox_instagram",
                        "source": "remote",
                        "caption": {
                            "type": "static_content",
                            "text": vip_caption,
                            "text_color": "#FFFFFF",
                            "max_lines": 1,
                            "background": {"colors": ["#F58529", "#DD2A7B", "#8134AF", "#515BD4"]},
                            "icon": {"type": "emoji", "data": "👑"},
                        },
                    }
                ],
            },
        )

    if custom_captions:
        grouped: dict[str, list[dict[str, Any]]] = {}
        for entry in custom_captions:
            sec_name = str(entry.get("section") or "✨ Custom Studio • DTH206")
            item_payload = {
                "overlay_id": entry["overlay_id"],
                "source": entry.get("source", "remote"),
                "caption": entry["caption"],
            }
            grouped.setdefault(sec_name, []).append(item_payload)

        for sec_name, items in grouped.items():
            existing_sec = next((s for s in sections if s.get("section") == sec_name), None)
            if existing_sec is not None:
                existing_ids = {it.get("overlay_id") for it in existing_sec.get("items", [])}
                for it in items:
                    if it["overlay_id"] not in existing_ids:
                        existing_sec["items"].append(it)
            else:
                sections.append({"section": sec_name, "items": items})

    return sections


def _merge_camera_filters(base_cfg: dict[str, Any], custom_filters: list[dict[str, Any]]) -> dict[str, Any]:
    """Merge custom camera/photobooth filters into ``camera_filter_config``."""
    cfg: dict[str, Any] = json.loads(json.dumps(base_cfg, ensure_ascii=False))
    cfg.setdefault("allows_custom_filters", True)
    cfg.setdefault("show_filter_button", True)
    cfg.setdefault("sheet_enabled", True)
    cfg.setdefault("open_sheet_immediately", False)
    sheet_filters: list[dict[str, Any]] = cfg.setdefault("sheet_filters", [])
    picker_filters: list[str] = cfg.setdefault("picker_filters", [])
    custom_definitions: list[dict[str, Any]] = cfg.setdefault("custom_filters", [])
    remote_filters: list[dict[str, Any]] = cfg.setdefault("remote_filters", [])

    camera_items = [f for f in custom_filters if f.get("kind", "camera") == "camera"]
    if not camera_items:
        return cfg

    by_category: dict[str, list[str]] = {}
    for f in camera_items:
        fid = f["id"]
        if fid not in picker_filters:
            picker_filters.append(fid)
        tint = f.get("color_tint", "#FFD166")
        custom_definitions.append(
            {
                "id": fid,
                "name": f["name"],
                "category": f.get("category", "photobooth"),
                "badge": f.get("badge", "NEW"),
                "lut": f.get("lut", ""),
                "color_tint": tint,
                "contrast": f.get("contrast", 1.0),
                "saturation": f.get("saturation", 1.0),
                "warmth": f.get("warmth", 0.0),
            }
        )
        remote_filters.append(
            {
                "uid": f.get("uid", fid),
                "id": fid,
                "name": f["name"],
                "category": f.get("category", "photobooth"),
                "prompt": f.get("prompt", fid),
                "style": f.get("style", "cutout"),
                "type": f.get("type", "normal"),
                "filterType": f.get("filterType", f.get("style", "cutout")),
                "overlay": f.get("overlay", True),
                "imageUrl": f.get("imageUrl"),
                "iconUrl": f.get("iconUrl"),
                "overlayImageUrl": f.get("overlayImageUrl"),
                "overlayImageURL": f.get("overlayImageURL"),
                "tintColor": tint,
                "colors": f.get("colors", [tint, "#FFFFFF"]),
                "captureButtonColors": f.get("captureButtonColors", [tint, "#F5B731"]),
                "textColor": f.get("textColor", "#FFFFFF"),
                "icon": f.get("icon", {"sfSymbol": "camera.filters", "symbol": "camera.filters", "emoji": ""}),
            }
        )
        cat_title = "PhotoBooth Custom" if f.get("category") == "photobooth" else "Color Lab Custom"
        by_category.setdefault(cat_title, []).append(fid)

    for cat_title, fids in by_category.items():
        existing_sheet = next(
            (s for s in sheet_filters if isinstance(s.get("title"), dict) and s["title"].get("en") == cat_title),
            None,
        )
        if existing_sheet is not None:
            for fid in fids:
                if fid not in existing_sheet["filter_ids"]:
                    existing_sheet["filter_ids"].append(fid)
        else:
            sheet_filters.append({"title": {"en": cat_title, "vi": cat_title}, "filter_ids": fids})

    return cfg


def _merge_widget_frames(base_frames: list[dict[str, Any]], custom_filters: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """Merge custom PhotoBooth widget frames into ``widget_frames`` list and map."""
    frames: list[dict[str, Any]] = json.loads(json.dumps(base_frames, ensure_ascii=False))
    existing_ids = {f.get("id") or f.get("uid") for f in frames if isinstance(f, dict)}
    for item in custom_filters:
        if item.get("kind") != "frame":
            continue
        frame_obj = {
            "uid": item["uid"],
            "id": item["id"],
            "name": item["name"],
            "title": item.get("title", item["name"]),
            "url": item["url"],
            "frame_url": item["frame_url"],
            "imageUrl": item["imageUrl"],
            "image_url": item["image_url"],
            "placement": item.get("placement", "below"),
            "scale": item.get("scale", 100),
            "scale_x": item.get("scale_x", 100),
            "scale_y": item.get("scale_y", 100),
            "offset_x": item.get("offset_x", 0),
            "offset_y": item.get("offset_y", 0),
            "use_local_time_zone": True,
            "is_stock": True,
            "isStock": True,
            "start_at": item.get("start_at", "2020-01-01T00:00:00"),
            "end_at": item.get("end_at", "2035-12-31T23:59:59"),
        }
        if frame_obj["id"] not in existing_ids:
            frames.append(frame_obj)
            existing_ids.add(frame_obj["id"])

    frames_map = {str(f.get("id") or f.get("uid")): f for f in frames if isinstance(f, dict)}
    return frames, frames_map


def build_remote_config_script(
    options: dict[str, Any] | None = None,
    *,
    base_js_path: Path | str | None = None,
    store_path: Path | str | None = None,
) -> dict[str, Any]:
    """Build a complete, DOM-free iOS Proxy Remote Config Rewrite JavaScript file.

    Preserves base VIP captions (``locketgold ib ig dth206._``, GenZ captions),
    Gold date (default ``2006-01-26``), and 2-slide ``welcome.jpg`` popup while
    appending user-created custom captions, camera filters, and widget frames.
    """
    opts = dict(options or {})
    gold_date = str(opts.get("gold_date") or DEFAULT_GOLD_DATE).strip()
    vip_caption = str(opts.get("vip_caption") or DEFAULT_VIP_CAPTION).strip()
    popup_image = str(opts.get("popup_image") or DEFAULT_WELCOME_IMAGE).strip()
    ai_credits = str(opts.get("ai_credits") or "999999").strip()
    custom_snippet = str(opts.get("custom_js") or "").strip()

    base = extract_base_config_from_js(base_js_path)
    target_store = store_path if store_path is not None else DEFAULT_STORE_PATH
    custom_captions = opts.get("custom_captions")
    if custom_captions is None:
        custom_captions = list_captions(store_path=target_store)
    custom_filters = opts.get("custom_filters")
    if custom_filters is None:
        custom_filters = list_filters(store_path=target_store)

    merged_overlays = _merge_captions(base["overlay_items"], custom_captions, vip_caption)
    merged_camera_filter = _merge_camera_filters(base["camera_filter_config"], custom_filters)
    merged_frames, frames_map = _merge_widget_frames(base["widget_frames"], custom_filters)

    popup_cfg: dict[str, Any] = json.loads(json.dumps(base.get("feature_discovery_popup_config") or {}, ensure_ascii=False))
    if not popup_cfg:
        popup_cfg = {
            "campaign": "dth206_gold_welcome_v10.0",
            "tag": "👑 LOCKET GOLD • DTH206",
            "tag_gradient": True,
            "tag_style": "gold_gradient",
            "title": "Locket Gold v10.0 của DTH206 💛",
            "primary_button_title": "Bắt đầu trải nghiệm",
            "start_at": "2020-01-01T00:00:00",
            "end_at": "2099-12-31T23:59:59",
            "use_local_time_zone": True,
        }
    popup_cfg["feature_set"] = [
        {
            "title": "Chào mừng bạn! ✨",
            "body": "Đã mở khóa 160 Quyền VIP, Khung Widget, Stickers & Captions VIP! 💛",
            "imageURL": popup_image,
        },
        {
            "title": "Đã mở khoá GOLD thành công! ✨",
            "body": "Bạn đã mở khoá GOLD thành công, hãy tận hưởng những tính năng cao cấp của Locket nhé! 💛",
            "imageURL": popup_image,
        },
    ]

    feature_gates = dict(base.get("feature_gates") or {})
    feature_gates.update(
        {
            "photobooth": "enabled",
            "camera_photobooth": "enabled",
            "photo_booth": "enabled",
            "camera_filter_sheet": "enabled",
            "camera_filters": "enabled",
            "camera_filter": "enabled",
            "custom_widget_frames": "enabled",
            "long_captions": "enabled",
            "gold_since_badge": "enabled",
            "goldSinceBadge": "enabled",
            "profile_badge": "enabled",
            "profileBadge": "enabled",
            "remove_ads": "enabled",
        }
    )

    raw_entries: dict[str, Any] = {
        "photobooth_enabled": "true",
        "camera_photobooth_enabled": "true",
        "photo_booth_enabled": "true",
        "captions_enabled": "true",
        "caption_enabled": "true",
        "extended_captions_enabled": "true",
        "legacy_captions_enabled": "true",
        "caption_is_multiline": "true",
        "caption_length": "1000",
        "overlay_navigator_enabled": "true",
        "overlay_picker_enabled": "true",
        "overlays_send_enabled": "true",
        "music_caption_enabled": "true",
        "music_caption_song_preview_enabled": "true",
        "link_caption_enabled": "true",
        "link_caption_link_enabled": "true",
        "custom_widget_frames": "true",
        "custom_widget_frames_enabled": "true",
        "widget_frames_enabled": "true",
        "all_filters_free": "true",
        "free_filters_enabled": "true",
        "unlocked_filters": "true",
        "ai_filter_gold_only": "false",
        "camera_filter_gold_only": "false",
        "filter_paywall_enabled": "false",
        "ai_quota": ai_credits,
        "gold_since_date": gold_date,
        "feature_gates": feature_gates,
        "feature_discovery_popup_config": popup_cfg,
        "camera_filter_config": merged_camera_filter,
        "overlays_v2_config": {"fetch_from_server": False, "suggestions_enabled": True},
        "overlays_config": {"legacy_captions_enabled": True, "send_enabled": True, "view_enabled": True},
        "overlay_dynamic_captions": [
            "standard",
            "poll",
            "color_palette",
            "review",
            "music",
            "location",
            "weather",
            "time",
            "streak",
            "star_sign",
            "party_time",
            "locket_count",
            "good_morning",
            "goodnight",
            "ootd",
            "miss_you",
            "custom",
            "phunu_2010",
            "halloween_2026",
        ],
        "overlay_holiday_captions": merged_overlays[:8],
        "overlay_items": merged_overlays,
        "widget_frames": merged_frames,
        "all_widget_frames": merged_frames,
        "available_widget_frames": merged_frames,
        "widget_frames_list": merged_frames,
        "custom_widget_frames_list": merged_frames,
        "widget_frames_map": frames_map,
        "custom_widget_frames_map": frames_map,
    }
    if merged_frames:
        raw_entries["widget_frame"] = merged_frames[0]
        raw_entries["custom_widget_frame"] = merged_frames[0]

    sanitized_entries = sanitize_firebase_entries(raw_entries)

    # Strip any unsafe DOM commands from optional user-supplied snippet
    snippet_block = ""
    if custom_snippet:
        snippet_check = validate_and_strip_dom(custom_snippet)
        snippet_block = f"\n    // Custom user hook (DOM-validated)\n    {snippet_check['code']}\n"

    entries_json = json.dumps(sanitized_entries, ensure_ascii=False)
    script_lines = [
        "// Locket Custom Studio - Remote Config Rewrite (Dynamic)",
        f"// Gold Since: {gold_date} | VIP Caption: {vip_caption}",
        "// Cross-platform JSCore Safe: Shadowrocket / Loon / Surge / Quantumult X",
        "(function () {",
        '  "use strict";',
        "",
        "  function readStore(key) {",
        "    try {",
        '      if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.read === "function") {',
        "        return $persistentStore.read(key);",
        "      }",
        '      if (typeof $prefs !== "undefined" && $prefs && typeof $prefs.valueForKey === "function") {',
        "        return $prefs.valueForKey(key);",
        "      }",
        "    } catch (e) {}",
        "    return null;",
        "  }",
        "",
        "  function writeStore(key, val) {",
        "    try {",
        '      if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.write === "function") {',
        "        return $persistentStore.write(String(val), key);",
        "      }",
        '      if (typeof $prefs !== "undefined" && $prefs && typeof $prefs.setValueForKey === "function") {',
        "        return $prefs.setValueForKey(String(val), key);",
        "      }",
        "    } catch (e) {}",
        "    return false;",
        "  }",
        "",
        "  function ensureEntryStrings(entries) {",
        "    var out = {};",
        "    if (!entries || typeof entries !== 'object') return out;",
        "    Object.keys(entries).forEach(function (k) {",
        "      var v = entries[k];",
        '      if (typeof v === "string") { out[k] = v; }',
        '      else if (v === null || typeof v === "undefined") { out[k] = ""; }',
        '      else if (typeof v === "object") { out[k] = JSON.stringify(v); }',
        "      else { out[k] = String(v); }",
        "    });",
        "    return out;",
        "  }",
        "",
        "  try {",
        '    var req = (typeof $request === "object" && $request) ? $request : {};',
        '    var resp = (typeof $response === "object" && $response) ? $response : {};',
        '    var url = String(req.url || "");',
        '    if (url && url.indexOf("firebaseremoteconfig.googleapis.com") === -1) {',
        '      if (typeof $done === "function") { return $done({}); }',
        "      return;",
        "    }",
        "",
        '    var rawBody = (typeof resp.body === "string" && resp.body.trim()) ? resp.body : "{}";',
        "    var payload = JSON.parse(rawBody);",
        '    if (!payload || typeof payload !== "object") { payload = {}; }',
        '    if (!payload.entries || typeof payload.entries !== "object") { payload.entries = {}; }',
        "",
        f"    var PATCH_ENTRIES = {entries_json};",
        "    var SAFE_PATCH = ensureEntryStrings(PATCH_ENTRIES);",
        "    Object.keys(SAFE_PATCH).forEach(function (k) {",
        "      payload.entries[k] = SAFE_PATCH[k];",
        "    });",
        "    payload.entries = ensureEntryStrings(payload.entries);",
        '    writeStore("dth_locket_gold_since", ' + json.dumps(gold_date) + ");",
        snippet_block.rstrip(),
        '    payload.state = "UPDATE";',
        "    var nowMs = String(Date.now());",
        "    payload.templateVersion = nowMs;",
        '    var respHeaders = (resp.headers && typeof resp.headers === "object") ? Object.assign({}, resp.headers) : {};',
        '    respHeaders["etag"] = nowMs;',
        '    respHeaders["ETag"] = nowMs;',
        '    respHeaders["Cache-Control"] = "no-cache, no-store, must-revalidate, max-age=0";',
        "",
        '    if (typeof $done === "function") {',
        "      return $done({ headers: respHeaders, body: JSON.stringify(payload) });",
        "    }",
        "  } catch (err) {",
        '    if (typeof $done === "function") { return $done({}); }',
        "  }",
        "})();",
        "",
    ]

    raw_script = "\n".join(line for line in script_lines if line is not None)
    validation = validate_and_strip_dom(raw_script)

    total_captions = sum(
        len(sec.get("items", [])) for sec in merged_overlays if isinstance(sec, dict) and isinstance(sec.get("items"), list)
    )
    return {
        "script": validation["code"],
        "dom_free": validation["dom_free"],
        "had_dom_violations": validation["had_dom_violations"],
        "violations": validation["violations"],
        "stats": {
            "total_caption_sections": len(merged_overlays),
            "total_captions": total_captions,
            "custom_captions": len(custom_captions),
            "total_picker_filters": len(merged_camera_filter.get("picker_filters", [])),
            "custom_camera_filters": len([f for f in custom_filters if f.get("kind", "camera") == "camera"]),
            "total_widget_frames": len(merged_frames),
            "custom_widget_frames": len([f for f in custom_filters if f.get("kind") == "frame"]),
            "gold_date": gold_date,
            "vip_caption": vip_caption,
            "popup_slides": len(popup_cfg.get("feature_set", [])),
        },
    }
