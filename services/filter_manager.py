"""Module 2: Persistent Manager for Custom Captions (overlay_items), Camera Filters & PhotoBooth Widget Frames."""

from __future__ import annotations

import json
import re
import threading
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
DEFAULT_STORE_PATH = DATA_DIR / "custom_store.json"
DEFAULT_PRESETS_PATH = DATA_DIR / "reference_presets.json"

_STORE_LOCK = threading.Lock()
_HEX_COLOR_RE = re.compile(r"^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$")


def validate_hex_color(color: str, field_name: str = "color") -> str:
    """Validate and normalize a CSS/iOS HEX color string (#RGB, #RRGGBB, or #RRGGBBAA)."""
    if not isinstance(color, str):
        raise ValueError(f"{field_name} phải là chuỗi mã màu HEX.")
    cleaned = color.strip()
    if not _HEX_COLOR_RE.match(cleaned):
        raise ValueError(f"{field_name} không hợp lệ ('{color}'). Dùng định dạng #RRGGBB hoặc #RRGGBBAA.")
    return cleaned.upper()


def _slugify(text: str, prefix: str = "custom") -> str:
    normalized = unicodedata.normalize("NFKD", str(text or ""))
    ascii_text = normalized.encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", ascii_text).strip("_").lower()
    if not slug:
        slug = f"{prefix}_{int(datetime.now(timezone.utc).timestamp())}"
    return slug[:48]


def _default_store() -> dict[str, Any]:
    return {"captions": [], "filters": [], "updated_at": datetime.now(timezone.utc).isoformat()}


def _ensure_store(store_path: Path | str | None = None) -> Path:
    path = Path(store_path) if store_path else DEFAULT_STORE_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(json.dumps(_default_store(), ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def _load_store(store_path: Path | str | None = None) -> dict[str, Any]:
    path = _ensure_store(store_path)
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return _default_store()
        raw.setdefault("captions", [])
        raw.setdefault("filters", [])
        return raw
    except (json.JSONDecodeError, OSError):
        return _default_store()


def _save_store(data: dict[str, Any], store_path: Path | str | None = None) -> None:
    path = _ensure_store(store_path)
    data["updated_at"] = datetime.now(timezone.utc).isoformat()
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def list_captions(store_path: Path | str | None = None) -> list[dict[str, Any]]:
    """Return all custom captions stored in ``custom_store.json``."""
    with _STORE_LOCK:
        store = _load_store(store_path)
        return list(store.get("captions", []))


def create_caption(
    text: str,
    *,
    text_color: str = "#FFFFFF",
    background_colors: list[str] | tuple[str, ...] | None = None,
    icon_emoji: str = "✨",
    section: str = "✨ Custom Studio • DTH206",
    overlay_id: str | None = None,
    max_lines: int = 1,
    store_path: Path | str | None = None,
) -> dict[str, Any]:
    """Create or update a Custom Caption normalized to Locket ``overlay_items`` schema."""
    clean_text = str(text or "").strip()
    if not clean_text:
        raise ValueError("Nội dung caption không được để trống.")
    if len(clean_text) > 120:
        raise ValueError("Nội dung caption tối đa 120 ký tự.")

    norm_text_color = validate_hex_color(text_color, "text_color")
    raw_bg = list(background_colors) if background_colors else ["#F58529", "#DD2A7B"]
    if not raw_bg:
        raise ValueError("Cần ít nhất 1 mã màu nền HEX.")
    norm_bg = [validate_hex_color(c, f"background_colors[{idx}]") for idx, c in enumerate(raw_bg)]
    if len(norm_bg) == 1:
        norm_bg.append(norm_bg[0])

    try:
        lines_val = max(1, min(3, int(max_lines)))
    except (TypeError, ValueError) as exc:
        raise ValueError("max_lines phải là số nguyên từ 1 đến 3.") from exc

    oid = str(overlay_id or "").strip()
    if not oid:
        oid = f"caption:{_slugify(clean_text, 'cap')}"
    elif not oid.startswith("caption:"):
        oid = f"caption:{_slugify(oid, 'cap')}"

    caption_body: dict[str, Any] = {
        "type": "static_content",
        "text": clean_text,
        "text_color": norm_text_color,
        "max_lines": lines_val,
        "background": {"colors": norm_bg},
    }
    clean_emoji = str(icon_emoji or "").strip()
    if clean_emoji:
        caption_body["icon"] = {"type": "emoji", "data": clean_emoji}

    entry: dict[str, Any] = {
        "overlay_id": oid,
        "source": "remote",
        "section": str(section or "✨ Custom Studio • DTH206").strip(),
        "caption": caption_body,
    }

    with _STORE_LOCK:
        store = _load_store(store_path)
        captions: list[dict[str, Any]] = store.setdefault("captions", [])
        existing_idx = next((i for i, item in enumerate(captions) if item.get("overlay_id") == oid), -1)
        if existing_idx >= 0:
            captions[existing_idx] = entry
        else:
            captions.append(entry)
        _save_store(store, store_path)
    return entry


def delete_caption(caption_id: str, store_path: Path | str | None = None) -> bool:
    """Delete a custom caption by ``overlay_id`` (with or without ``caption:`` prefix)."""
    target = str(caption_id or "").strip()
    if not target:
        return False
    prefixed = target if target.startswith("caption:") else f"caption:{target}"

    with _STORE_LOCK:
        store = _load_store(store_path)
        captions: list[dict[str, Any]] = store.get("captions", [])
        kept = [c for c in captions if c.get("overlay_id") not in {target, prefixed}]
        if len(kept) == len(captions):
            return False
        store["captions"] = kept
        _save_store(store, store_path)
        return True


def list_filters(kind: str | None = None, store_path: Path | str | None = None) -> list[dict[str, Any]]:
    """Return all custom camera filters and/or widget frames."""
    with _STORE_LOCK:
        store = _load_store(store_path)
        items = list(store.get("filters", []))
    if kind:
        norm_kind = kind.strip().lower()
        return [f for f in items if str(f.get("kind", "camera")).lower() == norm_kind]
    return items


def _clamp_float(val: Any, min_v: float, max_v: float, default: float) -> float:
    if val is None or val == "":
        return default
    num = float(val)
    return round(max(min_v, min(max_v, num)), 3)


def create_filter(
    name: str,
    *,
    kind: str = "camera",
    filter_id: str | None = None,
    category: str = "photobooth",
    badge: str = "VIP",
    lut: str = "",
    color_tint: str = "#FFD166",
    colors: list[str] | tuple[str, ...] | None = None,
    capture_button_colors: list[str] | tuple[str, ...] | None = None,
    style: str = "cutout",
    filter_type: str = "normal",
    overlay: bool = True,
    icon: dict[str, Any] | None = None,
    image_url: str = "",
    contrast: float = 1.08,
    saturation: float = 1.15,
    warmth: float = 0.12,
    url: str = "",
    placement: str = "below",
    scale: int = 100,
    scale_x: int | None = None,
    scale_y: int | None = None,
    offset_x: int = 0,
    offset_y: int = 0,
    start_at: str = "2020-01-01T00:00:00",
    end_at: str = "2035-12-31T23:59:59",
    store_path: Path | str | None = None,
) -> dict[str, Any]:
    """Create either a Camera Filter (``camera_filter_config`` / ``makePhotoboothFilter``) or a PhotoBooth Widget Frame."""
    clean_name = str(name or "").strip()
    if not clean_name:
        raise ValueError("Tên filter hoặc khung PhotoBooth không được để trống.")

    norm_kind = str(kind or "camera").strip().lower()
    if norm_kind in {"widget_frame", "widget_frames", "frame"}:
        norm_kind = "frame"
    elif norm_kind in {"camera", "camera_filter", "camera_filter_config"}:
        norm_kind = "camera"
    else:
        raise ValueError("kind chỉ hỗ trợ 'camera' hoặc 'frame'.")

    fid = _slugify(filter_id or clean_name, "flt" if norm_kind == "camera" else "frame")

    if norm_kind == "camera":
        raw_cat = str(category or "photobooth").strip()
        norm_cat = raw_cat.lower() if raw_cat.lower() in {"photobooth", "color"} else raw_cat
        norm_tint = validate_hex_color(color_tint, "color_tint")

        raw_colors = list(colors) if colors else [norm_tint, "#FFFFFF"]
        norm_colors = [validate_hex_color(c, f"colors[{i}]") for i, c in enumerate(raw_colors)]
        if len(norm_colors) == 1:
            norm_colors.append("#FFFFFF")

        raw_btn = list(capture_button_colors) if capture_button_colors else list(norm_colors)
        norm_btn = [validate_hex_color(c, f"captureButtonColors[{i}]") for i, c in enumerate(raw_btn)]

        norm_style = str(style or "cutout").strip() or "cutout"
        norm_type = str(filter_type or "normal").strip() or "normal"
        clean_img = str(image_url or url or "").strip()
        icon_obj = dict(icon) if isinstance(icon, dict) else {}
        icon_payload = {
            "url": str(icon_obj.get("url") or clean_img),
            "iconUrl": str(icon_obj.get("iconUrl") or clean_img),
            "remoteImage": str(icon_obj.get("remoteImage") or clean_img),
            "sfSymbol": str(icon_obj.get("sfSymbol") or "camera.filters"),
            "symbol": str(icon_obj.get("symbol") or "camera.filters"),
            "emoji": str(icon_obj.get("emoji") or ""),
        }

        entry: dict[str, Any] = {
            "kind": "camera",
            "uid": fid,
            "id": fid,
            "name": clean_name,
            "category": norm_cat,
            "prompt": fid,
            "style": norm_style,
            "type": norm_type,
            "filterType": norm_style,
            "overlay": bool(overlay),
            "badge": str(badge or "VIP").strip()[:16],
            "lut": str(lut or "").strip(),
            "color_tint": norm_tint,
            "tintColor": norm_tint,
            "colors": norm_colors,
            "captureButtonColors": norm_btn,
            "icon": icon_payload,
            "textColor": "#FFFFFF",
            "imageUrl": clean_img or None,
            "iconUrl": clean_img or None,
            "overlayImageUrl": clean_img or None,
            "overlayImageURL": clean_img or None,
            "contrast": _clamp_float(contrast, 0.2, 2.5, 1.08),
            "saturation": _clamp_float(saturation, 0.0, 2.5, 1.15),
            "warmth": _clamp_float(warmth, -1.0, 1.0, 0.12),
        }
    else:
        clean_url = str(url or "").strip()
        if not clean_url or not (clean_url.startswith("http://") or clean_url.startswith("https://")):
            raise ValueError("URL ảnh khung PhotoBooth phải bắt đầu bằng http:// hoặc https://.")
        norm_place = "above" if str(placement).strip().lower() == "above" else "below"
        s_val = int(scale)
        sx_val = int(scale_x if scale_x is not None else s_val)
        sy_val = int(scale_y if scale_y is not None else s_val)
        entry = {
            "kind": "frame",
            "uid": fid,
            "id": fid,
            "name": clean_name,
            "title": clean_name,
            "url": clean_url,
            "frame_url": clean_url,
            "imageUrl": clean_url,
            "image_url": clean_url,
            "placement": norm_place,
            "scale": s_val,
            "scale_x": sx_val,
            "scale_y": sy_val,
            "offset_x": int(offset_x),
            "offset_y": int(offset_y),
            "use_local_time_zone": True,
            "is_stock": True,
            "isStock": True,
            "start_at": str(start_at or "2020-01-01T00:00:00"),
            "end_at": str(end_at or "2035-12-31T23:59:59"),
        }

    with _STORE_LOCK:
        store = _load_store(store_path)
        filters: list[dict[str, Any]] = store.setdefault("filters", [])
        existing_idx = next((i for i, item in enumerate(filters) if item.get("id") == fid), -1)
        if existing_idx >= 0:
            filters[existing_idx] = entry
        else:
            filters.append(entry)
        _save_store(store, store_path)
    return entry


def delete_filter(filter_id: str, store_path: Path | str | None = None) -> bool:
    """Delete a custom camera filter or widget frame by ``id`` / ``uid``."""
    target = str(filter_id or "").strip()
    if not target:
        return False

    with _STORE_LOCK:
        store = _load_store(store_path)
        filters: list[dict[str, Any]] = store.get("filters", [])
        kept = [f for f in filters if f.get("id") != target and f.get("uid") != target]
        if len(kept) == len(filters):
            return False
        store["filters"] = kept
        _save_store(store, store_path)
        return True


def get_presets(presets_path: Path | str | None = None) -> dict[str, Any]:
    """Read reference presets from ``data/reference_presets.json`` (read-only)."""
    path = Path(presets_path) if presets_path else DEFAULT_PRESETS_PATH
    if not path.exists():
        return {
            "available": False,
            "source": str(path),
            "presets": {},
            "camera_filter_presets": {},
            "caption_presets": {},
            "photobooth_presets": {},
            "feature_gates_presets": {},
        }
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return {
            "available": True,
            "source": str(path),
            "presets": data,
            "camera_filter_presets": data.get("camera_filter_presets", {}) if isinstance(data, dict) else {},
            "caption_presets": data.get("caption_presets", {}) if isinstance(data, dict) else {},
            "photobooth_presets": data.get("photobooth_presets", {}) if isinstance(data, dict) else {},
            "feature_gates_presets": data.get("feature_gates_presets", {}) if isinstance(data, dict) else {},
        }
    except (json.JSONDecodeError, OSError) as exc:
        return {
            "available": False,
            "source": str(path),
            "error": str(exc),
            "presets": {},
            "camera_filter_presets": {},
            "caption_presets": {},
            "photobooth_presets": {},
            "feature_gates_presets": {},
        }


def get_stats(store_path: Path | str | None = None, presets_path: Path | str | None = None) -> dict[str, Any]:
    """Return summary counts of stored custom captions, filters and frames."""
    captions = list_captions(store_path)
    filters = list_filters(store_path=store_path)
    camera_filters = [f for f in filters if f.get("kind", "camera") == "camera"]
    widget_frames = [f for f in filters if f.get("kind") == "frame"]
    presets = get_presets(presets_path)
    return {
        "captions_count": len(captions),
        "camera_filters_count": len(camera_filters),
        "widget_frames_count": len(widget_frames),
        "total_filters_count": len(filters),
        "presets_available": presets["available"],
    }
