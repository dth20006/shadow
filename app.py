#!/usr/bin/env python3
"""Locket Custom Studio - Modular Entrypoint (HTTP Server + CLI, Python 3 Stdlib Only)."""

from __future__ import annotations

import argparse
import json
import mimetypes
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from routes import Router, create_router
from services.config_builder import build_remote_config_script, extract_base_config_from_js
from services.filter_manager import create_caption, create_filter, get_stats
from services import generate_conf, generate_loon_module, generate_sgmodule

ROOT_DIR = Path(__file__).resolve().parent
STATIC_DIR = ROOT_DIR / "static"
PREVIEW_ASSETS = {
    "/welcome.jpg",
    "/widget_frame_gemini.png",
    "/frame_photobooth_kr.png",
    "/frame_photobooth_retro.png",
    "/photobooth_frame.png",
}


def make_request_handler(router: Router, static_dir: Path = STATIC_DIR) -> type[BaseHTTPRequestHandler]:
    """Create a thread-safe HTTP request handler bound to ``router``."""

    class StudioHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_bytes(
            self,
            status: int,
            payload: bytes,
            content_type: str,
            extra_headers: dict[str, str] | None = None,
        ) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Cache-Control", "no-store")
            for k, v in (extra_headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(payload)

        def _serve_file(self, file_path: Path) -> None:
            if not file_path.exists() or not file_path.is_file():
                self._send_bytes(404, b'{"ok":false,"error":"Not Found"}', "application/json; charset=utf-8")
                return
            mime, _ = mimetypes.guess_type(str(file_path))
            ctype = mime or "application/octet-stream"
            if ctype.startswith("text/") or ctype in {"application/javascript", "application/json"}:
                ctype += "; charset=utf-8"
            self._send_bytes(200, file_path.read_bytes(), ctype)

        def _handle(self, method: str) -> None:
            parsed = urlparse(self.path)
            path = parsed.path or "/"

            if method == "OPTIONS":
                self._send_bytes(204, b"", "text/plain; charset=utf-8")
                return

            if method == "GET":
                if path in {"/", "/index.html"}:
                    self._serve_file(static_dir / "index.html")
                    return
                if path.startswith("/static/"):
                    rel = path[len("/static/") :].lstrip("/")
                    candidate = (static_dir / rel).resolve()
                    if str(candidate).startswith(str(static_dir.resolve())):
                        self._serve_file(candidate)
                        return
                if path in PREVIEW_ASSETS:
                    self._serve_file(ROOT_DIR / path.lstrip("/"))
                    return

            raw_body = b""
            content_len = int(self.headers.get("Content-Length") or 0)
            if content_len > 0:
                raw_body = self.rfile.read(content_len)

            hdrs = {k: v for k, v in self.headers.items()}
            resp = router.dispatch(method, self.path, raw_body=raw_body, headers=hdrs)
            if resp is None:
                self._send_bytes(404, b'{"ok":false,"error":"Route not found"}', "application/json; charset=utf-8")
                return
            self._send_bytes(resp.status, resp.to_bytes(), resp.content_type, resp.headers)

        def do_GET(self) -> None:  # noqa: N802
            self._handle("GET")

        def do_POST(self) -> None:  # noqa: N802
            self._handle("POST")

        def do_DELETE(self) -> None:  # noqa: N802
            self._handle("DELETE")

        def do_OPTIONS(self) -> None:  # noqa: N802
            self._handle("OPTIONS")

    return StudioHandler


def create_server(
    host: str = "127.0.0.1",
    port: int = 8080,
    *,
    store_path: str | None = None,
    presets_path: str | None = None,
) -> ThreadingHTTPServer:
    """Create and return a configured ``ThreadingHTTPServer`` instance."""
    router = create_router(store_path=store_path, presets_path=presets_path)
    handler_cls = make_request_handler(router)
    return ThreadingHTTPServer((host, port), handler_cls)


def run_cli(args: argparse.Namespace) -> int:
    """Execute CLI subcommands cleanly without starting an HTTP server."""
    cmd = args.cli
    if cmd == "status":
        payload = {
            "ok": True,
            "custom": get_stats(),
            "base": extract_base_config_from_js(),
        }
        # Avoid dumping massive overlay arrays in status summary
        payload["base"] = {
            "captions_count": payload["base"].get("base_caption_count", 0),
            "filters_count": payload["base"].get("base_filter_count", 0),
            "frames_count": payload["base"].get("base_frame_count", 0),
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0

    opts: dict[str, Any] = {
        "base_url": args.base_url,
        "gold_date": args.gold_date,
        "popup_image": args.popup_image,
        "vip_caption": args.vip_caption,
        "doh_url": getattr(args, "doh_url", ""),
    }
    opts = {k: v for k, v in opts.items() if v}
    if getattr(args, "no_adblock", False):
        opts["adblock"] = False
    if getattr(args, "no_youtube", False):
        opts["youtube_adblock"] = False
    if getattr(args, "no_spotify", False):
        opts["spotify_adblock"] = False

    if cmd == "build-script":
        res = build_remote_config_script(opts)
        if args.out:
            Path(args.out).write_text(res["script"], encoding="utf-8", newline="\n")
            print(json.dumps({"ok": True, "dom_free": res["dom_free"], "out": args.out, "stats": res["stats"]}, ensure_ascii=False))
        else:
            print(res["script"])
        return 0

    if cmd in {"export-sgmodule", "export-loon", "export-conf"}:
        generators = {
            "export-sgmodule": generate_sgmodule,
            "export-loon": generate_loon_module,
            "export-conf": generate_conf,
        }
        output = generators[cmd](opts)
        if args.out:
            Path(args.out).write_text(output, encoding="utf-8", newline="\n")
            print(json.dumps({"ok": True, "out": args.out}, ensure_ascii=False))
        else:
            print(output)
        return 0

    if cmd == "add-caption":
        bg = [c.strip() for c in (args.bg or "#F58529,#DD2A7B").split(",") if c.strip()]
        cap = create_caption(
            text=args.text or "Locket Gold Custom",
            text_color=args.text_color or "#FFFFFF",
            background_colors=bg,
            icon_emoji=args.emoji or "✨",
        )
        print(json.dumps({"ok": True, "caption": cap}, ensure_ascii=False, indent=2))
        return 0

    if cmd == "add-filter":
        flt = create_filter(
            name=args.name or "PhotoBooth Dream",
            kind=args.kind or "camera",
            category=args.category or "photobooth",
            color_tint=args.tint or "#FFD166",
            url=args.url or "",
        )
        print(json.dumps({"ok": True, "filter": flt}, ensure_ascii=False, indent=2))
        return 0

    print(json.dumps({"ok": False, "error": f"Unknown --cli command: {cmd}"}), file=sys.stderr)
    return 1


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="Locket Custom Studio Server & CLI")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8080, help="HTTP port (default: 8080)")
    parser.add_argument(
        "--cli",
        choices=[
            "status",
            "build-script",
            "export-sgmodule",
            "export-loon",
            "export-conf",
            "add-caption",
            "add-filter",
        ],
        help="Run a one-shot CLI command instead of starting HTTP server",
    )
    parser.add_argument("--base-url", default="", help="Base URL for modules")
    parser.add_argument("--gold-date", default="", help="Gold since date (e.g. 2006-01-26)")
    parser.add_argument("--popup-image", default="", help="Popup image URL")
    parser.add_argument("--vip-caption", default="", help="VIP caption text")
    parser.add_argument("--doh-url", default="", help="DoH server URL for .sgmodule and .conf")
    parser.add_argument("--no-adblock", action="store_true", help="Disable extra adblock rules in proxy exports")
    parser.add_argument("--no-youtube", action="store_true", help="Disable YouTube AdBlock rules and script hooks in proxy exports")
    parser.add_argument("--no-spotify", action="store_true", help="Disable Spotify AdBlock rules and script hooks in proxy exports")
    parser.add_argument("--out", default="", help="Optional output file path")
    parser.add_argument("--text", default="", help="Caption text for --cli add-caption")
    parser.add_argument("--text-color", default="#FFFFFF", help="Caption text HEX color")
    parser.add_argument("--bg", default="#F58529,#DD2A7B", help="Comma-separated gradient HEX colors")
    parser.add_argument("--emoji", default="✨", help="Caption emoji icon")
    parser.add_argument("--name", default="", help="Filter/frame name for --cli add-filter")
    parser.add_argument("--kind", default="camera", help="camera or frame")
    parser.add_argument("--category", default="photobooth", help="photobooth or color")
    parser.add_argument("--tint", default="#FFD166", help="Filter tint HEX color")
    parser.add_argument("--url", default="", help="Widget frame PNG URL")

    args = parser.parse_args()
    if args.cli:
        return run_cli(args)

    server = create_server(host=args.host, port=args.port)
    print(f"Locket Custom Studio running at http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
