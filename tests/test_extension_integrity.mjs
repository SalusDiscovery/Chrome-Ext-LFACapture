#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const hk = require('../app/js/hotkey-util.js');
const fmt = require('../app/js/row-formatter.js');

// 1. Verify Manifest V3 structure and all referenced files exist
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.ok(manifest.permissions.includes('sidePanel'));
assert.ok(manifest.permissions.includes('clipboardWrite'));
assert.ok(manifest.content_security_policy.extension_pages.includes("'wasm-unsafe-eval'"));
assert.ok(fs.existsSync(path.join(ROOT, manifest.side_panel.default_path)), 'side_panel default_path must exist');
assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)), 'service worker must exist');

for (const sz of ['16', '48', '128']) {
  assert.ok(fs.existsSync(path.join(ROOT, manifest.icons[sz])), `icon ${sz} must exist`);
}
for (const cs of manifest.content_scripts) {
  assert.equal(cs.all_frames, true, 'content script must enable all_frames for Excel Web iframes');
  for (const jsFile of cs.js) {
    assert.ok(fs.existsSync(path.join(ROOT, jsFile)), `content script ${jsFile} must exist`);
  }
}

// 2. Verify all vendored fia WASM + JS SDK files exist
for (const rel of [
  'app/vendor/fia/dist/lfa_computer.js',
  'app/vendor/fia/dist/lfa_computer.wasm',
  'app/vendor/fia/js/fia-camera-source.js',
  'app/vendor/fia/js/fia-viewport.js',
  'app/vendor/fia/js/fia-overlay.js',
  'app/vendor/fia/js/fia-plot.js',
  'app/vendor/fia/js/fia-stream.js',
  'app/vendor/fia/js/fia-worker.js',
  'app/vendor/fia/VERSION.json'
]) {
  assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing vendored dependency: ${rel}`);
}

// 3. Verify Hotkey matcher presets (Shift+Space, Shift+Enter, F8, F9, custom)
assert.equal(hk.matchesHotkey({ code: 'Space', key: ' ', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false }, hk.DEFAULT_HOTKEY), true);
assert.equal(hk.matchesHotkey({ code: 'Space', key: ' ', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }, hk.DEFAULT_HOTKEY), false);
const shiftEnter = hk.PRESETS.find((p) => p.id === 'shift_enter');
assert.equal(hk.matchesHotkey({ code: 'Enter', key: 'Enter', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false }, shiftEnter), true);
const custom = hk.eventToHotkey({ code: 'KeyQ', key: 'q', shiftKey: true, ctrlKey: false, altKey: true, metaKey: false });
assert.equal(custom.label, 'Alt+Shift+Q');

// 4. End-to-End smoke test: instantiate real vendored lfa_computer.wasm and pass its real output through LFARowFormatter!
const createFiaLfaModule = require('../app/vendor/fia/dist/lfa_computer.js');
const mod = await createFiaLfaModule();
const handle = mod._fia_lfa_create();
assert.ok(handle !== 0, 'WASM LfaComputer handle must instantiate cleanly');

// Render a crisp synthetic horizontal strip with Control at x=416 (0.65 dot) and Test ~86 px (~5.5 mm) left
const W = 640, H = 480;
const rgba = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    let r = 38, g = 42, b = 48; // dark lab bench
    const inStrip = x >= 166 && x <= 536 && y >= 205 && y <= 275;
    if (inStrip) {
      r = 242; g = 242; b = 240;
      const dC = Math.abs(x - 416); // 65% along axis (Control dot!)
      const dT = Math.abs(x - 330); // ~86 px left of Control (~5.5 mm)
      const cInk = Math.exp(-0.5 * (dC / 5.0) ** 2);
      const tInk = 0.85 * Math.exp(-0.5 * (dT / 5.5) ** 2);
      const ink = Math.max(cInk, tInk);
      r = Math.round(r - ink * 45);
      g = Math.round(g - ink * 185); // strong green absorbance for magenta
      b = Math.round(b - ink * 70);
    }
    rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
  }
}

const cfgStr = JSON.stringify({
  registration_mode: 'guide_assisted',
  guide_orientation: 'landscape',
  local_bg_mode: 'warrick',
  rolling_frames: 1,
  compute_auc: true
});
const cfgPtr = mod._fia_alloc(cfgStr.length + 1);
mod.stringToUTF8(cfgStr, cfgPtr, cfgStr.length + 1);
assert.equal(mod._fia_configure(handle, cfgPtr), 1);
mod._fia_free(cfgPtr);

const imgPtr = mod._fia_alloc(rgba.length);
mod.HEAPU8.set(rgba, imgPtr);
const jsonPtr = mod._fia_compute_rgba(handle, imgPtr, W, H, 1, 100.0, 0, 256);
const packet = JSON.parse(mod.UTF8ToString(jsonPtr));

// Pull exact binary Float32Array vectors just like fia-worker.js
const vectors = {};
const vc = mod._fia_result_vector_count(handle);
for (let i = 0; i < vc; i++) {
  const name = mod.UTF8ToString(mod._fia_result_vector_name(handle, i));
  const len = mod._fia_result_vector_length(handle, i);
  const ptr = mod._fia_result_vector_ptr(handle, i);
  vectors[name] = new Float32Array(mod.HEAPF32.buffer, ptr, len).slice();
}

mod._fia_free(imgPtr);
mod._fia_destroy(handle);

assert.equal(packet.status.ok, true, `WASM should detect synthetic strip cleanly: ${packet.status.message}`);
assert.ok(packet.data.control.signal > 80, `Control peak expected >80, got ${packet.data.control.signal}`);
assert.ok(packet.data.lines[0].signal > 60, `Test peak expected >60, got ${packet.data.lines[0].signal}`);

const spanOpts = { pxTestSide: 150, pxOtherSide: 45, vectorSource: 'smooth', seqNum: 1 };
const headers = fmt.buildHeaderColumns(packet, spanOpts);
const row = fmt.formatRowTsv(packet, vectors, spanOpts);
const markerIdx = headers.indexOf('Vector_Marker');
const vecIdx = headers.indexOf('Profile_Vector');
assert.equal(markerIdx, headers.length - 2, 'Constant header row must end with Vector_Marker, Profile_Vector');
assert.equal(vecIdx, headers.length - 1, 'Profile_Vector must follow Vector_Marker');
assert.equal(row.cols[markerIdx], '*', 'Data row must place "*" at Vector_Marker');
assert.equal(row.cols.length, headers.length, 'Header and data row must have identical fixed column count');

const unpacked = fmt.parsePackedVectorCell(row.cols[vecIdx]);
const actualTestPx = parseInt(row.cols[headers.indexOf('Px_Test_Side')], 10);
assert.ok(unpacked && unpacked[actualTestPx] > 80, `px_0 (${unpacked && unpacked[actualTestPx]}) must sit right on the Control peak!`);

const advice = fmt.evaluateSpanSuggestion(packet, vectors, { pxTestSide: 50, pxOtherSide: 45 });
assert.equal(advice.shouldAlert, true, 'Span advisor must catch 50 px clipping real Test peak at ~94 px!');

console.log(`[PASS] Extension integrity + live vendored WASM -> raw pixel TSV E2E passed! (C=${packet.data.control.signal.toFixed(1)}, T_A=${packet.data.lines[0].signal.toFixed(1)}, cols=${row.cols.length}, suggestedTestPx=${advice.suggestedTestSide})`);
