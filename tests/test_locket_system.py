"""Comprehensive Unit & Integration Tests for Locket Custom Studio."""

from __future__ import annotations

import json
import plistlib
import re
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
from services.module_exporter import (
    ADBLOCK_DOMAINS,
    DEFAULT_DOH_URL,
    DNS_ADBLOCK_MATCH_DOMAINS,
    generate_conf,
    generate_loon_module,
    generate_mobileconfig,
    generate_sgmodule,
)

ROOT_DIR = Path(__file__).resolve().parent.parent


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
    """Module 3 tests: .sgmodule, .module (Loon), .conf, .mobileconfig, and rc-backup."""

    @staticmethod
    def _split_sections(content: str) -> dict[str, str]:
        sections: dict[str, list[str]] = {}
        current = "__header__"
        sections[current] = []
        for line in content.splitlines():
            stripped = line.strip()
            if stripped.startswith("[") and stripped.endswith("]"):
                current = stripped
                sections.setdefault(current, [])
            else:
                sections[current].append(line)
        return {k: "\n".join(v) for k, v in sections.items()}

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
        self.assertNotIn("DOMAIN,api.locketcamera.com,REJECT", sg)
        self.assertIn("/api/rewrite-script?download=1", sg)

        loon = generate_loon_module(params)
        self.assertIn("[Script]", loon)
        self.assertIn("http-response", loon)
        self.assertIn("[MITM]", loon)

        conf = generate_conf(params)
        self.assertIn("[General]", conf)
        self.assertIn("[Script]", conf)
        self.assertIn("[MITM]", conf)
        self.assertIn("enable = true", conf)
        self.assertIn("hostname = %APPEND%", conf)
        self.assertIn(f"doh-server = {DEFAULT_DOH_URL}", conf)

    def test_rc_backup_coverage_across_all_proxy_formats(self) -> None:
        outputs = {
            "sgmodule": (generate_sgmodule(), "[Header Rewrite]"),
            "module": (generate_loon_module(), "[Rewrite]"),
            "conf": (generate_conf(), "[Header Rewrite]"),
        }
        rc_pattern_re = re.compile(r"rc-backup\\?\.com")
        for fmt, (content, rewrite_section) in outputs.items():
            sections = self._split_sections(content)
            self.assertIn("rc-backup.com", sections["[MITM]"], f"{fmt} missing rc-backup.com in [MITM]")
            self.assertIn("*.rc-backup.com", sections["[MITM]"], f"{fmt} missing *.rc-backup.com in [MITM]")
            self.assertIn(
                "AND,((DOMAIN-SUFFIX,rc-backup.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT",
                sections["[Rule]"],
                f"{fmt} missing UDP 443 rule for rc-backup.com",
            )
            self.assertRegex(sections[rewrite_section], rc_pattern_re, f"{fmt} missing rc-backup in {rewrite_section}")
            self.assertRegex(sections["[Script]"], rc_pattern_re, f"{fmt} missing rc-backup in [Script]")

    def test_adblock_domains_safe_list_and_toggle(self) -> None:
        self.assertEqual(len(ADBLOCK_DOMAINS), 37)
        self.assertEqual(len(DNS_ADBLOCK_MATCH_DOMAINS), 41)

        protected_domains = (
            "api.locketcamera.com",
            "spotify.com",
            "googlevideo.com",
            "youtubei.googleapis.com",
        )
        for safe_domain in protected_domains:
            self.assertNotIn(safe_domain, ADBLOCK_DOMAINS)
            self.assertNotIn(safe_domain, DNS_ADBLOCK_MATCH_DOMAINS)

        for name, fn in (
            ("sgmodule", generate_sgmodule),
            ("module", generate_loon_module),
            ("conf", generate_conf),
        ):
            enabled_txt = fn({"adblock": True})
            disabled_txt = fn({"adblock": False})
            enabled_rules = [ln for ln in self._split_sections(enabled_txt)["[Rule]"].splitlines() if ln.strip()]
            disabled_rules = [ln for ln in self._split_sections(disabled_txt)["[Rule]"].splitlines() if ln.strip()]
            self.assertEqual(len(enabled_rules) - len(disabled_rules), 37, f"{name} adblock toggle rule delta != 37")

            for ad_domain in ADBLOCK_DOMAINS:
                expected_rule = f"DOMAIN-SUFFIX,{ad_domain},REJECT"
                self.assertIn(expected_rule, enabled_rules, f"{name} missing adblock rule for {ad_domain}")
                self.assertNotIn(expected_rule, disabled_rules, f"{name} leaked adblock rule when disabled: {ad_domain}")

            for safe_domain in protected_domains:
                self.assertNotIn(f"DOMAIN,{safe_domain},REJECT", enabled_txt)
                self.assertNotIn(f"DOMAIN-SUFFIX,{safe_domain},REJECT", enabled_txt)

    def test_generate_mobileconfig_plist_validation_and_escaping(self) -> None:
        mc_xml = generate_mobileconfig()

        plist = plistlib.loads(mc_xml.encode("utf-8"))
        self.assertEqual(plist["PayloadType"], "Configuration")
        self.assertEqual(len(plist["PayloadContent"]), 1)

        payload = plist["PayloadContent"][0]
        self.assertEqual(payload["PayloadType"], "com.apple.dnsSettings.managed")
        self.assertEqual(
            set(payload.keys()),
            {
                "DNSSettings",
                "OnDemandRules",
                "PayloadDescription",
                "PayloadDisplayName",
                "PayloadIdentifier",
                "PayloadType",
                "PayloadUUID",
                "PayloadVersion",
            },
        )

        dns = payload["DNSSettings"]
        self.assertEqual(dns["DNSProtocol"], "HTTPS")
        self.assertEqual(dns["ServerURL"], DEFAULT_DOH_URL)
        self.assertEqual(len(dns["SupplementalMatchDomains"]), 41)
        self.assertEqual(dns["SupplementalMatchDomains"], list(DNS_ADBLOCK_MATCH_DOMAINS))
        self.assertEqual(payload["OnDemandRules"], [{"Action": "Connect"}])

        # Invalid or non-HTTPS doh_url must safely fall back to DEFAULT_DOH_URL
        for bad_doh in ("http://evil", "ftp://invalid.example", "https://dns.example/q\nInjected"):
            fallback_plist = plistlib.loads(generate_mobileconfig({"doh_url": bad_doh}).encode("utf-8"))
            self.assertEqual(fallback_plist["PayloadContent"][0]["DNSSettings"]["ServerURL"], DEFAULT_DOH_URL)

        # XML escaping when doh_url contains '&'
        amp_url = "https://dns.adguard-dns.com/dns-query?mode=strict&tag=dth206"
        escaped_xml = generate_mobileconfig({"doh_url": amp_url})
        self.assertIn("&amp;", escaped_xml)
        escaped_plist = plistlib.loads(escaped_xml.encode("utf-8"))
        self.assertEqual(escaped_plist["PayloadContent"][0]["DNSSettings"]["ServerURL"], amp_url)

    def test_disk_artifacts_match_exporter_output_with_lf(self) -> None:
        expected_files = (
            ("dth.sgmodule", generate_sgmodule()),
            ("dth.module", generate_loon_module()),
            ("dth.conf", generate_conf()),
            ("dth_dns.mobileconfig", generate_mobileconfig()),
        )
        for filename, expected_text in expected_files:
            path = ROOT_DIR / filename
            self.assertTrue(path.exists(), f"Missing generated artifact on disk: {filename}")
            raw_bytes = path.read_bytes()
            self.assertNotIn(b"\r\n", raw_bytes, f"{filename} must use LF line endings")
            disk_text = raw_bytes.decode("utf-8").replace("\r\n", "\n")
            self.assertEqual(disk_text, expected_text.replace("\r\n", "\n"), f"{filename} out of sync with module_exporter")

        mc_disk = plistlib.loads((ROOT_DIR / "dth_dns.mobileconfig").read_bytes())
        self.assertEqual(len(mc_disk["PayloadContent"]), 1)
        self.assertEqual(mc_disk["PayloadContent"][0]["PayloadType"], "com.apple.dnsSettings.managed")
        self.assertEqual(mc_disk["PayloadContent"][0]["DNSSettings"]["ServerURL"], DEFAULT_DOH_URL)

    def test_dth_locket_rc_runtime_handles_rc_backup_url(self) -> None:
        rc_js = ROOT_DIR / "dth_locket_rc.js"
        self.assertTrue(rc_js.exists())
        node_exe = shutil.which("node")
        if not node_exe:
            self.skipTest("node is not available on PATH")

        chk = subprocess.run([node_exe, "--check", str(rc_js)], capture_output=True, text=True)
        self.assertEqual(chk.returncode, 0, chk.stderr)

        script_src = rc_js.read_text(encoding="utf-8")
        runner = (
            "let out = null;\n"
            "globalThis.$request = { url: 'https://api.rc-backup.com/v1/subscribers/test_uid' };\n"
            "globalThis.$response = { status: 200, headers: { ETag: '\"old\"', 'Content-Length': '2' }, body: '{}' };\n"
            "globalThis.$done = (val) => { out = val; };\n"
            + script_src
            + "\nconst body = JSON.parse(out.body);\n"
            "console.log(JSON.stringify({ headers: out.headers, subscriber: body.subscriber }));\n"
        )
        with tempfile.NamedTemporaryFile("w", suffix=".runner.js", delete=False, encoding="utf-8") as rtmp:
            rtmp.write(runner)
            runner_path = Path(rtmp.name)
        try:
            proc = subprocess.run([node_exe, str(runner_path)], capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            result = json.loads(proc.stdout.strip())
            self.assertNotIn("ETag", result["headers"])
            self.assertNotIn("Content-Length", result["headers"])
            sub = result["subscriber"]
            self.assertEqual(sub["original_app_user_id"], "test_uid")
            self.assertEqual(sub["first_seen"], "2006-01-26T00:00:00Z")
            gold = sub["entitlements"]["Gold"]
            self.assertEqual(gold["expires_date"], "2099-12-31T23:59:59Z")
            self.assertEqual(gold["ownership_type"], "PURCHASED")
            self.assertEqual(gold["product_identifier"], "locket_2400_1y")
            self.assertEqual(sub["subscriptions"]["locket_2400_1y"]["expires_date"], "2099-12-31T23:59:59Z")
        finally:
            runner_path.unlink(missing_ok=True)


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

    def _req_full(self, path: str, method: str = "GET", payload: dict | None = None) -> tuple[int, dict[str, str], bytes]:
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {"Content-Type": "application/json"} if payload is not None else {}
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                return resp.status, resp_headers, resp.read()
        except urllib.error.HTTPError as err:
            err_headers = {k.lower(): v for k, v in err.headers.items()}
            return err.code, err_headers, err.read()

    def _req(self, path: str, method: str = "GET", payload: dict | None = None) -> tuple[int, str]:
        status, _, raw = self._req_full(path, method=method, payload=payload)
        return status, raw.decode("utf-8")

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
        self.assertIn("mobileconfig", apply_data["files"])
        mc_out_path = Path(apply_data["files"]["mobileconfig"])
        self.assertTrue(mc_out_path.exists())
        self.assertEqual(mc_out_path.name, "dth_custom.mobileconfig")
        mc_out_plist = plistlib.loads(mc_out_path.read_bytes())
        self.assertEqual(len(mc_out_plist["PayloadContent"]), 1)
        self.assertEqual(mc_out_plist["PayloadContent"][0]["PayloadType"], "com.apple.dnsSettings.managed")

        # 6. Delete cleanup
        code, _ = self._req(f"/api/captions/{oid}", method="DELETE")
        self.assertEqual(code, 200)
        code, _ = self._req(f"/api/filters/{fid}", method="DELETE")
        self.assertEqual(code, 200)

    def test_mobileconfig_download_route_and_custom_apply(self) -> None:
        status, headers, raw_body = self._req_full("/api/export/mobileconfig?download=1")
        self.assertEqual(status, 200)
        self.assertIn("application/x-apple-aspen-config", headers.get("content-type", ""))
        self.assertIn("dth_dns.mobileconfig", headers.get("content-disposition", ""))

        plist = plistlib.loads(raw_body)
        self.assertEqual(len(plist["PayloadContent"]), 1)
        payload = plist["PayloadContent"][0]
        self.assertEqual(payload["PayloadType"], "com.apple.dnsSettings.managed")
        self.assertEqual(payload["DNSSettings"]["DNSProtocol"], "HTTPS")
        self.assertEqual(payload["DNSSettings"]["ServerURL"], DEFAULT_DOH_URL)
        self.assertEqual(len(payload["DNSSettings"]["SupplementalMatchDomains"]), 41)

        custom_doh = "https://cloudflare-dns.com/dns-query"
        code, apply_raw = self._req(
            "/api/apply-to-repo",
            method="POST",
            payload={"gold_date": "2006-01-26", "doh_url": custom_doh, "adblock": False},
        )
        self.assertEqual(code, 200)
        apply_data = json.loads(apply_raw)
        mc_path = Path(apply_data["files"]["mobileconfig"])
        self.assertTrue(mc_path.exists())
        custom_plist = plistlib.loads(mc_path.read_bytes())
        self.assertEqual(custom_plist["PayloadContent"][0]["DNSSettings"]["ServerURL"], custom_doh)
        conf_txt = Path(apply_data["files"]["conf"]).read_text(encoding="utf-8")
        self.assertIn(f"doh-server = {custom_doh}", conf_txt)
        self.assertNotIn("DOMAIN-SUFFIX,googlesyndication.com,REJECT", conf_txt)


if __name__ == "__main__":
    unittest.main()
