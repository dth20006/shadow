"""Comprehensive Unit & Integration Tests for Locket Custom Studio."""

from __future__ import annotations

import json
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
    SPOTIFY_AD_DOMAINS,
    SPOTIFY_AD_REWRITE_PATTERN,
    SPOTIFY_MITM_HOSTS,
    SPOTIFY_SCRIPT_PATTERN,
    YOUTUBE_AD_BREAK_PATTERN,
    YOUTUBE_MITM_HOSTS,
    YOUTUBE_PATTERN,
    generate_conf,
    generate_loon_module,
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
    """Module 3 tests: .sgmodule, .module (Loon), .conf, YouTube/Spotify AdBlock, and rc-backup."""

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

    def _run_node_suite(self, script_path: Path, runner_tail: str) -> dict:
        self.assertTrue(script_path.exists(), f"Missing script: {script_path.name}")
        node_exe = shutil.which("node")
        if not node_exe:
            self.skipTest("node is not available on PATH")

        chk = subprocess.run([node_exe, "--check", str(script_path)], capture_output=True, text=True)
        self.assertEqual(chk.returncode, 0, chk.stderr)

        runner_code = (
            "const fs = require('fs');\n"
            "const vm = require('vm');\n"
            "const assert = require('assert');\n"
            f"const SCRIPT_SRC = fs.readFileSync({json.dumps(str(script_path))}, 'utf8');\n"
            "function invokeProxy(reqObj, respObj) {\n"
            "  let out = null;\n"
            "  delete globalThis.$request;\n"
            "  delete globalThis.$response;\n"
            "  delete globalThis.$done;\n"
            "  globalThis.$request = reqObj;\n"
            "  if (respObj !== undefined) globalThis.$response = respObj;\n"
            "  globalThis.$done = (val) => { out = val; };\n"
            "  vm.runInThisContext(SCRIPT_SRC);\n"
            "  return out;\n"
            "}\n"
            + runner_tail
        )
        with tempfile.NamedTemporaryFile("w", suffix=".runner.js", delete=False, encoding="utf-8") as rtmp:
            rtmp.write(runner_code)
            runner_file = Path(rtmp.name)
        try:
            proc = subprocess.run([node_exe, str(runner_file)], capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(proc.returncode, 0, f"stderr:\n{proc.stderr}\nstdout:\n{proc.stdout}")
            return json.loads(proc.stdout.strip())
        finally:
            runner_file.unlink(missing_ok=True)

    def test_exporters_format_and_no_locket_api_block(self) -> None:
        params = {
            "base_url": "http://192.168.1.10:8080",
            "gold_date": "2006-01-26",
            "vip_caption": "locketgold ib ig dth206._",
        }
        sg = generate_sgmodule(params)
        self.assertIn("[General]", sg)
        self.assertIn(f"doh-server = {DEFAULT_DOH_URL}", sg)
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
        self.assertIn("hostname = %APPEND%", loon)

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
        self.assertEqual(len(SPOTIFY_AD_DOMAINS), 4)
        self.assertEqual(len(YOUTUBE_MITM_HOSTS), 1)
        self.assertEqual(len(SPOTIFY_MITM_HOSTS), 5)

        never_mitm_or_reject = (
            "googlevideo.com",
            "accounts.spotify.com",
            "login5.spotify.com",
            "dealer.spotify.com",
            "scdn.co",
            "akamaized.net",
        )
        for safe_domain in never_mitm_or_reject + ("api.locketcamera.com", "spotify.com", "youtubei.googleapis.com"):
            self.assertNotIn(safe_domain, ADBLOCK_DOMAINS)
            self.assertNotIn(safe_domain, SPOTIFY_AD_DOMAINS)

        for name, fn in (
            ("sgmodule", generate_sgmodule),
            ("module", generate_loon_module),
            ("conf", generate_conf),
        ):
            enabled_txt = fn({"adblock": True})
            disabled_txt = fn({"adblock": False})
            enabled_sections = self._split_sections(enabled_txt)
            disabled_sections = self._split_sections(disabled_txt)

            enabled_rules = [ln for ln in enabled_sections["[Rule]"].splitlines() if ln.strip()]
            disabled_rules = [ln for ln in disabled_sections["[Rule]"].splitlines() if ln.strip()]
            self.assertEqual(len(enabled_rules) - len(disabled_rules), 37, f"{name} adblock toggle rule delta != 37")

            for ad_domain in ADBLOCK_DOMAINS:
                expected_rule = f"DOMAIN-SUFFIX,{ad_domain},REJECT"
                self.assertIn(expected_rule, enabled_rules, f"{name} missing adblock rule for {ad_domain}")
                self.assertNotIn(expected_rule, disabled_rules, f"{name} leaked adblock rule when disabled: {ad_domain}")

            for sp_ad_domain in SPOTIFY_AD_DOMAINS:
                self.assertIn(f"DOMAIN-SUFFIX,{sp_ad_domain},REJECT", enabled_rules, f"{name} missing {sp_ad_domain}")
                self.assertIn(f"DOMAIN-SUFFIX,{sp_ad_domain},REJECT", disabled_rules, f"{name} adblock=False must keep Spotify rules")

            for protected_host in never_mitm_or_reject:
                self.assertNotIn(protected_host, enabled_sections["[MITM]"], f"{name} must NOT MITM {protected_host}")
                self.assertNotIn(protected_host, enabled_sections["[Rule]"], f"{name} must NOT REJECT {protected_host}")
            self.assertNotIn("DOMAIN,api.locketcamera.com,REJECT", enabled_txt)
            self.assertNotIn("DOMAIN-SUFFIX,api.locketcamera.com,REJECT", enabled_txt)

    def test_v112_youtube_spotify_doh_and_independent_toggles(self) -> None:
        exporters = (
            ("sgmodule", generate_sgmodule, "[URL Rewrite]"),
            ("module", generate_loon_module, "[Rewrite]"),
            ("conf", generate_conf, "[URL Rewrite]"),
        )
        for fmt, fn, rewrite_section in exporters:
            full_txt = fn()
            sections = self._split_sections(full_txt)

            if fmt in {"sgmodule", "conf"}:
                self.assertIn(f"doh-server = {DEFAULT_DOH_URL}", sections["[General]"], f"{fmt} missing default DoH")
                for bad_doh in ("http://evil.example", "ftp://invalid", "https://dns.example/q\nInjected"):
                    fallback_txt = fn({"doh_url": bad_doh})
                    self.assertIn(f"doh-server = {DEFAULT_DOH_URL}", fallback_txt)
                custom_doh = "https://cloudflare-dns.com/dns-query"
                self.assertIn(f"doh-server = {custom_doh}", fn({"doh_url": custom_doh}))

            # %APPEND% in [MITM]
            self.assertIn("hostname = %APPEND%", sections["[MITM]"], f"{fmt} missing %APPEND% in [MITM]")

            # YouTube MITM, Rule, URL Rewrite, Script
            self.assertIn("youtubei.googleapis.com", sections["[MITM]"])
            self.assertIn("AND,((DOMAIN,youtubei.googleapis.com),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT", sections["[Rule]"])
            self.assertIn("dth_youtube.js", sections["[Script]"])
            self.assertIn("binary-body-mode=true", sections["[Script]"])
            self.assertIn(YOUTUBE_PATTERN, sections["[Script]"])
            self.assertIn(f"{YOUTUBE_AD_BREAK_PATTERN} - reject-200", sections[rewrite_section])

            # 5 regional spclient hosts + 4 Spotify ad domains + URL Rewrite + Script
            for host in SPOTIFY_MITM_HOSTS:
                self.assertIn(host, sections["[MITM]"], f"{fmt} missing {host} in [MITM]")
                self.assertIn(f"AND,((DOMAIN,{host}),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT", sections["[Rule]"])
            for ad_dom in SPOTIFY_AD_DOMAINS:
                self.assertIn(f"DOMAIN-SUFFIX,{ad_dom},REJECT", sections["[Rule]"])
            self.assertIn("dth_spotify.js", sections["[Script]"])
            self.assertIn(SPOTIFY_SCRIPT_PATTERN, sections["[Script]"])
            self.assertIn(f"{SPOTIFY_AD_REWRITE_PATTERN} - reject-200", sections[rewrite_section])

            # Toggle youtube_adblock=False independently
            no_yt_txt = fn({"youtube_adblock": False})
            no_yt_sec = self._split_sections(no_yt_txt)
            self.assertNotIn("youtubei.googleapis.com", no_yt_sec["[MITM]"])
            self.assertNotIn("youtubei.googleapis.com", no_yt_sec["[Rule]"])
            self.assertNotIn("ads.youtube.com = 0.0.0.0", no_yt_sec["[Host]"])
            self.assertNotIn("dth_youtube.js", no_yt_sec["[Script]"])
            self.assertNotIn("player/ad_break", no_yt_sec[rewrite_section])
            self.assertIn("dth_spotify.js", no_yt_sec["[Script]"])
            self.assertIn("spclient.wg.spotify.com", no_yt_sec["[MITM]"])
            self.assertIn("DOMAIN-SUFFIX,googlesyndication.com,REJECT", no_yt_sec["[Rule]"])

            # Toggle spotify_adblock=False independently
            no_sp_txt = fn({"spotify_adblock": False})
            no_sp_sec = self._split_sections(no_sp_txt)
            for host in SPOTIFY_MITM_HOSTS:
                self.assertNotIn(host, no_sp_sec["[MITM]"])
                self.assertNotIn(host, no_sp_sec["[Rule]"])
            for ad_dom in SPOTIFY_AD_DOMAINS:
                self.assertNotIn(ad_dom, no_sp_sec["[Rule]"])
            self.assertNotIn("ads-fa.spotify.com = 0.0.0.0", no_sp_sec["[Host]"])
            self.assertNotIn("dth_spotify.js", no_sp_sec["[Script]"])
            self.assertNotIn("gabo-receiver-service", no_sp_sec[rewrite_section])
            self.assertIn("dth_youtube.js", no_sp_sec["[Script]"])
            self.assertIn("youtubei.googleapis.com", no_sp_sec["[MITM]"])
            self.assertIn("DOMAIN-SUFFIX,googlesyndication.com,REJECT", no_sp_sec["[Rule]"])

            # Toggle both youtube_adblock=False & spotify_adblock=False
            neither_txt = fn({"youtube_adblock": False, "spotify_adblock": False})
            neither_sec = self._split_sections(neither_txt)
            self.assertNotIn("dth_youtube.js", neither_txt)
            self.assertNotIn("dth_spotify.js", neither_txt)
            self.assertNotIn("reject-200", neither_txt)
            if fmt in {"sgmodule", "conf"}:
                self.assertNotIn("[URL Rewrite]", neither_sec)

    def test_disk_artifacts_match_exporter_output_with_lf(self) -> None:
        self.assertFalse((ROOT_DIR / "dth_dns.mobileconfig").exists(), "dth_dns.mobileconfig must be removed from disk")

        expected_files = (
            ("dth.sgmodule", generate_sgmodule()),
            ("dth.module", generate_loon_module()),
            ("dth.conf", generate_conf()),
        )
        for filename, expected_text in expected_files:
            path = ROOT_DIR / filename
            self.assertTrue(path.exists(), f"Missing generated artifact on disk: {filename}")
            raw_bytes = path.read_bytes()
            self.assertNotIn(b"\r\n", raw_bytes, f"{filename} must use LF line endings")
            disk_text = raw_bytes.decode("utf-8")
            self.assertEqual(disk_text, expected_text, f"{filename} out of sync with module_exporter")

    def test_dth_youtube_runtime_protobuf_and_json(self) -> None:
        runner_tail = """
function encodeVarint(n) {
  const bytes = [];
  let val = n;
  while (val >= 0x80) {
    bytes.push((val % 128) | 0x80);
    val = Math.floor(val / 128);
  }
  bytes.push(val);
  return bytes;
}
function encodeLenField(fieldNum, payloadBytes) {
  const tag = encodeVarint(fieldNum * 8 + 2);
  const len = encodeVarint(payloadBytes.length);
  return new Uint8Array(tag.concat(len, Array.from(payloadBytes)));
}
function concatU8(arrays) {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

// Test 1: Binary Protobuf Uint8Array (keep fields 1 & 11, strip 7, 10, 42)
const f1 = encodeLenField(1, [0x0A, 0x07, 0x63, 0x74, 0x78, 0x5F, 0x6F, 0x6B, 0x31]);
const f7 = encodeLenField(7, [0x12, 0x04, 0x61, 0x64, 0x5F, 0x37]);
const f10 = encodeLenField(10, [0x1A, 0x05, 0x70, 0x6C, 0x61, 0x64, 0x31]);
const f11 = encodeLenField(11, [0x0A, 0x09, 0x76, 0x69, 0x64, 0x5F, 0x68, 0x64, 0x31, 0x30, 0x38]);
const f42 = encodeLenField(42, [0x22, 0x04, 0x73, 0x6C, 0x6F, 0x74]);
const protoInput = concatU8([f1, f7, f10, f11, f42]);
const expectedProto = concatU8([f1, f11]);

const out1 = invokeProxy(
  { url: 'https://youtubei.googleapis.com/youtubei/v1/player' },
  {
    status: 200,
    headers: { 'Content-Type': 'application/x-protobuf', 'Content-Length': String(protoInput.length), 'ETag': '"pb1"' },
    body: protoInput
  }
);
assert(out1 && out1.body instanceof Uint8Array, 'Test 1 output body must be Uint8Array');
assert.deepStrictEqual(Array.from(out1.body), Array.from(expectedProto), 'Test 1 must keep fields 1 & 11 byte-for-byte');
const lowerHeaders1 = Object.keys(out1.headers || {}).map((k) => k.toLowerCase());
assert(!lowerHeaders1.includes('content-length'), 'Test 1 must strip content-length');
assert(!lowerHeaders1.includes('etag'), 'Test 1 must strip etag');
assert.strictEqual(out1.headers['Content-Type'], 'application/x-protobuf');

// Test 2: Malformed Protobuf (wireType 7) -> must safely return {} without corrupting body
const badBytes = new Uint8Array([0x0F, 0x01, 0x02, 0x03]);
const badSnapshot = Array.from(badBytes);
const out2 = invokeProxy(
  { url: 'https://youtubei.googleapis.com/youtubei/v1/player' },
  {
    status: 200,
    headers: { 'Content-Type': 'application/x-protobuf', 'Content-Length': '4' },
    body: badBytes
  }
);
assert.deepStrictEqual(out2, {}, 'Test 2 malformed protobuf must return {}');
assert.deepStrictEqual(Array.from(badBytes), badSnapshot, 'Test 2 must not mutate original buffer');

// Test 3: JSON payload stripping ads + enabling background playback
const jsonInput = {
  responseContext: { visitorData: 'v1' },
  adPlacements: [{ adPlacementRenderer: { kind: 'preroll' } }],
  playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
  adSlots: [{ adSlotRenderer: {} }],
  contents: {
    twoColumnWatchNextResults: {
      results: {
        results: {
          contents: [
            { adSlotRenderer: { trackingParams: 'ad1' } },
            { richItemRenderer: { content: { adSlotRenderer: { trackingParams: 'ad2' } } } },
            { videoRenderer: { videoId: 'keep_me_123' } }
          ]
        }
      }
    }
  },
  playabilityStatus: {
    status: 'OK',
    playableInBackground: false
  }
};
const out3 = invokeProxy(
  { url: 'https://youtubei.googleapis.com/youtubei/v1/player' },
  {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': '500' },
    body: JSON.stringify(jsonInput)
  }
);
assert(out3 && typeof out3.body === 'string', 'Test 3 JSON string input should return JSON string');
const parsed3 = JSON.parse(out3.body);
assert.strictEqual('adPlacements' in parsed3, false);
assert.strictEqual('playerAds' in parsed3, false);
assert.strictEqual('adSlots' in parsed3, false);
const items3 = parsed3.contents.twoColumnWatchNextResults.results.results.contents;
assert.strictEqual(items3.length, 1);
assert.strictEqual(items3[0].videoRenderer.videoId, 'keep_me_123');
assert.strictEqual(parsed3.playabilityStatus.playableInBackground, true);
assert.strictEqual(parsed3.playabilityStatus.miniplayer.miniplayerRenderer.playbackMode, 'PLAYBACK_MODE_ALLOW');

console.log(JSON.stringify({
  protoKeptLen: out1.body.length,
  protoExpectedLen: expectedProto.length,
  malformedKeys: Object.keys(out2).length,
  jsonRemainingItems: items3.length,
  playableInBackground: parsed3.playabilityStatus.playableInBackground
}));
"""
        summary = self._run_node_suite(ROOT_DIR / "dth_youtube.js", runner_tail)
        self.assertEqual(summary["protoKeptLen"], summary["protoExpectedLen"])
        self.assertEqual(summary["malformedKeys"], 0)
        self.assertEqual(summary["jsonRemainingItems"], 1)
        self.assertTrue(summary["playableInBackground"])

    def test_dth_spotify_runtime_request_and_response(self) -> None:
        runner_tail = """
// Test 1: http-request on gae2-spclient /ads/v2/config -> short-circuit status 200 '{}'
const out1 = invokeProxy({ url: 'https://gae2-spclient.spotify.com/ads/v2/config' }, undefined);
assert(out1 && out1.response, 'Test 1 must short-circuit with response');
assert.strictEqual(out1.response.status, 200);
assert.strictEqual(out1.response.body, '{}');

// Test 2: http-request on accounts.spotify.com/api/token -> pass through {}
const out2 = invokeProxy({ url: 'https://accounts.spotify.com/api/token' }, undefined);
assert.deepStrictEqual(out2, {}, 'Test 2 accounts.spotify.com must pass through untouched');

// Test 3: http-response JSON on spclient.wg.spotify.com/homeview/v1/home -> strip ads, keep playlist
const spBody = {
  ad_slots: [{ slot_id: 'home_top' }],
  sponsored: { campaign: 'promo' },
  playlists: [
    { id: 'pl_real', name: 'Chill Mix' },
    { id: 'pl_ad', name: 'Sponsored Audio', is_ad: true }
  ]
};
const out3 = invokeProxy(
  { url: 'https://spclient.wg.spotify.com/homeview/v1/home' },
  {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Content-Length': '250', 'ETag': '"sp1"' },
    body: JSON.stringify(spBody)
  }
);
assert(out3 && typeof out3.body === 'string', 'Test 3 must return modified JSON body');
const parsed3 = JSON.parse(out3.body);
assert.strictEqual('ad_slots' in parsed3, false);
assert.strictEqual('sponsored' in parsed3, false);
assert.strictEqual(parsed3.playlists.length, 1);
assert.strictEqual(parsed3.playlists[0].id, 'pl_real');
assert.strictEqual(parsed3.playlists[0].name, 'Chill Mix');
const lowerHeaders3 = Object.keys(out3.headers || {}).map((k) => k.toLowerCase());
assert(!lowerHeaders3.includes('content-length'), 'Test 3 must strip content-length');
assert(!lowerHeaders3.includes('etag'), 'Test 3 must strip etag');

console.log(JSON.stringify({
  shortCircuitStatus: out1.response.status,
  shortCircuitBody: out1.response.body,
  accountsKeys: Object.keys(out2).length,
  playlistsRemaining: parsed3.playlists.length,
  keptPlaylistId: parsed3.playlists[0].id
}));
"""
        summary = self._run_node_suite(ROOT_DIR / "dth_spotify.js", runner_tail)
        self.assertEqual(summary["shortCircuitStatus"], 200)
        self.assertEqual(summary["shortCircuitBody"], "{}")
        self.assertEqual(summary["accountsKeys"], 0)
        self.assertEqual(summary["playlistsRemaining"], 1)
        self.assertEqual(summary["keptPlaylistId"], "pl_real")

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
        for ui_id in ("cfg-adblock", "cfg-youtube", "cfg-spotify", "cfg-doh-url"):
            self.assertIn(ui_id, html)
        self.assertNotIn("btn-dl-mobileconfig", html)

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
        self.assertEqual(set(apply_data["files"].keys()), {"js", "sgmodule", "loon", "conf"})
        for file_key in ("js", "sgmodule", "loon", "conf"):
            self.assertTrue(Path(apply_data["files"][file_key]).exists(), f"Missing exported file: {file_key}")

        # 6. Delete cleanup
        code, _ = self._req(f"/api/captions/{oid}", method="DELETE")
        self.assertEqual(code, 200)
        code, _ = self._req(f"/api/filters/{fid}", method="DELETE")
        self.assertEqual(code, 200)

    def test_v112_export_toggles_and_removed_mobileconfig_route(self) -> None:
        code, sg_filtered = self._req("/api/export/sgmodule?youtube_adblock=0&spotify_adblock=0")
        self.assertEqual(code, 200)
        self.assertIn(f"doh-server = {DEFAULT_DOH_URL}", sg_filtered)
        self.assertIn("rc-backup.com", sg_filtered)
        self.assertIn("DOMAIN-SUFFIX,googlesyndication.com,REJECT", sg_filtered)
        self.assertNotIn("dth_youtube.js", sg_filtered)
        self.assertNotIn("dth_spotify.js", sg_filtered)
        self.assertNotIn("youtubei.googleapis.com", sg_filtered)
        self.assertNotIn("spclient.wg.spotify.com", sg_filtered)
        self.assertNotIn("player/ad_break", sg_filtered)
        self.assertNotIn("gabo-receiver-service", sg_filtered)

        for mc_ep in ("/api/export/mobileconfig", "/api/export/mobileconfig?download=1"):
            mc_status, _ = self._req(mc_ep)
            self.assertEqual(mc_status, 404, f"{mc_ep} must return 404 after mobileconfig removal")

        custom_doh = "https://cloudflare-dns.com/dns-query"
        code, apply_raw = self._req(
            "/api/apply-to-repo",
            method="POST",
            payload={
                "gold_date": "2006-01-26",
                "doh_url": custom_doh,
                "adblock": False,
                "youtube_adblock": False,
                "spotify_adblock": True,
            },
        )
        self.assertEqual(code, 200)
        apply_data = json.loads(apply_raw)
        self.assertEqual(set(apply_data["files"].keys()), {"js", "sgmodule", "loon", "conf"})

        sg_txt = Path(apply_data["files"]["sgmodule"]).read_text(encoding="utf-8")
        conf_txt = Path(apply_data["files"]["conf"]).read_text(encoding="utf-8")
        self.assertIn(f"doh-server = {custom_doh}", sg_txt)
        self.assertIn(f"doh-server = {custom_doh}", conf_txt)
        self.assertNotIn("DOMAIN-SUFFIX,googlesyndication.com,REJECT", sg_txt)
        self.assertNotIn("DOMAIN-SUFFIX,googlesyndication.com,REJECT", conf_txt)
        self.assertNotIn("dth_youtube.js", sg_txt)
        self.assertIn("dth_spotify.js", sg_txt)


if __name__ == "__main__":
    unittest.main()
