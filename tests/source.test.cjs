const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const scripts = ['Locket.js', 'del_header.js', 'Locket_Unlocked_Clean.js', 'Locket_rc_us.js', 'Locket_Filter_Request.js', 'Locket_Filter_Response.js'];

// Run only local source with mocked proxy globals. No network or device access.
function execute(file, { headers = { 'User-Agent': 'Locket/1.0' }, responseHeaders, responseStatus, body = '{"state":"UPDATE","entries":{}}', requestBody, method = 'POST', url = 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch', logs = [], options, argument, notification, persistentStore, now } = {}) {
  const completions = [];
  let source = read(file);
  if (options) source = source.replace('function rewriteLocketConfig()',
    `Object.assign(LOCKET_OPTIONS, ${JSON.stringify(options)});\nfunction rewriteLocketConfig()`);
  const DateShim = now === undefined ? undefined : class MockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  vm.runInNewContext(source, {
    ...(argument === undefined ? {} : { $argument: argument }),
    ...(DateShim === undefined ? {} : { Date: DateShim }),
    $notification: notification,
    $persistentStore: persistentStore,
    $request: { headers, method, body: requestBody, url },
    $response: { body, headers: responseHeaders, status: responseStatus },
    console: { log: (message) => logs.push(message) },
    $done: (value) => completions.push(JSON.parse(JSON.stringify(value))),
  }, { timeout: 1000, filename: file });
  assert.equal(completions.length, 1, 'Every invocation must complete exactly once');
  return completions[0];
}

function remoteConfig(options) {
  return JSON.parse(execute('Locket_Unlocked_Clean.js', options).body);
}

test('compatible module enables all six script-path rules without template substitution', () => {
  const moduleText = read('Locket_15s.sgmodule');
  assert.ok(!moduleText.includes('{{{'));
  assert.ok(!/^#!arguments/m.test(moduleText));
  const lines = moduleText.split(/\r?\n/).filter(line => line.includes('script-path='));
  assert.equal(lines.length, 6);
  const filterUrl = 'https://api.locketcamera.com/v1/generateFilteredImage';
  for (const line of lines) {
    assert.ok(line.includes('argument="enabled=true"'));
    const file = new URL(line.match(/script-path=([^,\s]+)/)[1]).pathname.split('/').pop();
    const expectedVersion = file === 'Locket_Filter_Request.js' ? 29 : 28;
    assert.match(line, new RegExp(`script-path=[^,\\s]+\\?v=${expectedVersion}(?:,|$)`));
    const argument = line.match(/argument="([^"]+)"/)[1];
    const isFilterResp = file === 'Locket_Filter_Response.js';
    const isFilter = isFilterResp || file === 'Locket_Filter_Request.js';
    const input = {
      body: isFilterResp
        ? '{"ok":true,"result":{"status":200,"success":true,"output_url":"https://cdn.locketcamera.com/out.jpg"}}'
        : '{"state":"UPDATE","entries":{},"subscriber":{"subscriptions":{},"entitlements":{}}}',
      requestBody: isFilter ? '{"image_url":"https://cdn.locketcamera.com/in.jpg","filter_id":"cf_warm"}' : '{"country_code":"vn"}',
      url: isFilter ? filterUrl : undefined,
      now: 1798182000000,
    };
    const result = execute(file, { ...input, argument });
    assert.notDeepEqual(result, {}, 'The module must activate the script, not bypass it');
    assert.deepEqual(result, execute(file, input));
    if (file === 'Locket_Unlocked_Clean.js') {
      const sections = JSON.parse(JSON.parse(result.body).entries.overlay_items);
      assert.ok(sections.find(section => section.section === '🎨 Tình yêu & Cơm chó 💕').items.some(item => item.overlay_id === 'caption:thuong_men_nguyen_tien_thuong'));
    }
  }
});

for (const file of scripts) {
  test(`master bypass completes once without reading traffic: ${file}`, () => {
    for (const argument of ['enabled=false', ' ENABLED=FALSE ', 'enabled={{{enabled}}}', 'invalid', '', null, 42]) {
      const outputs = [];
      // Deliberately no $request/$response: bypass must happen before traffic access.
      vm.runInNewContext(read(file), {
        $argument: argument,
        console: { log() {} },
        $done(value) { outputs.push(JSON.parse(JSON.stringify(value))); },
      }, { timeout: 1000 });
      assert.deepEqual(outputs, [{}]);
    }
  });
  test(`enabled=true keeps normal behavior: ${file}`, () => {
    const input = { body: '{"state":"UPDATE","entries":{},"subscriber":{"subscriptions":{},"entitlements":{}}}', requestBody: '{"country_code":"vn"}', now: 1798182000000 };
    assert.deepEqual(execute(file, { ...input, argument: 'enabled=true' }), execute(file, input));
  });
}

for (const file of scripts) {
  test(`JavaScript syntax: ${file}`, () => { new vm.Script(read(file), { filename: file }); });
}

test('module references all existing scripts and declares only its known MITM hosts', () => {
  const moduleText = read('Locket_15s.sgmodule');
  const references = [...moduleText.matchAll(/script-path=([^,\s]+)/g)].map((m) => new URL(m[1]).pathname.split('/').pop());
  assert.deepEqual(references.sort(), [...scripts].sort());
  const hosts = moduleText.match(/^hostname\s*=\s*(.+)$/m)[1].split(',').map((h) => h.trim());
  assert.deepEqual(hosts, [
    'api.revenuecat.com', 'api.rc-backup.com', 'firebaseremoteconfig.googleapis.com',
    'api.locketcamera.com', '*.locketcamera.com', '*.cloudfunctions.net', '*.a.run.app',
  ]);
});

test('deployment readiness: script paths must be real HTTPS locations', () => {
  const paths = [...read('Locket_15s.sgmodule').matchAll(/script-path=([^,\s]+)/g)].map((m) => m[1]);
  assert.ok(paths.every((p) => /^https:\/\//.test(p) && !p.includes('SCRIPT_BASE_URL')), 'SCRIPT_BASE_URL is still a placeholder');
});

test('profile banner override disables the upsell without requesting automatic paywalls', () => {
  const config = JSON.parse(remoteConfig().entries.paywall_presentation_config);
  assert.equal(config.profile_banner, false);
  for (const key of ['onboarding', 'after_sent_moment', 'on_foreground']) assert.equal(config[key], false);
});

test('all four direct camera duration aliases are 15 seconds', () => {
  const camera = JSON.parse(remoteConfig().entries.camera);
  for (const key of ['gold_max_duration', 'goldMaxDuration', 'max_duration', 'maxDuration']) assert.equal(camera[key], 15, key);
});

test('gallery photos and video upload remain enabled', () => {
  const { entries } = remoteConfig();
  assert.equal(JSON.parse(entries.feature_gates).camera_roll, 'enabled');
  assert.equal(JSON.parse(entries.upsell_features).camera_roll, true);
  assert.equal(entries.camera_roll_preview_enabled, 'true');
  for (const key of ['camera_roll_video_enabled', 'camera_roll_video_upload_enabled', 'internal_camera_roll_video_upload_enabled', 'longer_camera_roll_videos_enabled']) assert.equal(entries[key], 'true', key);
  const gallery = JSON.parse(entries.camera_roll);
  const limits = Object.entries(gallery).filter(([key]) => /duration/i.test(key));
  assert.equal(limits.length, 9);
  for (const [key, value] of limits) assert.equal(value, 15, key);
});

test('sound and microphone configuration stays enabled', () => {
  const { entries } = remoteConfig();
  for (const key of ['video_sound_enabled', 'microphone_enabled', 'camera_microphone_enabled']) assert.equal(entries[key], 'true', key);
});

test('audio experiment preserves upstream session settings without inventing a missing value', () => {
  for (const value of ['true', 'false']) {
    const { entries } = remoteConfig({ body: JSON.stringify({ state: 'UPDATE', entries: {
      audio_session_deactivation_enabled: value,
    } }) });
    assert.equal(entries.audio_session_deactivation_enabled, value);
    for (const key of ['video_sound_enabled', 'microphone_enabled', 'camera_microphone_enabled']) {
      assert.equal(entries[key], 'true', key);
    }
  }
  assert.equal(Object.hasOwn(remoteConfig().entries, 'audio_session_deactivation_enabled'), false);
});

const groupExamples = {
  captions: ['overlay_items', 'overlay_dynamic_captions', 'captions_enabled', 'music_caption_enabled', 'poll_caption'],
  camera: ['camera', 'camera_roll', 'camera_filter_config', 'camera_filters_enabled', 'live_photos', 'upload_main', 'capture_classification_config'],
  audio: ['video_sound_enabled', 'microphone_enabled', 'camera_microphone_enabled'],
  widget: ['widget_frame_event', 'android_widget_frame_event_enabled', 'widget_rewind_event', 'widget_stale_state_enabled', 'widget_last_sent_indicator'],
  network: ['cdn_domain_replacements', 'storage_bucket_video', 'friends_cache_max_age_sec', 'fetch_users_from_cloud_function'],
  social: ['streak_config', 'max_friends_count', 'share_history_config', 'rollcall_enabled'],
  appearance: ['profile_menu_v2_enabled', 'journal_settings', 'paywall_presentation_config'],
  other: ['history_ads_mode', 'sentry_sample_rate', 'support_v2'],
};

test('every combination of switches preserves disabled groups and applies enabled groups', () => {
  const defaults = remoteConfig().entries;
  const groups = Object.keys(groupExamples);
  const entries = { unrelated_sentinel: 'keep', audio_session_deactivation_enabled: 'false' };
  for (const keys of Object.values(groupExamples)) {
    for (const key of keys) entries[key] = 'original-' + key;
  }
  entries.streak_config = '{"minimum_recovery_count":9,"minimum_display_count":8}';
  for (let mask = 0; mask < (1 << groups.length); mask++) {
    const options = Object.fromEntries(groups.map((group, i) => [group, Boolean(mask & (1 << i))]));
    const logs = [];
    const output = execute('Locket_Unlocked_Clean.js', { options, logs, body: JSON.stringify({ state: 'UPDATE', entries }) });
    if (mask === 0) {
      assert.deepEqual(output, {});
      continue;
    }
    const actual = JSON.parse(output.body).entries;
    for (const [group, keys] of Object.entries(groupExamples)) {
      for (const key of keys) assert.equal(actual[key], options[group] ? defaults[key] : entries[key], `${mask}: ${group}/${key}`);
    }
    assert.equal(actual.unrelated_sentinel, 'keep');
    assert.equal(actual.audio_session_deactivation_enabled, 'false');
    if (!options.audio) assert.ok(logs.every(line => !line.includes('sound=true')));
    if (!options.captions) assert.ok(logs.every(line => !line.includes('captions=')));
  }
});

test('audio only does not add unrelated settings to an empty config', () => {
  const { entries } = remoteConfig({ options: { captions: false, camera: false, audio: true, widget: false, network: false, social: false, appearance: false, other: false } });
  assert.deepEqual(entries, { video_sound_enabled: 'true', microphone_enabled: 'true', camera_microphone_enabled: 'true' });
});

test('mixed feature gates preserve disabled features and unknown upstream fields', () => {
  const original = { camera_roll: 'original-camera', long_captions: 'original-caption', custom_widget_frames: 'original-widget', app_icon_picker: 'original-other', unknown: 'keep' };
  const input = { state: 'UPDATE', entries: { feature_gates: JSON.stringify(original), upsell_features: JSON.stringify(original) } };
  const options = { captions: true, camera: false, audio: false, widget: false, network: false, social: false, appearance: false, other: false };
  const { entries } = remoteConfig({ options, body: JSON.stringify(input) });
  const gates = JSON.parse(entries.feature_gates);
  assert.deepEqual(gates, { ...original, long_captions: 'enabled' });
  // There are no caption overrides in upsell_features, so preserve its exact string.
  assert.equal(entries.upsell_features, input.entries.upsell_features);
});

test('partial feature rewrites keep malformed upstream objects untouched', () => {
  for (const value of ['broken', 'null', '[]', '42']) {
    const { entries } = remoteConfig({ options: { camera: false }, body: JSON.stringify({ state: 'UPDATE', entries: { feature_gates: value, upsell_features: value } }) });
    assert.equal(entries.feature_gates, value);
    assert.equal(entries.upsell_features, value);
  }
});

test('Goofy/Looks, AI filters and custom appearance UI are disabled', () => {
  const { entries } = remoteConfig({ body: JSON.stringify({ state: 'UPDATE', entries: {
    camera_filters_enabled: 'true',
    camera_filter_config: JSON.stringify({ allows_custom_filters: true, show_filter_button: true }),
    unrelated_sentinel: 'keep',
  } }) });
  for (const key of ['camera_filter', 'camera_filters_enabled', 'camera_filter_enabled', 'camera_filter_sheet_enabled', 'camera_filter_picker_enabled', 'custom_filters_enabled', 'filters_enabled']) {
    assert.equal(entries[key], 'false', key);
  }
  const gates = JSON.parse(entries.feature_gates);
  for (const key of ['camera_filters', 'camera_filter', 'filters', 'custom_filters', 'camera_appearance']) {
    assert.equal(gates[key], undefined, key);
  }
  const config = JSON.parse(entries.camera_filter_config);
  assert.equal(config.allows_custom_filters, false);
  assert.equal(config.show_filter_button, false);
  assert.equal(config.sheet_enabled, false);
  assert.equal(config.open_sheet_immediately, false);
  assert.deepEqual(config.sheet_filters, []);
  assert.deepEqual(config.picker_filters, []);
  assert.equal(entries.unrelated_sentinel, 'keep');
});

test('every structured Remote Config string is valid JSON', () => {
  for (const [key, value] of Object.entries(remoteConfig().entries)) {
    if (typeof value === 'string' && /^[\[{]/.test(value)) assert.doesNotThrow(() => JSON.parse(value), key);
  }
});

test('caption IDs are unique and every item has a caption type', () => {
  const sections = JSON.parse(remoteConfig().entries.overlay_items);
  assert.ok(sections.length > 0);
  const items = sections.flatMap((section) => {
    assert.equal(typeof section.section, 'string');
    assert.ok(Array.isArray(section.items));
    return section.items;
  });
  assert.ok(items.length > 0);
  assert.equal(new Set(items.map((item) => item.overlay_id)).size, items.length);
  for (const item of items) {
    assert.match(item.overlay_id, /^caption:.+/);
    assert.equal(typeof item.caption.type, 'string');
    if (item.caption.type === 'static_content') assert.equal(typeof item.caption.text, 'string');
  }
});

test('all six requested captions retain their emoji', () => {
  const items = JSON.parse(remoteConfig().entries.overlay_items).flatMap((section) => section.items);
  for (const [text, emoji] of [
    ['Deadline dí, tôi dí lại', '🏃‍♂️'],
    ['404: Không tìm thấy người yêu', '🫠'],
    ['Code chạy là được, đừng hỏi', '💻'],
    ['Crush seen, tim tôi lag', '💔'],
    ['Yêu đương gì, đi ăn đã', '🍜'],
    ['Đẹp sẵn, filter thất nghiệp', '🪞'],
  ]) {
    const item = items.find((item) => item.caption.text === text);
    assert.ok(item, text);
    assert.equal(item.caption.icon.type, 'emoji');
    assert.equal(item.caption.icon.data, emoji);
  }
});

test('six personal captions lead the love section and all original captions remain intact', () => {
  const sections = JSON.parse(remoteConfig().entries.overlay_items);
  assert.equal(sections.length, 10);
  assert.equal(sections.flatMap((section) => section.items).length, 280);
  const index = sections.findIndex(section => section.section === '🎨 Tình yêu & Cơm chó 💕');
  assert.ok(index >= 0);
  assert.equal(sections[index - 1].section, '🎨 Decorative by Locket');
  assert.ok(!sections.some(section => section.section === '🎨 Thương mến 💌'));
  assert.deepEqual(sections[index].items.slice(0, 6).map(item => item.caption.text), [
    'Trầm Lâm Trúc Ly', 'Nguyễn Hoàng Hảo', 'Nguyễn Tiến Thương',
    'Ngoan xinh yêu của anh', 'Thích ăn Mắm', 'yêu oiiii',
  ]);
  const decIndex = sections.findIndex(section => section.section === '🎨 Decorative by Locket');
  assert.ok(decIndex >= 0);
  assert.deepEqual(sections[decIndex].items.slice(0, 9).map(item => item.caption.text), [
    'Up locket Tiến Thương',
    'Tiến Thương nhận làm hộ bài tập ngành cntt',
    'Cuccuc',
    'tl',
    'giải cứu tl',
    'ngất lâm sàng',
    'muốn đi chơi',
    'chán',
    'stress',
  ]);
  assert.ok(sections.flatMap((section) => section.items).every((item) => !item.overlay_id.startsWith('caption:priority_')));
  // Digest captured from RC v2 before the addition: preserves every old field and its order.
  const originalSections = sections.map((section, i) => i === index ? { ...section, items: section.items.slice(6) } : i === decIndex ? { ...section, items: section.items.slice(9, 15) } : section);
  assert.equal(createHash('sha256').update(JSON.stringify(originalSections)).digest('hex'),
    '239cfe2951f511aaac6c4e439522748d0a06f93ddc88eba1ac954d230c90d240');
});

test('unmentioned entries and top-level response metadata survive', () => {
  const input = { state: 'UPDATE', entries: { unrelated_sentinel: 'keep' } };
  const result = remoteConfig({ body: JSON.stringify(input) });
  assert.equal(result.state, 'UPDATE');
  assert.equal(result.entries.unrelated_sentinel, 'keep');
});

test('other Firebase projects pass through even with a Locket user agent', () => {
  const input = { entries: { camera: 'original' }, state: 'NO_CHANGE' };
  assert.deepEqual(execute('Locket_Unlocked_Clean.js', { url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/other-app/namespaces/firebase:fetch', body: JSON.stringify(input) }), {});
});

test('matching project works with SDK user agent or missing headers', () => {
  for (const headers of [{ 'User-Agent': 'FirebaseRemoteConfig/12.0' }, {}]) {
    const result = remoteConfig({ headers, body: '{"state":"UPDATE","entries":{"camera":"{\\"max_duration\\":3}"}}' });
    assert.equal(JSON.parse(result.entries.camera).max_duration, 15);
    assert.equal(JSON.parse(result.entries.overlay_items).flatMap((section) => section.items).length, 280);
    assert.equal(result.entries.video_sound_enabled, 'true');
  }
});

test('request query does not prevent matching and diagnostics omit query secrets', () => {
  const logs = [];
  const result = remoteConfig({ url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch?key=mock-secret', logs });
  assert.equal(JSON.parse(result.entries.camera).max_duration, 15);
  assert.ok(logs.some((line) => line.includes('[Locket RC v13] response rewritten') && line.includes('captions=280')));
  assert.ok(logs.every((line) => !line.includes('mock-secret')));
});

test('wrong host, project prefix, namespace, or endpoint must pass through', () => {
  for (const url of [
    'https://firebaseremoteconfig.googleapis.com.evil.test/v1/projects/locket-4252a/namespaces/firebase:fetch',
    'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a-other/namespaces/firebase:fetch',
    'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/other:fetch',
    'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetchOther',
  ]) assert.deepEqual(execute('Locket_Unlocked_Clean.js', { url }), {});
});

test('cached states NO_CHANGE, EMPTY_CONFIG and NO_TEMPLATE are enforced to UPDATE with full 15s camera and captions', () => {
  for (const input of [
    { state: 'NO_CHANGE' }, { state: 'EMPTY_CONFIG' }, { state: 'NO_TEMPLATE' }, { entries: {} },
    { state: 'UPDATE', entries: [] }, { state: 'UPDATE', entries: null }, { state: 'UPDATE', entries: 'invalid' },
  ]) {
    const logs = [];
    const res = execute('Locket_Unlocked_Clean.js', { body: JSON.stringify(input), logs });
    assert.ok(res.body);
    const parsed = JSON.parse(res.body);
    assert.equal(parsed.state, 'UPDATE');
    assert.equal(JSON.parse(parsed.entries.camera).max_duration, 15);
    assert.equal(JSON.parse(parsed.entries.overlay_items).flatMap(s => s.items).length, 280);
    assert.ok(logs.some((line) => line.includes('[Locket RC v13] response rewritten')));
  }
});

test('upstream errors and invalid arrays in Remote Config are recovered with full 15s camera and captions', () => {
  for (const input of [
    { error: { message: 'mock-upstream-error' } }, [],
  ]) {
    const logs = [];
    const output = execute('Locket_Unlocked_Clean.js', { body: JSON.stringify(input), logs });
    assert.equal(output.status, 200);
    const parsed = JSON.parse(output.body);
    assert.equal(parsed.state, 'UPDATE');
    assert.equal(parsed.entries.video_max_duration, '15.0');
    assert.ok(parsed.entries.overlay_items);
  }
});

test('lowercase user-agent header is recognized', () => {
  assert.equal(JSON.parse(remoteConfig({ headers: { 'user-agent': 'locket/1.0' } }).entries.camera).max_duration, 15);
});

test('malformed streak JSON does not block other camera changes', () => {
  const result = remoteConfig({ body: '{"state":"UPDATE","entries":{"streak_config":"broken"}}' });
  assert.equal(result.entries.streak_config, 'broken');
  assert.equal(JSON.parse(result.entries.camera).max_duration, 15);
});

test('robustness: invalid Remote Config JSON is recovered into full 15s camera and captions', () => {
  const output = execute('Locket_Unlocked_Clean.js', { body: '<html>error</html>' });
  assert.equal(output.status, 200);
  const parsed = JSON.parse(output.body);
  assert.equal(parsed.state, 'UPDATE');
  assert.equal(parsed.entries.video_max_duration, '15.0');
});

test('robustness: null Remote Config response is recovered into full 15s camera and captions', () => {
  const output = execute('Locket_Unlocked_Clean.js', { body: 'null' });
  assert.equal(output.status, 200);
  const parsed = JSON.parse(output.body);
  assert.equal(parsed.state, 'UPDATE');
  assert.equal(parsed.entries.video_max_duration, '15.0');
});

test('US request rewrite preserves unrelated request fields', () => {
  const result = execute('Locket_rc_us.js', { requestBody: JSON.stringify({ country_code: 'vn', time_zone: 'Asia/Ho_Chi_Minh', token: 'mock-only' }) });
  assert.deepEqual(JSON.parse(result.body), { country_code: 'us', time_zone: 'America/New_York', token: 'mock-only' });
});

test('US request rewrite handles invalid JSON and GET without changing body', () => {
  assert.deepEqual(execute('Locket_rc_us.js', { requestBody: 'invalid' }), {});
  assert.deepEqual(execute('Locket_rc_us.js', { method: 'GET', requestBody: '{}' }), {});
});

test('config fetch removes all conditional ETag variants while preserving credentials and input', () => {
  const headers = { 'If-None-Match': 'old', 'if-none-match': 'duplicate', Authorization: 'mock-token', 'Content-Type': 'application/json' };
  const original = { ...headers };
  const result = execute('Locket_rc_us.js', { headers, requestBody: '{"token":"mock-body-token"}' });
  assert.ok(Object.keys(result.headers).every(key => key.toLowerCase() !== 'if-none-match'));
  assert.equal(result.headers.Authorization, 'mock-token');
  assert.equal(result.headers['Content-Type'], 'application/json');
  assert.equal(JSON.parse(result.body).token, 'mock-body-token');
  assert.deepEqual(headers, original);
});

test('config fetch refresh is scoped and does not rewrite malformed bodies', () => {
  for (const url of [
    'https://firebaseremoteconfig.googleapis.com/v1/projects/another-app/namespaces/firebase:fetch',
    'https://firebaseremoteconfig.googleapis.com.evil.test/v1/projects/locket-4252a/namespaces/firebase:fetch',
    'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetchOther',
  ]) assert.deepEqual(execute('Locket_rc_us.js', { url, requestBody: '{}' }), {});
  for (const requestBody of ['[]', 'null', '42', 'broken']) {
    assert.deepEqual(execute('Locket_rc_us.js', { requestBody }), {});
  }
  assert.equal(JSON.parse(execute('Locket_rc_us.js', { headers: null, requestBody: '{}' }).body).country_code, 'us');
});

test('config fetch removes conditional headers without decoding gzip, malformed or absent bodies', () => {
  const compressed = new Uint8Array(gzipSync(Buffer.from('{"token":"mock-compressed-secret","country_code":"vn"}')));
  const before = Array.from(compressed);
  const headers = {
    'If-None-Match': 'old', 'if-none-match': 'duplicate',
    'Content-Encoding': 'gzip', 'Content-Length': String(compressed.length),
    Authorization: 'mock-private-header',
  };
  const original = { ...headers };
  for (const requestBody of [compressed, compressed.buffer, '\u001f\u008bopaque-gzip', 'broken', '[]', 'null', undefined, '']) {
    const notifications = [];
    const output = execute('Locket_rc_us.js', {
      headers, requestBody, argument: 'enabled=true&diagnostics=true',
      notification: { post: (...args) => notifications.push(args) },
    });
    assert.deepEqual(output, { headers: {
      'Content-Encoding': 'gzip', 'Content-Length': String(compressed.length), Authorization: 'mock-private-header',
    } });
    assert.ok(!Object.hasOwn(output, 'body'));
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0][1], 'Request: headers-refreshed');
    assert.ok(!JSON.stringify(notifications).includes('mock-'));
    assert.deepEqual(headers, original);
    assert.deepEqual(Array.from(compressed), before);
  }
});

test('opaque body header refresh remains scoped to POST and the exact config fetch endpoint', () => {
  const headers = { 'If-None-Match': 'preserve' };
  for (const input of [
    { method: 'GET' },
    { url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/other-app/namespaces/firebase:fetch' },
    { url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetchOther' },
  ]) assert.deepEqual(execute('Locket_rc_us.js', { ...input, headers, requestBody: 'opaque' }), {});
  assert.deepEqual(headers, { 'If-None-Match': 'preserve' });
});

test('decoded object request bodies are rewritten without mutating the caller object', () => {
  const requestBody = { country_code: 'vn', token: 'mock-private-token' };
  const output = execute('Locket_rc_us.js', { requestBody });
  assert.deepEqual(JSON.parse(output.body), { country_code: 'us', time_zone: 'America/New_York', token: 'mock-private-token' });
  assert.deepEqual(requestBody, { country_code: 'vn', token: 'mock-private-token' });
});

test('rewritten config validators identify changed content and preserve unrelated response headers', () => {
  const responseHeaders = { ETag: 'upstream', etag: 'duplicate', 'Content-Type': 'application/json', 'X-Sentinel': 'keep' };
  const original = { ...responseHeaders };
  const first = execute('Locket_Unlocked_Clean.js', { responseHeaders });
  const same = execute('Locket_Unlocked_Clean.js', { responseHeaders: { etag: 'different-upstream-tag' } });
  const changed = execute('Locket_Unlocked_Clean.js', { responseHeaders, body: '{"state":"UPDATE","entries":{"sentinel":"new"}}' });
  assert.match(first.headers.etag, /^"locket-v13-[0-9a-f]+"$/);
  assert.equal(Object.keys(first.headers).filter(key => key.toLowerCase() === 'etag').length, 1);
  assert.equal(first.headers.etag, same.headers.etag);
  assert.notEqual(first.headers.etag, changed.headers.etag);
  assert.equal(first.headers['Content-Type'], 'application/json');
  assert.equal(first.headers['X-Sentinel'], 'keep');
  assert.deepEqual(responseHeaders, original);
  const noChange = execute('Locket_Unlocked_Clean.js', { responseHeaders, body: '{"state":"NO_CHANGE"}' });
  assert.equal(JSON.parse(noChange.body).state, 'UPDATE');
});

test('caption diagnostics confirm all six personal items without exposing their text or tokens', () => {
  const logs = [];
  const output = execute('Locket_Unlocked_Clean.js', { logs, url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch?key=mock-secret' });
  const items = JSON.parse(JSON.parse(output.body).entries.overlay_items).flatMap(section => section.items);
  assert.equal(items.filter(item => item.overlay_id.startsWith('caption:thuong_men_')).length, 6);
  assert.ok(logs.some(line => line.includes('personal-captions=6') && line.includes('config-tag=')));
  assert.ok(logs.every(line => !line.includes('mock-secret') && !line.includes('Trầm Lâm Trúc Ly')));
});

const configScripts = ['Locket_rc_us.js', 'Locket_Unlocked_Clean.js'];
const diagnosticInput = { requestBody: '{"token":"mock-body-secret"}' };

test('optional diagnostic module activates only the two existing RC rules and inherits MITM/routing', () => {
  const moduleText = read('Locket_RC_Diagnostics.sgmodule');
  assert.ok(!/^\[(MITM|Rule|General)\]/m.test(moduleText));
  const lines = moduleText.split(/\r?\n/).filter(line => line.includes('script-path='));
  assert.deepEqual(lines.map(line => line.split(' = ')[0]), ['locket_rc', 'locket_rc_us']);
  for (const line of lines) {
    const scriptUrl = new URL(line.match(/script-path=([^,\s]+)/)[1]);
    assert.equal(scriptUrl.origin, 'https://raw.githubusercontent.com');
    assert.equal(scriptUrl.search, '?v=27-diag');
    const file = scriptUrl.pathname.split('/').pop();
    const notifications = [];
    const argument = line.match(/argument="([^"]+)"/)[1];
    assert.equal(argument, 'enabled=true&diagnostics=true');
    assert.deepEqual(execute(file, { ...diagnosticInput, argument, notification: { post: (...args) => notifications.push(args) } }), execute(file, diagnosticInput));
    assert.equal(notifications.length, 1);
  }
});

test('config notifications are opt-in and leave rewrite output unchanged', () => {
  for (const file of configScripts) {
    const expected = execute(file, diagnosticInput);
    const notifications = [];
    const forbiddenStore = { read() { assert.fail('Diagnostics disabled'); }, write() { assert.fail('Diagnostics disabled'); } };
    for (const argument of [undefined, 'enabled=true', 'enabled=true&diagnostics=false']) {
      assert.deepEqual(execute(file, { ...diagnosticInput, argument, notification: { post: (...args) => notifications.push(args) }, persistentStore: forbiddenStore }), expected);
    }
    assert.equal(notifications.length, 0);
    assert.deepEqual(execute(file, { ...diagnosticInput, argument: 'enabled=true&diagnostics=true', notification: { post: (...args) => notifications.push(args) } }), expected);
    assert.equal(notifications.length, 1);
    assert.match(notifications[0][1], /rewritten/);
    if (file === 'Locket_Unlocked_Clean.js') assert.match(notifications[0][2], /camera=15s.*captions=280/);
  }
});

test('diagnostic bypass remains fail-closed before reading any traffic or notifying', () => {
  for (const file of configScripts) {
    for (const argument of ['enabled=false&diagnostics=true', 'enabled=true&diagnostics=invalid', 'enabled=true&diagnostics=true&unknown=true']) {
      const completions = [];
      vm.runInNewContext(read(file), {
        $argument: argument,
        $notification: { post() { assert.fail('Bypassed script must not notify'); } },
        $done(value) { completions.push(JSON.parse(JSON.stringify(value))); },
      });
      assert.deepEqual(completions, [{}]);
    }
  }
});

test('config notifications do not expose URL queries, headers, bodies or caption text', () => {
  for (const file of configScripts) {
    const notifications = [];
    const writes = [];
    const notification = { post: (...args) => notifications.push(args) };
    const persistentStore = { read() { return null; }, write: (...args) => writes.push(args) };
    const input = {
      ...diagnosticInput, argument: 'enabled=true&diagnostics=true', notification, persistentStore,
      url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch?key=mock-query-secret',
      headers: { Authorization: 'mock-header-secret' },
      body: '{"state":"UPDATE","entries":{"secret":"mock-response-secret"}}',
    };
    execute(file, input);
    execute(file, { ...input, requestBody: 'mock-invalid-secret', body: '{"error":{"message":"mock-error-secret"}}' });
    const exposed = JSON.stringify({ notifications, writes });
    for (const secret of ['mock-query-secret', 'mock-header-secret', 'mock-body-secret', 'mock-response-secret', 'mock-invalid-secret', 'mock-error-secret', 'Trầm Lâm Trúc Ly']) assert.ok(!exposed.includes(secret));
    assert.equal(notifications.length, 2);
    assert.ok(writes.every(([value]) => /^\d+$/.test(value)));
  }
});

test('diagnostics only notify for the configured project and fetch endpoint', () => {
  for (const file of configScripts) {
    for (const url of [
      'https://firebaseremoteconfig.googleapis.com/v1/projects/other-app/namespaces/firebase:fetch',
      'https://firebaseremoteconfig.googleapis.com.evil.test/v1/projects/locket-4252a/namespaces/firebase:fetch',
      'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetchOther',
    ]) assert.deepEqual(execute(file, {
      ...diagnosticInput, url, argument: 'enabled=true&diagnostics=true',
      notification: { post() { assert.fail('Unrelated request must not notify'); } },
      persistentStore: { read() { assert.fail('Unrelated request must not read storage'); } },
    }), {});
  }
});

test('notification throttling separates request/response and skipped/rewritten outcomes', () => {
  const state = new Map();
  const notifications = [];
  const persistentStore = { read: key => state.get(key), write: (value, key) => state.set(key, value) };
  const notification = { post: (...args) => notifications.push(args) };
  for (const file of configScripts) {
    const input = { ...diagnosticInput, argument: 'enabled=true&diagnostics=true', notification, persistentStore, now: 100000 };
    execute(file, input);
    execute(file, { ...input, now: 100001 });
    execute(file, { ...input, requestBody: 'invalid', body: '{"error":{"message":"fail"}}', now: 100002 });
    execute(file, { ...input, now: 160000 });
  }
  assert.equal(notifications.length, 6);
  assert.equal(state.size, 4);
  assert.ok(notifications.some(([, subtitle]) => subtitle === 'Request: skipped'));
  assert.ok(notifications.some(([, subtitle]) => subtitle === 'Response: skipped'));
});

test('missing or failing diagnostic APIs never prevent completing the original rewrite', () => {
  for (const file of configScripts) {
    const expected = execute(file, diagnosticInput);
    for (const apis of [
      {},
      { notification: {} },
      { notification: { post() { throw Error('notification failure'); } } },
      { notification: { post() {} }, persistentStore: { read() { throw Error('storage failure'); } } },
      { notification: { post() {} }, persistentStore: { write() { throw Error('storage failure'); } } },
    ]) assert.deepEqual(execute(file, { ...diagnosticInput, argument: 'enabled=true&diagnostics=true', ...apis }), expected);
  }
});

test('invalid or absent full response still passes through exactly once with diagnostic notification', () => {
  for (const body of ['invalid', 'null', '{"error":{"message":"secret"}}']) {
    const notifications = [];
    assert.deepEqual(execute('Locket_Unlocked_Clean.js', { body, argument: 'enabled=true&diagnostics=true', notification: { post: (...args) => notifications.push(args) } }), {});
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0][1], 'Response: skipped');
  }
});

test('error skip diagnostics do not disclose upstream data', () => {
  const notifications = [];
  const logs = [];
  assert.deepEqual(execute('Locket_Unlocked_Clean.js', {
    body: JSON.stringify({ error: { message: 'mock-private-error' } }),
    responseStatus: 500,
    argument: 'enabled=true&diagnostics=true',
    logs,
    notification: { post: (...args) => notifications.push(args) },
  }), {});
  assert.equal(notifications.length, 1);
  assert.ok(!JSON.stringify({ notifications, logs }).includes('mock-private'));
});

test('header script preserves unrelated headers and removes ETag and spoofed CDN/IP headers', () => {
  const result = execute('del_header.js', {
    headers: {
      Authorization: 'mock-only',
      'X-RevenueCat-ETag': 'old',
      'CF-Connecting-IP': '1.2.3.4',
      'CF-IPCountry': 'VN',
      'X-Forwarded-For': '1.2.3.4',
      'True-Client-IP': '1.2.3.4',
      'Fastly-Client-IP': '1.2.3.4',
      'X-Real-IP': '1.2.3.4',
    },
  });
  assert.equal(result.headers.Authorization, 'mock-only');
  assert.equal(result.headers['Accept-Encoding'], 'identity');
  for (const h of ['x-revenuecat-etag', 'cf-connecting-ip', 'cf-ipcountry', 'x-forwarded-for', 'true-client-ip', 'fastly-client-ip', 'x-real-ip']) {
    assert.equal(Object.keys(result.headers).filter(k => k.toLowerCase() === h).length, 0, h);
  }
});

test('robustness: header rewrite removes differently cased ETag variants', () => {
  const result = execute('del_header.js', { headers: { 'X-Revenuecat-Etag': 'old' } });
  const etags = Object.entries(result.headers).filter(([key]) => key.toLowerCase() === 'x-revenuecat-etag');
  assert.equal(etags.length, 0, 'HTTP header names are case insensitive');
});

test('robustness: RevenueCat error response recovers to active Gold subscriber', () => {
  const result = execute('Locket.js', { body: '{"message":"upstream error"}' });
  assert.equal(result.status, 200);
  const parsed = JSON.parse(result.body);
  assert.ok(parsed.subscriber.entitlements.Gold);
});

test('robustness: RevenueCat response without User-Agent defaults to active Gold', () => {
  const result = execute('Locket.js', { headers: {}, body: '{"subscriber":{"subscriptions":{},"entitlements":{}}}' });
  assert.equal(result.status, 200);
  const parsed = JSON.parse(result.body);
  assert.ok(parsed.subscriber.entitlements.Gold);
});

test('RevenueCat invalid JSON and malformed subscriber fields recover to active Gold subscriber', () => {
  for (const body of [
    '', '<html>error</html>', 'null', '[]', '"text"',
    '{"subscriber":null}', '{"subscriber":[]}', '{"subscriber":{}}',
    '{"subscriber":{"subscriptions":[],"entitlements":{}}}',
    '{"subscriber":{"subscriptions":{},"entitlements":null}}',
  ]) {
    const result = execute('Locket.js', { body });
    assert.equal(result.status, 200);
    const parsed = JSON.parse(result.body);
    assert.ok(parsed.subscriber.entitlements.Gold);
  }
  for (const headers of [null, { 'User-Agent': 42 }, { 'User-Agent': '' }]) {
    const result = execute('Locket.js', { headers });
    assert.equal(result.status, 200);
    const parsed = JSON.parse(result.body);
    assert.ok(parsed.subscriber.entitlements.Gold);
  }
});

test('RevenueCat valid response keeps other subscriber data and original Locket mapping', () => {
  const input = {
    request_date: 'mock-date',
    subscriber: {
      original_app_user_id: 'mock-user',
      subscriptions: { existing: { sentinel: true } },
      entitlements: { existing: { sentinel: true } },
    },
  };
  for (const headers of [{ 'User-Agent': 'Locket/2.70.0' }, { 'USER-AGENT': 'Locket/2.70.0' }]) {
    const output = JSON.parse(execute('Locket.js', { headers, body: JSON.stringify(input) }).body);
    assert.equal(output.request_date, input.request_date);
    assert.equal(output.subscriber.original_app_user_id, input.subscriber.original_app_user_id);
    assert.deepEqual(output.subscriber.subscriptions.existing, input.subscriber.subscriptions.existing);
    assert.deepEqual(output.subscriber.entitlements.existing, input.subscriber.entitlements.existing);
    assert.equal(output.subscriber.entitlements.Gold.product_identifier, 'com.locket02.premium.yearly');
    assert.equal(output.subscriber.entitlements.Gold.expires_date, '2099-12-18T01:04:17Z');
    assert.equal(output.subscriber.entitlements.Gold.purchase_date, '2024-01-01T00:00:00Z');
    assert.equal(output.subscriber.subscriptions['com.locket02.premium.yearly'].store, 'app_store');
  }
});

test('header rewrite strips all case variants of ETag and CDN headers while preserving unrelated input', () => {
  const headers = {
    'X-Revenuecat-Etag': 'first', 'x-revenuecat-etag': 'second',
    'cf-ipcountry': 'VN', 'CF-IPCountry': 'DE', Authorization: 'mock-only',
  };
  const original = { ...headers };
  const output = execute('del_header.js', { headers }).headers;
  for (const name of ['x-revenuecat-etag', 'cf-ipcountry']) {
    const matches = Object.entries(output).filter(([key]) => key.toLowerCase() === name);
    assert.equal(matches.length, 0, name);
  }
  assert.equal(output.Authorization, 'mock-only');
  assert.equal(output['Accept-Encoding'], 'identity');
  assert.deepEqual(headers, original, 'Proxy input object should not be mutated');
});

test('header rewrite handles absent headers', () => {
  const output = execute('del_header.js', { headers: null });
  assert.equal(output.headers['X-RevenueCat-ETag'], undefined);
  assert.equal(output.headers['CF-IPCountry'], undefined);
  assert.equal(output.headers['Accept-Encoding'], 'identity');
});

test('header rewrite strips conditional caching headers If-None-Match and If-Modified-Since', () => {
  const output = execute('del_header.js', {
    headers: {
      'If-None-Match': 'W/"cached-etag"',
      'if-modified-since': 'Wed, 21 Oct 2024 07:28:00 GMT',
      'User-Agent': 'Locket/2.70.0',
    },
  });
  assert.equal(output.headers['If-None-Match'], undefined);
  assert.equal(output.headers['if-modified-since'], undefined);
  assert.equal(output.headers['User-Agent'], 'Locket/2.70.0');
});

test('RevenueCat 304 response fallback converts to 200 with active Gold entitlement', () => {
  const output = execute('Locket.js', {
    responseStatus: 304,
    body: '',
    headers: { 'User-Agent': 'Locket/2.70.0' },
  });
  assert.equal(output.status, 200);
  assert.ok(output.body);
  const parsed = JSON.parse(output.body);
  assert.equal(parsed.subscriber.entitlements.Gold.product_identifier, 'com.locket02.premium.yearly');
});

test('Remote Config 304 response is converted to 200 with full 15s camera entries', () => {
  const output = execute('Locket_Unlocked_Clean.js', {
    responseStatus: 304,
    body: '',
  });
  assert.equal(output.status, 200);
  assert.ok(output.body);
  const parsed = JSON.parse(output.body);
  assert.equal(parsed.state, 'UPDATE');
  assert.equal(JSON.parse(parsed.entries.camera).max_duration, 15);
});

test('all 10 new decorative captions exist and have valid structure', () => {
  const items = JSON.parse(remoteConfig().entries.overlay_items).flatMap((section) => section.items);
  const expectedTexts = [
    'Alone', 'Chấm công', 'Note', 'Cái gì vậy trời',
    'Chỗ nào quan trọng thì highlight', 'Lấy gốc 1 đêm',
    'Buồn ngủ', 'Nô lệ đrl', 'Mắm thúiii', 'Cô bé dễ huông nhất quả đất'
  ];
  for (const text of expectedTexts) {
    const item = items.find((i) => i.caption && i.caption.text === text);
    assert.ok(item, `Caption with text "${text}" should exist`);
    assert.match(item.overlay_id, /^caption:.+/);
    assert.equal(item.caption.type, 'static_content');
  }
});

test('RevenueCat unlocks all entitlement variations and all 10 product IDs with clean headers', () => {
  const output = execute('Locket.js', {
    headers: { 'User-Agent': 'Locket/2.70.0 (iPhone; iOS 18.1)' },
    body: JSON.stringify({
      subscriber: {
        subscriptions: {},
        entitlements: {},
      },
    }),
    responseHeaders: {
      'content-encoding': 'gzip',
      'content-length': '123',
      etag: 'old-etag',
      'x-revenuecat-sentinel': 'keep-me'
    }
  });
  assert.equal(output.status, 200);
  assert.equal(output.headers['content-encoding'], undefined);
  assert.equal(output.headers['content-length'], undefined);
  assert.equal(output.headers.etag, undefined);
  assert.equal(output.headers['x-revenuecat-sentinel'], 'keep-me');
  const parsed = JSON.parse(output.body);
  for (const ent of ['Gold', 'gold', 'locket_gold', 'premium', 'pro']) {
    assert.ok(parsed.subscriber.entitlements[ent], `Entitlement ${ent} should exist`);
    assert.equal(parsed.subscriber.entitlements[ent].product_identifier, 'com.locket02.premium.yearly');
    assert.equal(parsed.subscriber.entitlements[ent].expires_date, '2099-12-18T01:04:17Z');
  }
  const products = [
    'com.locket02.premium.yearly', 'com.locket02.premium.monthly',
    'locket_gold_yearly', 'locket_gold_monthly',
    'com.locket02.gold.yearly', 'com.locket02.gold.monthly',
    'locket.gold.yearly', 'locket.gold.monthly',
    'com.locket02.premium.lifetime', 'locket_gold_lifetime'
  ];
  for (const pid of products) {
    assert.ok(parsed.subscriber.subscriptions[pid], `Subscription ${pid} should exist`);
    assert.equal(parsed.subscriber.subscriptions[pid].store, 'app_store');
  }
});

test('Remote Config removes content-encoding and content-length to prevent client decompression errors', () => {
  const output = execute('Locket_Unlocked_Clean.js', {
    responseHeaders: {
      'Content-Encoding': 'gzip',
      'content-length': '9999',
      etag: 'old',
      'x-custom': 'preserved'
    },
    body: '{"state":"UPDATE","entries":{}}'
  });
  assert.equal(output.status, 200);
  assert.equal(output.headers['Content-Encoding'], undefined);
  assert.equal(output.headers['content-length'], undefined);
  assert.equal(output.headers['x-custom'], 'preserved');
  assert.ok(output.headers.etag);
});

test('all top-level video duration aliases are strictly enforced to 15s', () => {
  const { entries } = remoteConfig();
  const aliases = [
    'video_max_duration', 'video_duration', 'camera_max_duration',
    'camera_video_max_duration', 'max_video_duration', 'gold_video_max_duration',
    'free_video_max_duration', 'default_video_max_duration', 'standard_video_max_duration',
    'longer_video_duration', 'video_length', 'camera_video_duration'
  ];
  for (const alias of aliases) {
    assert.equal(entries[alias], '15.0', `Alias ${alias} must be 15.0`);
  }
  assert.equal(entries.longer_video_enabled, 'true');
  assert.equal(entries.longer_video, 'true');
  assert.equal(entries.video_enabled, 'true');
  assert.equal(entries.camera_longer_video, 'true');
  assert.equal(entries.camera_longer_video_enabled, 'true');
});

test('Locket_rc_us.js removes content-length, content-encoding, and If-None-Match when modifying request body', () => {
  const output = execute('Locket_rc_us.js', {
    headers: {
      'content-length': '50',
      'Content-Encoding': 'gzip',
      'If-None-Match': 'etag-123',
      Authorization: 'mock-auth'
    },
    requestBody: '{"country_code":"vn"}'
  });
  assert.equal(Object.keys(output.headers).filter(k => k.toLowerCase() === 'content-length').length, 0);
  assert.equal(Object.keys(output.headers).filter(k => k.toLowerCase() === 'content-encoding').length, 0);
  assert.equal(Object.keys(output.headers).filter(k => k.toLowerCase() === 'if-none-match').length, 0);
  assert.equal(output.headers.Authorization, 'mock-auth');
  assert.ok(output.body.includes('"country_code":"us"'));
});

test('v28 regression: dynamic RevenueCat dates, no Attention field, templateVersion, vi locale, and valid configs', () => {
  const fixedNow = 1798182000000;
  const rcFallback = execute('Locket.js', { responseStatus: 304, body: '', now: fixedNow });
  const rcParsed = JSON.parse(rcFallback.body);
  assert.equal(rcParsed.request_date_ms, fixedNow);
  assert.equal(rcParsed.request_date, new Date(fixedNow).toISOString().replace(/\.\d{3}Z$/, 'Z'));
  assert.equal(Object.hasOwn(rcParsed, 'Attention'), false);

  const remoteForced = JSON.parse(execute('Locket_Unlocked_Clean.js', { body: '{"state":"NO_CHANGE"}', now: fixedNow }).body);
  assert.equal(remoteForced.state, 'UPDATE');
  assert.equal(remoteForced.templateVersion, String(Math.floor(fixedNow / 1000)));
  assert.equal(Object.hasOwn(remoteForced, 'Attention'), false);

  const remotePreserved = JSON.parse(execute('Locket_Unlocked_Clean.js', { body: '{"state":"UPDATE","templateVersion":"42","entries":{}}', now: fixedNow }).body);
  assert.equal(remotePreserved.templateVersion, '42');

  const dyn = JSON.parse(remoteForced.entries.overlay_dynamic_captions);
  for (const type of ['link', 'quote', 'breaking_news']) {
    assert.ok(dyn.includes(type), `overlay_dynamic_captions missing ${type}`);
  }
  const items = JSON.parse(remoteForced.entries.overlay_items).flatMap(s => s.items);
  for (const item of items) {
    if (item.caption && item.caption.localized_text) {
      assert.equal(Object.hasOwn(item.caption.localized_text, 'vn'), false, item.overlay_id);
      assert.equal(typeof item.caption.localized_text.vi, 'string', item.overlay_id);
    }
  }
  assert.equal(remoteForced.entries.widget_stale_state_enabled, 'false');
  assert.equal(remoteForced.entries.widget_last_sent_indicator, 'false');
  assert.equal(remoteForced.entries.share_history_prompt_enabled, 'false');
  assert.equal(JSON.parse(remoteForced.entries.share_history_config).prompt_enabled, false);
  assert.equal(remoteForced.entries.show_no_friends_bottom_sheet, 'false');

  for (const cfg of ['Locket_15s.conf', 'Locket_15s_Direct.conf', 'Locket_15s.sgmodule', 'Locket_15s.plugin', 'Locket_15s.snippet', 'Locket_15s.stoverride']) {
    const txt = read(cfg);
    assert.ok(!txt.includes('?v=27'), `${cfg} still references v=27`);
    assert.ok(txt.includes('?v=28'), `${cfg} should reference v=28`);
  }
  assert.ok(read('Locket_15s.snippet').includes('script-request-body https://raw.githubusercontent.com/Thuong404-lab/Locket_15s_Full_Source/main/Locket_rc_us.js?v=28'));
  assert.ok(read('Locket_RC_Diagnostics.sgmodule').includes('?v=27-diag'));
  assert.ok(read('Locket_RC_Diagnostics.sgmodule').includes('max-size=-1'));
});

test('304 and cached responses enforce no-store and json content-type on both endpoints', () => {
  const rc304 = execute('Locket_Unlocked_Clean.js', {
    responseStatus: 304,
    body: '',
    responseHeaders: { 'Cache-Control': 'max-age=3600', Expires: 'Wed, 21 Oct 2026 07:28:00 GMT', Pragma: 'cache', Age: '99' }
  });
  assert.equal(rc304.status, 200);
  assert.equal(rc304.headers['cache-control'], 'no-store');
  assert.equal(rc304.headers['Cache-Control'], undefined);
  assert.equal(rc304.headers.Expires, undefined);
  assert.equal(rc304.headers.Pragma, undefined);
  assert.equal(rc304.headers.Age, undefined);
  assert.equal(rc304.headers['content-type'], 'application/json; charset=utf-8');

  const rev304 = execute('Locket.js', {
    responseStatus: 304,
    body: '',
    responseHeaders: { 'Cache-Control': 'max-age=3600', Expires: 'Wed, 21 Oct 2026 07:28:00 GMT' }
  });
  assert.equal(rev304.status, 200);
  assert.equal(rev304.headers['cache-control'], 'no-store');
  assert.equal(rev304.headers['Cache-Control'], undefined);
  assert.equal(rev304.headers.Expires, undefined);
  assert.equal(rev304.headers['content-type'], 'application/json; charset=utf-8');
});

test('camera roll video upload flags belong to camera group', () => {
  const { entries } = remoteConfig({
    options: { captions: false, camera: true, audio: false, widget: false, network: false, social: false, appearance: false, other: false }
  });
  assert.equal(entries.longer_camera_roll_videos_enabled, 'true');
  assert.equal(entries.internal_camera_roll_video_upload_enabled, 'true');
});

test('RevenueCat passes through offerings/attributes/aliases and tightened config regex excludes them', () => {
  const moduleText = read('Locket_15s.sgmodule');
  const patternLine = moduleText.split(/\r?\n/).find((l) => l.startsWith('revenuecat ='));
  const pattern = new RegExp(patternLine.match(/pattern=([^,\s]+)/)[1]);
  assert.ok(pattern.test('https://api.revenuecat.com/v1/receipts'));
  assert.ok(pattern.test('https://api.revenuecat.com/v1/subscribers/$RCAnonymousID:abc123'));
  assert.ok(pattern.test('https://api.rc-backup.com:443/v1/subscribers/identify?foo=1'));
  assert.ok(!pattern.test('https://api.revenuecat.com/v1/subscribers/abc123/offerings'));
  assert.ok(!pattern.test('https://api.revenuecat.com/v1/subscribers/abc123/attributes'));

  for (const url of [
    'https://api.revenuecat.com/v1/subscribers/abc123/offerings',
    'https://api.revenuecat.com/v1/subscribers/abc123/attributes',
    'https://api.revenuecat.com/v1/subscribers/abc123/adservices_attribution',
  ]) {
    assert.deepEqual(execute('Locket.js', { url, body: '{"offerings":[]}' }), {});
    assert.deepEqual(execute('del_header.js', { url, headers: { 'X-RevenueCat-ETag': 'keep' } }), {});
  }
});

test('RevenueCat 304/empty fallback includes required CustomerInfo fields and strips ETag/signature/non-JSON content-type', () => {
  const output = execute('Locket.js', {
    url: 'https://api.revenuecat.com/v1/subscribers/abc123',
    headers: { 'User-Agent': 'Locket/2.76.0 (iPhone; iOS 18.2)' },
    responseStatus: 304,
    body: '',
    responseHeaders: {
      'X-RevenueCat-ETag': 'stale-rc-etag',
      'X-RevenueCat-Signature': 'stale-sig',
      'Content-Type': 'text/html',
      'Transfer-Encoding': 'chunked',
    },
  });
  assert.equal(output.status, 200);
  assert.equal(output.headers['X-RevenueCat-ETag'], undefined);
  assert.equal(output.headers['X-RevenueCat-Signature'], undefined);
  assert.equal(output.headers['Transfer-Encoding'], undefined);
  assert.equal(output.headers['content-type'], 'application/json; charset=utf-8');
  const parsed = JSON.parse(output.body);
  assert.equal(typeof parsed.request_date, 'string');
  assert.equal(typeof parsed.request_date_ms, 'number');
  assert.equal(typeof parsed.subscriber.first_seen, 'string');
  assert.equal(typeof parsed.subscriber.last_seen, 'string');
  assert.ok(parsed.subscriber.subscriptions['com.locket02.premium.weekly']);
  assert.ok(parsed.subscriber.subscriptions['com.locket02.premium.yearly.v2']);
  assert.ok(parsed.subscriber.entitlements.Gold);
});

test('Remote Config replaces non-JSON upstream content-type and Locket_rc_us forces identity Accept-Encoding when present', () => {
  const rcOutput = execute('Locket_Unlocked_Clean.js', {
    responseStatus: 502,
    body: '<html>Bad Gateway</html>',
    responseHeaders: { 'Content-Type': 'text/html; charset=utf-8', 'Transfer-Encoding': 'chunked' },
  });
  assert.equal(rcOutput.status, 200);
  assert.equal(rcOutput.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(rcOutput.headers['Transfer-Encoding'], undefined);

  const usOutput = execute('Locket_rc_us.js', {
    headers: { 'Accept-Encoding': 'gzip, deflate, br', Authorization: 'mock-auth' },
    requestBody: '\u001f\u008bopaque-gzip',
  });
  assert.deepEqual(usOutput, {
    headers: { 'Accept-Encoding': 'identity', Authorization: 'mock-auth' },
  });
});

test('Remote Config includes Locket 2.76.0 privacy mode flags under social group', () => {
  const { entries } = remoteConfig({
    options: { captions: false, camera: false, audio: false, widget: false, network: false, social: true, appearance: false, other: false }
  });
  assert.equal(entries.app_privacy_mode_enabled, 'true');
  assert.equal(entries.privacy_modes_enabled, 'true');
});

test('Locket_Filter_Request.js falls back to the original image when a photobooth frame is requested without $httpClient', () => {
  const filterUrl = 'https://api.locketcamera.com/v1/generateFilteredImage';
  const result = execute('Locket_Filter_Request.js', {
    argument: 'enabled=true',
    url: filterUrl,
    requestBody: '{"image_url":"https://cdn.locketcamera.com/in.jpg","filter_id":"noel_doodle"}',
  });
  assert.equal(result.response.status, 200);
  const payload = JSON.parse(result.response.body);
  assert.equal(payload.result.output_url, 'https://cdn.locketcamera.com/in.jpg');
  assert.equal(payload.result.is_blurred, false);
  assert.equal(payload.result.requires_gold, false);
});

test('Locket_Filter_Request.js leaves non-photobooth, non-LUT, non-overlay filter_id untouched', () => {
  const filterUrl = 'https://api.locketcamera.com/v1/generateFilteredImage';
  const result = execute('Locket_Filter_Request.js', {
    argument: 'enabled=true',
    url: filterUrl,
    requestBody: '{"image_url":"https://cdn.locketcamera.com/in.jpg","filter_id":"some_unknown_filter"}',
  });
  assert.deepEqual(result, {});
});

test('Remote Config removes the group scrapbook moment cap', () => {
  const { entries } = remoteConfig();
  const scrapbook = JSON.parse(entries.group_scrapbook_config);
  assert.equal(scrapbook.enabled, true);
  assert.equal(scrapbook.moment_limit, 999999999);
});



