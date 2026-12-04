"""Lightweight Standard-Library HTTP Router for Locket Custom Studio."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Callable
from urllib.parse import parse_qs, unquote, urlparse


@dataclass
class HttpRequest:
    method: str
    path: str
    query: dict[str, str] = field(default_factory=dict)
    body: dict[str, Any] = field(default_factory=dict)
    raw_body: bytes = b""
    headers: dict[str, str] = field(default_factory=dict)


@dataclass
class HttpResponse:
    status: int = 200
    body: bytes | str = b""
    content_type: str = "application/json; charset=utf-8"
    headers: dict[str, str] = field(default_factory=dict)

    def to_bytes(self) -> bytes:
        if isinstance(self.body, bytes):
            return self.body
        return self.body.encode("utf-8")


def json_response(data: Any, status: int = 200, headers: dict[str, str] | None = None) -> HttpResponse:
    return HttpResponse(
        status=status,
        body=json.dumps(data, ensure_ascii=False, indent=2),
        content_type="application/json; charset=utf-8",
        headers=headers or {},
    )


def text_response(
    content: str,
    *,
    status: int = 200,
    content_type: str = "text/plain; charset=utf-8",
    filename: str | None = None,
) -> HttpResponse:
    hdrs: dict[str, str] = {}
    if filename:
        hdrs["Content-Disposition"] = f'attachment; filename="{filename}"'
    return HttpResponse(status=status, body=content, content_type=content_type, headers=hdrs)


class Router:
    """Simple regex-backed route dispatcher for Python http.server."""

    def __init__(self) -> None:
        self._routes: list[tuple[str, re.Pattern[str], Callable[..., HttpResponse]]] = []

    def add(self, method: str, pattern: str, handler: Callable[..., HttpResponse]) -> None:
        regex_str = "^" + re.sub(r"<([a-zA-Z_][a-zA-Z0-9_]*)>", r"(?P<\1>[^/]+)", pattern) + "$"
        self._routes.append((method.upper(), re.compile(regex_str), handler))

    def dispatch(self, method: str, full_path: str, raw_body: bytes = b"", headers: dict[str, str] | None = None) -> HttpResponse | None:
        parsed = urlparse(full_path)
        path = parsed.path or "/"
        flat_query = {k: v[-1] for k, v in parse_qs(parsed.query, keep_blank_values=True).items() if v}

        parsed_body: dict[str, Any] = {}
        if raw_body:
            try:
                decoded = json.loads(raw_body.decode("utf-8"))
                if isinstance(decoded, dict):
                    parsed_body = decoded
            except (UnicodeDecodeError, json.JSONDecodeError):
                parsed_body = {}

        req = HttpRequest(
            method=method.upper(),
            path=path,
            query=flat_query,
            body=parsed_body,
            raw_body=raw_body,
            headers=headers or {},
        )

        for route_method, regex, handler in self._routes:
            if route_method != req.method:
                continue
            match = regex.match(path)
            if match:
                kwargs = {k: unquote(v) for k, v in match.groupdict().items()}
                return handler(req, **kwargs)
        return None


def create_router(*, store_path: str | None = None, presets_path: str | None = None) -> Router:
    """Create and populate the unified application router."""
    from routes.config_routes import register_config_routes
    from routes.custom_filter import register_custom_filter_routes

    router = Router()
    register_custom_filter_routes(router, store_path=store_path, presets_path=presets_path)
    register_config_routes(router, store_path=store_path)
    return router
