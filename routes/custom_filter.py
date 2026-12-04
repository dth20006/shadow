"""Routes for system status, presets, Custom Captions & PhotoBooth Filters/Frames CRUD."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from routes import HttpRequest, HttpResponse, Router, json_response
from services.config_builder import DEFAULT_WELCOME_IMAGE, extract_base_config_from_js
from services.filter_manager import (
    create_caption,
    create_filter,
    delete_caption,
    delete_filter,
    get_presets,
    get_stats,
    list_captions,
    list_filters,
)


def _normalize_locket_url(raw_url: str) -> str:
    """Normalize explicit :443/ port in HTTPS URLs to prevent Locket HTTP 422 errors."""
    cleaned = str(raw_url or "").strip()
    if not cleaned:
        return ""
    return cleaned.replace(":443/", "/")


def register_custom_filter_routes(
    router: Router,
    *,
    store_path: Path | str | None = None,
    presets_path: Path | str | None = None,
) -> None:
    """Register REST endpoints for captions, camera filters, frames, presets, and status."""

    def handle_status(_req: HttpRequest) -> HttpResponse:
        stats = get_stats(store_path=store_path, presets_path=presets_path)
        base = extract_base_config_from_js()
        return json_response(
            {
                "ok": True,
                "service": "Locket Custom Studio",
                "version": "1.0.0",
                "dom_free_enforced": True,
                "custom": stats,
                "base": {
                    "captions_count": base.get("base_caption_count", 0),
                    "filters_count": base.get("base_filter_count", 0),
                    "frames_count": base.get("base_frame_count", 0),
                },
            }
        )

    def handle_presets(_req: HttpRequest) -> HttpResponse:
        data = get_presets(presets_path=presets_path)
        return json_response({"ok": True, **data})

    def handle_import_preset(req: HttpRequest) -> HttpResponse:
        body = req.body
        kind = str(body.get("kind") or "caption").strip().lower()
        try:
            if kind == "caption":
                cap = body.get("caption") if isinstance(body.get("caption"), dict) else body
                bg_obj = cap.get("background") if isinstance(cap.get("background"), dict) else {}
                bg_colors = bg_obj.get("colors") or body.get("colors") or body.get("background_colors")
                icon_obj = cap.get("icon") if isinstance(cap.get("icon"), dict) else {}
                emoji = icon_obj.get("data") if icon_obj.get("type") != "sf_symbol" else "✨"
                created = create_caption(
                    text=cap.get("text") or body.get("name") or "",
                    text_color=cap.get("text_color") or "#FFFFFF",
                    background_colors=bg_colors,
                    icon_emoji=emoji or "✨",
                    section=body.get("section") or "✨ Preset Studio • DTH206",
                    overlay_id=body.get("overlay_id"),
                    store_path=store_path,
                )
                return json_response({"ok": True, "imported": "caption", "item": created}, status=201)

            created = create_filter(
                name=body.get("name", ""),
                kind="frame" if kind == "frame" else "camera",
                filter_id=body.get("id") or body.get("filter_id"),
                category=body.get("category", "photobooth"),
                badge=body.get("badge", "PRESET"),
                color_tint=body.get("tintColor") or body.get("color_tint") or "#FFD166",
                colors=body.get("colors"),
                capture_button_colors=body.get("captureButtonColors"),
                style=body.get("style", "cutout"),
                filter_type=body.get("type", "normal"),
                overlay=body.get("overlay", True),
                icon=body.get("icon") if isinstance(body.get("icon"), dict) else None,
                image_url=body.get("imageUrl") or body.get("image_url") or "",
                url=body.get("url") or body.get("imageUrl") or "",
                store_path=store_path,
            )
            return json_response({"ok": True, "imported": kind, "item": created}, status=201)
        except (ValueError, TypeError) as exc:
            return json_response({"ok": False, "error": str(exc)}, status=400)

    def handle_list_captions(_req: HttpRequest) -> HttpResponse:
        items = list_captions(store_path=store_path)
        return json_response({"ok": True, "count": len(items), "captions": items})

    def handle_create_caption(req: HttpRequest) -> HttpResponse:
        body = req.body
        try:
            created = create_caption(
                text=body.get("text", ""),
                text_color=body.get("text_color", "#FFFFFF"),
                background_colors=body.get("background_colors"),
                icon_emoji=body.get("icon_emoji", "✨"),
                section=body.get("section", "✨ Custom Studio • DTH206"),
                overlay_id=body.get("overlay_id"),
                max_lines=body.get("max_lines", 1),
                store_path=store_path,
            )
            return json_response({"ok": True, "caption": created}, status=201)
        except ValueError as exc:
            return json_response({"ok": False, "error": str(exc)}, status=400)

    def handle_delete_caption(_req: HttpRequest, caption_id: str) -> HttpResponse:
        deleted = delete_caption(caption_id, store_path=store_path)
        if not deleted:
            return json_response({"ok": False, "error": f"Không tìm thấy caption '{caption_id}'."}, status=404)
        return json_response({"ok": True, "deleted": caption_id})

    def handle_list_filters(req: HttpRequest) -> HttpResponse:
        kind = req.query.get("kind")
        items = list_filters(kind=kind, store_path=store_path)
        return json_response({"ok": True, "count": len(items), "filters": items})

    def handle_create_filter(req: HttpRequest) -> HttpResponse:
        body = req.body
        try:
            created = create_filter(
                name=body.get("name", ""),
                kind=body.get("kind", "camera"),
                filter_id=body.get("id") or body.get("filter_id"),
                category=body.get("category", "photobooth"),
                badge=body.get("badge", "VIP"),
                lut=body.get("lut", ""),
                color_tint=body.get("color_tint") or body.get("tintColor") or "#FFD166",
                colors=body.get("colors"),
                capture_button_colors=body.get("captureButtonColors"),
                style=body.get("style", "cutout"),
                filter_type=body.get("type") or body.get("filter_type") or "normal",
                overlay=body.get("overlay", True),
                icon=body.get("icon") if isinstance(body.get("icon"), dict) else None,
                image_url=body.get("imageUrl") or body.get("image_url") or "",
                contrast=body.get("contrast", 1.08),
                saturation=body.get("saturation", 1.15),
                warmth=body.get("warmth", 0.12),
                url=body.get("url") or body.get("frame_url") or "",
                placement=body.get("placement", "below"),
                scale=body.get("scale", 100),
                scale_x=body.get("scale_x"),
                scale_y=body.get("scale_y"),
                offset_x=body.get("offset_x", 0),
                offset_y=body.get("offset_y", 0),
                start_at=body.get("start_at", "2020-01-01T00:00:00"),
                end_at=body.get("end_at", "2035-12-31T23:59:59"),
                store_path=store_path,
            )
            return json_response({"ok": True, "filter": created}, status=201)
        except (ValueError, TypeError) as exc:
            return json_response({"ok": False, "error": str(exc)}, status=400)

    def handle_generate_filtered_image(req: HttpRequest) -> HttpResponse:
        """Locket local filter-server endpoint (anti-422, :443/ normalized, snake+camelCase)."""
        raw_body: dict[str, Any] = req.body if isinstance(req.body, dict) else {}
        data = raw_body.get("data") if isinstance(raw_body.get("data"), dict) else raw_body

        filter_id = str(
            data.get("filter_id")
            or data.get("filterId")
            or data.get("prompt")
            or data.get("id")
            or "custom_filter"
        ).strip()
        raw_input_url = (
            data.get("image_url")
            or data.get("imageUrl")
            or data.get("input_url")
            or data.get("inputUrl")
            or data.get("photo_url")
            or data.get("photoUrl")
            or data.get("url")
            or ""
        )
        normalized_input = _normalize_locket_url(str(raw_input_url))

        matched = next(
            (f for f in list_filters(store_path=store_path) if f.get("id") == filter_id or f.get("uid") == filter_id),
            None,
        )
        matched_url = ""
        if matched:
            matched_url = _normalize_locket_url(
                str(matched.get("imageUrl") or matched.get("url") or matched.get("overlayImageUrl") or "")
            )

        output_url = normalized_input or matched_url or DEFAULT_WELCOME_IMAGE
        return json_response(
            {
                "ok": True,
                "result": {
                    "status": 200,
                    "filter_id": filter_id,
                    "filterId": filter_id,
                    "filtered_image_url": output_url,
                    "filteredImageUrl": output_url,
                    "image_url": output_url,
                    "imageUrl": output_url,
                    "output_url": output_url,
                    "outputUrl": output_url,
                },
            },
            status=200,
        )

    def handle_delete_filter(_req: HttpRequest, filter_id: str) -> HttpResponse:
        deleted = delete_filter(filter_id, store_path=store_path)
        if not deleted:
            return json_response({"ok": False, "error": f"Không tìm thấy filter/frame '{filter_id}'."}, status=404)
        return json_response({"ok": True, "deleted": filter_id})

    router.add("GET", "/api/status", handle_status)
    router.add("GET", "/api/presets", handle_presets)
    router.add("POST", "/api/presets/import", handle_import_preset)
    router.add("GET", "/api/captions", handle_list_captions)
    router.add("POST", "/api/captions", handle_create_caption)
    router.add("DELETE", "/api/captions/<caption_id>", handle_delete_caption)
    router.add("GET", "/api/filters", handle_list_filters)
    router.add("POST", "/api/filters", handle_create_filter)
    router.add("DELETE", "/api/filters/<filter_id>", handle_delete_filter)
    router.add("POST", "/generateFilteredImage", handle_generate_filtered_image)
