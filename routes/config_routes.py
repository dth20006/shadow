"""Routes for Remote Config Rewrite script generation, module exports, and safe draft application."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

from routes import HttpRequest, HttpResponse, Router, json_response, text_response
from services.config_builder import ROOT_DIR, build_remote_config_script, validate_and_strip_dom
from services.module_exporter import generate_conf, generate_loon_module, generate_mobileconfig, generate_sgmodule

DEFAULT_EXPORTS_DIR = ROOT_DIR / "exports"


def _merge_options(req: HttpRequest) -> dict[str, Any]:
    opts: dict[str, Any] = {}
    for key in (
        "base_url",
        "gold_date",
        "popup_image",
        "vip_caption",
        "ai_credits",
        "module_name",
        "custom_js",
        "doh_url",
        "adblock",
    ):
        if key in req.query and req.query[key] != "":
            opts[key] = req.query[key]
        elif key in req.body and req.body[key] != "":
            opts[key] = req.body[key]
    return opts


def _check_js_syntax(js_path: Path) -> dict[str, Any]:
    node_exe = shutil.which("node")
    if not node_exe:
        return {"checked": False, "ok": True, "tool": None}
    proc = subprocess.run([node_exe, "--check", str(js_path)], capture_output=True, text=True, timeout=10)
    return {
        "checked": True,
        "ok": proc.returncode == 0,
        "tool": "node --check",
        "stderr": proc.stderr.strip(),
    }


def register_config_routes(
    router: Router,
    *,
    store_path: Path | str | None = None,
    exports_dir: Path | str | None = None,
) -> None:
    """Register Remote Config Rewrite, export (.sgmodule/.module/.conf), and safe draft apply routes."""
    out_dir = Path(exports_dir) if exports_dir else DEFAULT_EXPORTS_DIR

    def handle_rewrite_script(req: HttpRequest) -> HttpResponse:
        opts = _merge_options(req)
        result = build_remote_config_script(opts, store_path=store_path)
        if req.query.get("download") in {"1", "true", "yes"}:
            return text_response(
                result["script"],
                content_type="application/javascript; charset=utf-8",
                filename="dth_unlocked.custom.js",
            )
        return json_response({"ok": True, **result})

    def handle_export_sgmodule(req: HttpRequest) -> HttpResponse:
        content = generate_sgmodule(_merge_options(req))
        filename = "dth_custom.sgmodule" if req.query.get("download") in {"1", "true", "yes"} else None
        return text_response(content, content_type="text/plain; charset=utf-8", filename=filename)

    def handle_export_loon(req: HttpRequest) -> HttpResponse:
        content = generate_loon_module(_merge_options(req))
        filename = "dth_custom.module" if req.query.get("download") in {"1", "true", "yes"} else None
        return text_response(content, content_type="text/plain; charset=utf-8", filename=filename)

    def handle_export_conf(req: HttpRequest) -> HttpResponse:
        content = generate_conf(_merge_options(req))
        filename = "dth_custom.conf" if req.query.get("download") in {"1", "true", "yes"} else None
        return text_response(content, content_type="text/plain; charset=utf-8", filename=filename)

    def handle_export_mobileconfig(req: HttpRequest) -> HttpResponse:
        content = generate_mobileconfig(_merge_options(req))
        filename = "dth_dns.mobileconfig" if req.query.get("download") in {"1", "true", "yes"} else None
        return text_response(
            content,
            content_type="application/x-apple-aspen-config; charset=utf-8",
            filename=filename,
        )

    def handle_apply_to_repo(req: HttpRequest) -> HttpResponse:
        """Export validated custom JS and proxy config drafts into ``exports/`` safely."""
        opts = _merge_options(req)
        built = build_remote_config_script(opts, store_path=store_path)
        dom_check = validate_and_strip_dom(built["script"])
        if not dom_check["dom_free"]:
            return json_response(
                {"ok": False, "error": "Script vẫn còn lệnh DOM không hợp lệ.", "violations": dom_check["violations"]},
                status=400,
            )

        out_dir.mkdir(parents=True, exist_ok=True)
        js_path = out_dir / "dth_unlocked.custom.js"
        sg_path = out_dir / "dth_custom.sgmodule"
        loon_path = out_dir / "dth_custom.module"
        conf_path = out_dir / "dth_custom.conf"
        mobileconfig_path = out_dir / "dth_custom.mobileconfig"

        js_path.write_text(dom_check["code"], encoding="utf-8")
        syntax = _check_js_syntax(js_path)
        if not syntax["ok"]:
            return json_response({"ok": False, "error": "Lỗi cú pháp JS", "syntax": syntax}, status=400)

        sg_path.write_text(generate_sgmodule(opts), encoding="utf-8")
        loon_path.write_text(generate_loon_module(opts), encoding="utf-8")
        conf_path.write_text(generate_conf(opts), encoding="utf-8")
        mobileconfig_path.write_text(generate_mobileconfig(opts), encoding="utf-8")

        return json_response(
            {
                "ok": True,
                "mode": "safe_draft_export",
                "dom_free": True,
                "syntax": syntax,
                "files": {
                    "js": str(js_path),
                    "sgmodule": str(sg_path),
                    "loon": str(loon_path),
                    "conf": str(conf_path),
                    "mobileconfig": str(mobileconfig_path),
                },
                "stats": built["stats"],
            }
        )

    router.add("POST", "/api/rewrite-script", handle_rewrite_script)
    router.add("GET", "/api/rewrite-script", handle_rewrite_script)
    router.add("GET", "/api/export/sgmodule", handle_export_sgmodule)
    router.add("GET", "/api/export/loon", handle_export_loon)
    router.add("GET", "/api/export/conf", handle_export_conf)
    router.add("GET", "/api/export/mobileconfig", handle_export_mobileconfig)
    router.add("POST", "/api/apply-to-repo", handle_apply_to_repo)
