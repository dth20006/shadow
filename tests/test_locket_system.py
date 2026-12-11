"""Comprehensive Unit & Integration Tests for Locket Custom Studio."""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from app import make_request_handler
from routes import Router
from routes.config_routes import register_config_routes
from routes.custom_filter import register_custom_filter_routes
from services.config_builder import (
    DOM_FORBIDDEN_PATTERNS,
    build_remote_config_script,
    sanitize_firebase_entries,
    validate_and_strip_dom,
)
from services.filter_manager import (
    create_caption,
    create_filter,
    delete_caption,
    delete_filter,
    get_presets,
    list_captions,
    list_filters,
)
from services.module_exporter import generate_conf, generate_loon_module, generate_sgmodule


class TestConfigBuilder(unittest.TestCase):
    """Module 1 tests: DOM stripping, Firebase string sanitization, dynamic JS generation."""

    def test_validate_and_strip_dom_blocks_all_browser_apis(self) -> None:
        dirty_js = "\n".join(
            [
                'var a = window.location.href;',
                'var b = document.getElementById("root");',
                'localStorage.setItem("k", "v");',
                'sessionStorage.getItem("k");',
                'var xhr = new XMLHttpRequest();',
                'fetch("https://example.com/api");',
                'var el = HTMLElement;',
                'alert("hello");',
                'console.table([1, 2, 3]);',
                'var safe = 42;',
            ]
        )
        res = validate_and_strip_dom(dirty_js)
        self.assertTrue(res["had_dom_violations"])
        self.assertTrue(res["dom_free"])
        for label, pat in DOM_FORBIDDEN_PATTERNS:
            self.assertIsNone(pat.search(res["code"]), f"Forbidden token {label} leaked into cleaned JS")
        self.assertIn("var safe = 42;", res["code"])

        node_exe = shutil.which("node")
        if node_exe:
            with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tmp:
                tmp.write(res["code"])
                tmp_path = Path(tmp.name)
            try:
                proc = subprocess.run([node_exe, "--check", str(tmp_path)], capture_output=True, text=True)
                self.assertEqual(proc.returncode, 0, proc.stderr)
            finally:
                tmp_path.unlink(missing_ok=True)

    def test_sanitize_firebase_entries_enforces_strings_and_protects_json_keys(self) -> None:
        raw = {
            "overlay_items": "enabled",
            "camera_filter_config": {"allows_custom_filters": True, "picker_filters": ["a"]},
            "feature_gates": "true",
            "widget_frames": [{"id": "f1"}],
            "feature_discovery_popup_config": {"title": "Gold"},
            "photobooth_enabled": True,
            "ai_quota": 999999,
        }
        cleaned = sanitize_firebase_entries(raw)
        for k, v in cleaned.items():
            self.assertIsInstance(v, str, f"Entry {k} must be str")

        self.assertEqual(json.loads(cleaned["overlay_items"]), [])
        self.assertEqual(json.loads(cleaned["camera_filter_config"])["picker_filters"], ["a"])
        self.assertEqual(json.loads(cleaned["feature_gates"]), {})
        self.assertEqual(json.loads(cleaned["widget_frames"]), [{"id": "f1"}])
        self.assertEqual(json.loads(cleaned["feature_discovery_popup_config"])["title"], "Gold")
        self.assertEqual(cleaned["photobooth_enabled"], "true")
        self.assertEqual(cleaned["ai_quota"], "999999")

    def test_build_remote_config_script_syntax_and_runtime(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = Path(tmpdir) / "store.json"
            create_caption(
                text="Test GenZ Custom",
                text_color="#FFFFFF",
                background_colors=["#112233", "#445566"],
                icon_emoji="🔥",
                store_path=store,
            )
            create_filter(
                name="Retro Booth",
                kind="camera",
                category="photobooth",
                color_tint="#FFD166",
                store_path=store,
            )
            create_filter(
                name="KR Pink Frame",
                kind="frame",
                url="https://raw.githubusercontent.com/dth20006/shadow/main/frame_photobooth_kr.png",
                store_path=store,
            )

            built = build_remote_config_script(
                {"gold_date": "2006-01-26", "vip_caption": "locketgold ib ig dth206._"},
                store_path=store,
            )
            script = built["script"]
            self.assertTrue(built["dom_free"])
            self.assertFalse(built["had_dom_violations"])
            self.assertIn("$persistentStore", script)
            self.assertIn("$prefs", script)
            self.assertIn("$done", script)
            self.assertIn("locketgold ib ig dth206._", script)
            self.assertIn("2006-01-26", script)
            self.assertIn("welcome.jpg", script)
            self.assertIn("Test GenZ Custom", script)
            self.assertIn("retro_booth", script)
            self.assertIn("kr_pink_frame", script)

            node_exe = shutil.which("node")
            if node_exe:
                runner = (
                    "let output = null;\n"
                    "globalThis.$request = { url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch' };\n"
                    "globalThis.$response = { headers: {}, body: JSON.stringify({ entries: { existing_flag: 'true' } }) };\n"
                    "globalThis.$persistentStore = { _m: {}, read(k){ return this._m[k] || null; }, write(v,k){ this._m[k]=v; return true; } };\n"
                    "globalThis.$done = (val) => { output = val; };\n"
                    + script
                    + "\nconst parsed = JSON.parse(output.body);\n"
                    "for (const [k, v] of Object.entries(parsed.entries)) {\n"
                    "  if (typeof v !== 'string') throw new Error('Non-string entry: ' + k);\n"
                    "}\n"
                    "const overlays = JSON.parse(parsed.entries.overlay_items);\n"
                    "const filters = JSON.parse(parsed.entries.camera_filter_config);\n"
                    "const frames = JSON.parse(parsed.entries.widget_frames);\n"
                    "const popup = JSON.parse(parsed.entries.feature_discovery_popup_config);\n"
                    "const v2 = JSON.parse(parsed.entries.overlays_v2_config);\n"
                    "if (v2.fetch_from_server !== false) throw new Error('Expected fetch_from_server=false');\n"
                    "if (parsed.entries.overlay_navigator_enabled !== 'true') throw new Error('Expected overlay_navigator_enabled=true');\n"
                    "console.log(JSON.stringify({ overlaySections: overlays.length, pickerCount: filters.picker_filters.length, frameCount: frames.length, slides: popup.feature_set.length }));\n"
                )
                with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tmp:
                    tmp.write(script)
                    js_file = Path(tmp.name)
                with tempfile.NamedTemporaryFile("w", suffix=".runner.js", delete=False, encoding="utf-8") as rtmp:
                    rtmp.write(runner)
                    runner_file = Path(rtmp.name)
                try:
                    chk = subprocess.run([node_exe, "--check", str(js_file)], capture_output=True, text=True)
                    self.assertEqual(chk.returncode, 0, chk.stderr)
                    run = subprocess.run([node_exe, str(runner_file)], capture_output=True, text=True, encoding="utf-8")
                    self.assertEqual(run.returncode, 0, run.stderr)
                    summary = json.loads(run.stdout.strip())
                    self.assertGreaterEqual(summary["overlaySections"], 2)
                    self.assertGreaterEqual(summary["slides"], 2)
                    self.assertIn("retro_booth", built["script"])
                    self.assertGreaterEqual(summary["frameCount"], 1)
                finally:
                    js_file.unlink(missing_ok=True)
                    runner_file.unlink(missing_ok=True)

    def test_dth_unlocked_restores_captions_when_server_forces_fetch_from_server(self) -> None:
        node_exe = shutil.which("node")
        if not node_exe:
            self.skipTest("node executable not found")
        script_path = Path(__file__).resolve().parent.parent / "dth_unlocked.js"
        script = script_path.read_text(encoding="utf-8")
        server_payload = {
            "state": "UPDATE",
            "entries": {
                "overlays_v2_config": json.dumps({"fetch_from_server": True, "suggestions_enabled": False}),
                "overlays_config": json.dumps({"legacy_captions_enabled": False, "send_enabled": False, "view_enabled": False}),
                "overlay_holiday_captions": "[]",
                "overlay_items": json.dumps(
                    [
                        {
                            "section": "Featured",
                            "items": [
                                {"overlay_id": "caption:standard", "source": "local", "caption": {"type": "standard"}},
                                {
                                    "overlay_id": "caption:server_only_new",
                                    "source": "remote",
                                    "caption": {"type": "static_content", "text": "Server New", "text_color": "#FFFFFF"},
                                },
                            ],
                        }
                    ]
                ),
            },
        }
        runner = (
            "let output = null;\n"
            "globalThis.$request = { url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch', headers: { 'User-Agent': 'Locket/2.1.0' } };\n"
            f"globalThis.$response = {{ status: 200, headers: {{}}, body: {json.dumps(json.dumps(server_payload))} }};\n"
            "globalThis.$done = (val) => { output = val; };\n"
            + script
            + "\nconsole.log(output.body);\n"
        )
        with tempfile.NamedTemporaryFile("w", suffix=".runner.js", delete=False, encoding="utf-8") as rtmp:
            rtmp.write(runner)
            runner_file = Path(rtmp.name)
        try:
            run = subprocess.run([node_exe, str(runner_file)], capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(run.returncode, 0, run.stderr)
            body_bytes = len(run.stdout.strip().encode("utf-8"))
            self.assertLess(body_bytes, 450000)

            parsed = json.loads(run.stdout.strip())
            entries = parsed["entries"]

            v2 = json.loads(entries["overlays_v2_config"])
            self.assertIs(v2["fetch_from_server"], False)
            self.assertIs(v2["suggestions_enabled"], True)

            oc = json.loads(entries["overlays_config"])
            self.assertIs(oc["legacy_captions_enabled"], True)
            self.assertIs(oc["send_enabled"], True)
            self.assertIs(oc["view_enabled"], True)

            sections = json.loads(entries["overlay_items"])
            self.assertIn("DTH206", sections[0]["section"])
            self.assertIn("VIP", sections[0]["section"])
            self.assertEqual(sections[1]["section"], "🌸 General")
            self.assertEqual(len(sections[1]["items"]), 10)
            total_items = sum(len(s.get("items", [])) for s in sections)
            self.assertGreaterEqual(total_items, 354)
            self.assertEqual(sections[-1]["section"], "Featured")
            self.assertEqual(sections[-1]["items"][0]["overlay_id"], "caption:server_only_new")

            holiday = json.loads(entries["overlay_holiday_captions"])
            self.assertEqual(len(holiday), 8)
            self.assertEqual(sum(len(s.get("items", [])) for s in holiday), 52)
        finally:
            runner_file.unlink(missing_ok=True)


class TestFilterManager(unittest.TestCase):
    """Module 2 tests: CRUD for captions, camera filters, widget frames, and presets."""

    def test_caption_and_filter_crud_and_validation(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = Path(tmpdir) / "custom_store.json"
            presets_file = Path(tmpdir) / "reference_presets.json"
            presets_file.write_text(json.dumps({"captions": [{"text": "Preset 1"}]}), encoding="utf-8")

            with self.assertRaises(ValueError):
                create_caption("Bad hex", text_color="NOT_HEX", store_path=store)

            cap = create_caption(
                text="Slay quá trời",
                text_color="#ffffff",
                background_colors=["#ff0080", "#7928ca"],
                icon_emoji="💅",
                store_path=store,
            )
            self.assertEqual(cap["source"], "remote")
            self.assertTrue(cap["overlay_id"].startswith("caption:"))
            self.assertEqual(cap["caption"]["type"], "static_content")
            self.assertEqual(cap["caption"]["text_color"], "#FFFFFF")
            self.assertEqual(cap["caption"]["background"]["colors"], ["#FF0080", "#7928CA"])
            self.assertEqual(cap["caption"]["icon"], {"type": "emoji", "data": "💅"})
            self.assertEqual(len(list_captions(store_path=store)), 1)

            cam = create_filter(
                name="Soft Peach",
                kind="camera",
                category="color",
                color_tint="#ffab91",
                contrast=1.1,
                saturation=1.25,
                warmth=0.2,
                store_path=store,
            )
            self.assertEqual(cam["kind"], "camera")
            self.assertEqual(cam["category"], "color")
            self.assertEqual(cam["color_tint"], "#FFAB91")
            # Validate makePhotoboothFilter fields (vncr29/Locket-Custom schema)
            for req_key in ("uid", "id", "name", "category", "style", "type", "filterType", "overlay", "colors", "captureButtonColors", "icon"):
                self.assertIn(req_key, cam)
            self.assertEqual(cam["style"], "cutout")
            self.assertEqual(cam["type"], "normal")
            self.assertTrue(cam["overlay"])

            frm = create_filter(
                name="Gold Retro Frame",
                kind="frame",
                url="https://example.com/frame.png",
                placement="below",
                scale=100,
                store_path=store,
            )
            self.assertEqual(frm["kind"], "frame")
            self.assertEqual(frm["uid"], frm["id"])
            self.assertEqual(frm["frame_url"], "https://example.com/frame.png")
            self.assertEqual(frm["imageUrl"], "https://example.com/frame.png")
            self.assertEqual(len(list_filters(store_path=store)), 2)

            presets = get_presets(presets_path=presets_file)
            self.assertTrue(presets["available"])
            self.assertEqual(presets["presets"]["captions"][0]["text"], "Preset 1")

            self.assertTrue(delete_caption(cap["overlay_id"], store_path=store))
            self.assertEqual(len(list_captions(store_path=store)), 0)
            self.assertTrue(delete_filter(cam["id"], store_path=store))
            self.assertTrue(delete_filter(frm["id"], store_path=store))
            self.assertEqual(len(list_filters(store_path=store)), 0)


class TestModuleExporter(unittest.TestCase):
    """Module 3 tests: .sgmodule, .module (Loon), and .conf generation."""

    def test_exporters_format_and_no_locket_api_block(self) -> None:
        params = {
            "base_url": "http://192.168.1.10:8080",
            "gold_date": "2006-01-26",
            "vip_caption": "locketgold ib ig dth206._",
        }
        sg = generate_sgmodule(params)
        self.assertIn("[General]", sg)
        self.assertIn("[Script]", sg)
        self.assertIn("type=http-response", sg)
        self.assertIn("requires-body=true, max-size=-1, timeout=15", sg)
        self.assertIn("[MITM]", sg)
        self.assertIn("hostname = %APPEND%", sg)
        self.assertIn("(?::\\d+)?", sg)
        self.assertNotIn("DOMAIN,api.locketcamera.com,REJECT", sg)
        self.assertIn("/api/rewrite-script?download=1", sg)

        loon = generate_loon_module(params)
        self.assertIn("[Script]", loon)
        self.assertIn("http-response", loon)
        self.assertIn("max-size=-1", loon)
        self.assertIn("[MITM]", loon)
        self.assertIn("hostname = %APPEND%", loon)

        conf = generate_conf(params)
        self.assertIn("[General]", conf)
        self.assertIn("[Script]", conf)
        self.assertIn("[MITM]", conf)
        self.assertIn("enable = true", conf)
        self.assertIn("hostname = %APPEND%", conf)


class TestHttpRoutes(unittest.TestCase):
    """Integration tests against real ThreadingHTTPServer routes."""

    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        tmp = Path(self._tmpdir.name)
        self.store_path = tmp / "custom_store.json"
        self.presets_path = tmp / "reference_presets.json"
        self.exports_dir = tmp / "exports"
        self.presets_path.write_text(
            json.dumps(
                {
                    "camera_filter_presets": {"color_lut_filters_vncr29": {"items": [{"id": "co_dien", "name": "Cổ Điển", "tintColor": "#8B5E3C"}]}},
                    "caption_presets": {"sample_sections": [{"section": "Mood", "items": [{"overlay_id": "caption:demo", "caption": {"type": "static_content", "text": "Demo Preset", "text_color": "#FFFFFF", "background": {"colors": ["#111111", "#222222"]}}}]}]},
                    "photobooth_presets": {"canvas_frames_1080": {"frames": []}},
                    "feature_gates_presets": {"safe_entries_flags": {}},
                }
            ),
            encoding="utf-8",
        )

        router = Router()
        register_custom_filter_routes(router, store_path=self.store_path, presets_path=self.presets_path)
        register_config_routes(router, store_path=self.store_path, exports_dir=self.exports_dir)
        handler_cls = make_request_handler(router)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self._tmpdir.cleanup()

    def _req(self, path: str, method: str = "GET", payload: dict | None = None) -> tuple[int, str]:
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {"Content-Type": "application/json"} if payload is not None else {}
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, resp.read().decode("utf-8")
        except urllib.error.HTTPError as err:
            return err.code, err.read().decode("utf-8")

    def test_full_api_workflow(self) -> None:
        # 1. HTML UI root
        code, html = self._req("/")
        self.assertEqual(code, 200)
        self.assertIn("Locket Custom Studio", html)

        # 2. Status & Presets
        code, status_raw = self._req("/api/status")
        self.assertEqual(code, 200)
        self.assertTrue(json.loads(status_raw)["dom_free_enforced"])

        code, presets_raw = self._req("/api/presets")
        self.assertEqual(code, 200)
        presets_json = json.loads(presets_raw)
        self.assertTrue(presets_json["available"])
        for sec_key in ("camera_filter_presets", "caption_presets", "photobooth_presets", "feature_gates_presets"):
            self.assertIn(sec_key, presets_json)

        # Quick preset import into custom_store
        code, imp_raw = self._req(
            "/api/presets/import",
            method="POST",
            payload={"kind": "filter", "id": "co_dien", "name": "Cổ Điển", "tintColor": "#8B5E3C", "colors": ["#8B5E3C", "#D6B990"]},
        )
        self.assertEqual(code, 201)
        self.assertEqual(json.loads(imp_raw)["item"]["style"], "cutout")

        # Locket filter server compatibility endpoint (anti-422 + :443/ normalization)
        code, gf_raw = self._req(
            "/generateFilteredImage",
            method="POST",
            payload={"data": {"filter_id": "co_dien", "image_url": "https://cdn.locketcamera.com:443/photos/sample.jpg"}},
        )
        self.assertEqual(code, 200)
        gf_json = json.loads(gf_raw)
        self.assertEqual(gf_json["result"]["status"], 200)
        expected_norm = "https://cdn.locketcamera.com/photos/sample.jpg"
        for field in ("filtered_image_url", "filteredImageUrl", "image_url", "imageUrl", "output_url", "outputUrl"):
            self.assertEqual(gf_json["result"][field], expected_norm)

        # 3. Caption CRUD
        code, cap_raw = self._req(
            "/api/captions",
            method="POST",
            payload={
                "text": "API Caption Test",
                "text_color": "#FFFFFF",
                "background_colors": ["#FF512F", "#DD2476"],
                "icon_emoji": "🚀",
            },
        )
        self.assertEqual(code, 201)
        oid = json.loads(cap_raw)["caption"]["overlay_id"]

        code, list_raw = self._req("/api/captions")
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(list_raw)["count"], 1)

        # 4. Filter CRUD
        code, flt_raw = self._req(
            "/api/filters",
            method="POST",
            payload={"kind": "camera", "name": "Studio Glow", "category": "photobooth", "color_tint": "#FFE082"},
        )
        self.assertEqual(code, 201)
        fid = json.loads(flt_raw)["filter"]["id"]

        # 5. Rewrite script + download + exports + apply-to-repo
        code, rc_raw = self._req("/api/rewrite-script", method="POST", payload={"gold_date": "2006-01-26"})
        self.assertEqual(code, 200)
        rc_data = json.loads(rc_raw)
        self.assertTrue(rc_data["dom_free"])
        self.assertIn("API Caption Test", rc_data["script"])

        code, dl_js = self._req("/api/rewrite-script?download=1")
        self.assertEqual(code, 200)
        self.assertIn("Locket Custom Studio", dl_js)

        for ep, expected in (
            ("/api/export/sgmodule", "[General]"),
            ("/api/export/loon", "[Script]"),
            ("/api/export/conf", "enable = true"),
        ):
            code, txt = self._req(ep)
            self.assertEqual(code, 200)
            self.assertIn(expected, txt)

        code, apply_raw = self._req("/api/apply-to-repo", method="POST", payload={"gold_date": "2006-01-26"})
        self.assertEqual(code, 200)
        apply_data = json.loads(apply_raw)
        self.assertTrue(apply_data["dom_free"])
        self.assertTrue(Path(apply_data["files"]["js"]).exists())

        # 6. Delete cleanup
        code, _ = self._req(f"/api/captions/{oid}", method="DELETE")
        self.assertEqual(code, 200)
        code, _ = self._req(f"/api/filters/{fid}", method="DELETE")
        self.assertEqual(code, 200)


if __name__ == "__main__":
    unittest.main()
