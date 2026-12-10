#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fmt = require('../app/js/row-formatter.js');
const pin = require('../app/js/pin-gate.js');

function makeSyntheticFixture({ flipped = false, len = 300, idxC = 220, ppm = 15.0, multiLine = false } = {}) {
  const x_mm = new Float32Array(len);
  const smooth = new Float32Array(len);
  const sig_rel = new Float32Array(len);
  const raw = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    x_mm[i] = (i - idxC) / ppm;
    // Distinctive deterministic values so zero-interpolation index equality is strictly provable!
    smooth[i] = 100 + i * 0.25;
    sig_rel[i] = 200 + i * 0.5;
    raw[i] = 50 + i;
  }

  const dirSign = flipped ? 1 : -1;
  const lines = [
    {
      id: 'T_A',
      signal: 185.4,
      ratio_to_control: 1.072,
      auc: 4120.5,
      auc_ratio_to_control: 1.151,
      expected_x_mm: dirSign * 5.5,
      peak_x_mm: dirSign * 7.2,
      left_x_mm: flipped ? 6.0 : -8.5,
      right_x_mm: flipped ? 8.5 : -6.0,
      snr: 245.3,
      confidence: 0.94
    }
  ];
  if (multiLine) {
    lines.push({
      id: 'T_B',
      signal: 42.1,
      ratio_to_control: 0.243,
      auc: 980.0,
      auc_ratio_to_control: 0.274,
      expected_x_mm: dirSign * 9.5,
      peak_x_mm: dirSign * 9.6,
      left_x_mm: flipped ? 8.8 : -10.5,
      right_x_mm: flipped ? 10.5 : -8.8,
      snr: 62.0,
      confidence: 0.88
    });
  }

  const packet = {
    schema_version: '1.0',
    status: { state: 'locked', ok: true, stable: true, confidence: 0.98 },
    data: {
      device_id: '0427',
      pose: {
        valid: true,
        px_per_mm: ppm,
        control_norm_x: idxC / len
      },
      quality: {
        focus_var: 52.1,
        glare_fraction: 0.0,
        bg_noise_mad: 0.19,
        rolling_buffer_count: 9,
        rolling_target: 9,
        rolling_culled: 1
      },
      control: {
        id: 'C',
        signal: 173.0,
        auc: 3580.0,
        peak_x_mm: 0.0,
        left_x_mm: -1.1,
        right_x_mm: 1.1
      },
      lines
    }
  };

  return { packet, vectors: { x_mm, smooth, sig_rel, raw } };
}

// 1. Standard orientation (Test on left of Control): exact zero-interpolation check
{
  const { packet, vectors } = makeSyntheticFixture({ flipped: false, len: 300, idxC: 220, ppm: 15.0 });
  const opts = { pxTestSide: 160, pxOtherSide: 50, vectorSource: 'smooth', seqNum: 7 };
  const headers = fmt.buildHeaderColumns(packet, opts);
  const row = fmt.formatRowTsv(packet, vectors, opts);

  const markerIdx = headers.indexOf('Vector_Marker');
  const vecIdx = headers.indexOf('Profile_Vector');
  assert.equal(markerIdx, headers.length - 2, 'Constant header row must end with Vector_Marker, Profile_Vector');
  assert.equal(vecIdx, headers.length - 1, 'Profile_Vector must follow Vector_Marker');
  assert.equal(row.cols[markerIdx], '*', 'Data row must place "*" at Vector_Marker');
  assert.equal(row.cols.length, headers.length, 'Header and data row must have identical fixed column count');
  assert.deepEqual(
    headers.slice(0, 6),
    ['T_Peak', 'C_Peak', 'TC_Peak', 'T_AUC', 'C_AUC', 'TC_AUC'],
    'Critical analytical KPIs must come first in exact order'
  );
  assert.equal(row.cols[0], '185.40', 'Col 0 must be T_Peak');
  assert.equal(row.cols[1], '173.00', 'Col 1 must be C_Peak');
  assert.equal(row.cols[2], '1.072', 'Col 2 must be TC_Peak (T/C peak ratio)');
  assert.equal(row.cols[3], '4120.5', 'Col 3 must be T_AUC');
  assert.equal(row.cols[4], '3580.0', 'Col 4 must be C_AUC');
  assert.equal(row.cols[5], '1.151', 'Col 5 must be TC_AUC (T/C AUC ratio)');
  assert.equal(headers[6], 'DeviceID', 'Col 6 must be DeviceID right before CaptureID');
  assert.equal(row.cols[6], '0427', 'DeviceID column must carry decoded 4-digit barcode ID');

  const unpacked = fmt.parsePackedVectorCell(row.cols[vecIdx]);
  const actualTestPx = parseInt(row.cols[headers.indexOf('Px_Test_Side')], 10);
  assert.equal(actualTestPx, opts.pxTestSide);
  assert.equal(unpacked.length, opts.pxTestSide + 1 + opts.pxOtherSide);
  assert.equal(unpacked[actualTestPx].toFixed(2), vectors.smooth[220].toFixed(2), 'px_0 must equal exact uninterpolated smooth[idxC]');
  assert.equal(unpacked[actualTestPx - 100].toFixed(2), vectors.smooth[120].toFixed(2), 'px_-100 must equal exact smooth[idxC - 100]');
  assert.equal(unpacked[actualTestPx + 40].toFixed(2), vectors.smooth[260].toFixed(2), 'px_+40 must equal exact smooth[idxC + 40]');

  // Peak & shoulder pixel coordinates align 1:1 with vector indices
  assert.equal(row.cols[headers.indexOf('T_A_Peak_px')], (-7.2 * 15.0).toFixed(1));
  assert.equal(row.cols[headers.indexOf('T_A_Left_px')], (-8.5 * 15.0).toFixed(1));
  assert.equal(row.cols[headers.indexOf('T_A_Right_px')], (-6.0 * 15.0).toFixed(1));
}

// 2. 180-degree Flipped Strip (Test on right of Control): still zero-interpolation AND Test is negative!
{
  const { packet, vectors } = makeSyntheticFixture({ flipped: true, len: 300, idxC: 80, ppm: 15.0 });
  const opts = { pxTestSide: 160, pxOtherSide: 50, vectorSource: 'smooth' };
  const headers = fmt.buildHeaderColumns(packet, opts);
  const row = fmt.formatRowTsv(packet, vectors, opts);

  const markerIdx = headers.indexOf('Vector_Marker');
  const vecIdx = headers.indexOf('Profile_Vector');
  const unpacked = fmt.parsePackedVectorCell(row.cols[vecIdx]);
  const actualTestPx = parseInt(row.cols[headers.indexOf('Px_Test_Side')], 10);
  assert.equal(row.cols[markerIdx], '*');
  assert.equal(row.cols.length, headers.length);
  assert.equal(unpacked[actualTestPx].toFixed(2), vectors.smooth[80].toFixed(2), 'Flipped px_0 == smooth[80]');
  assert.equal(unpacked[actualTestPx - 100].toFixed(2), vectors.smooth[180].toFixed(2), 'Flipped px_-100 walks RIGHT into Test side');
  assert.equal(unpacked[actualTestPx + 40].toFixed(2), vectors.smooth[40].toFixed(2), 'Flipped px_+40 walks LEFT into Other side');
  // Peak & shoulder markers also canonically negative on Test side, with left <= right!
  assert.equal(row.cols[headers.indexOf('T_A_Peak_px')], (-7.2 * 15.0).toFixed(1));
  assert.equal(row.cols[headers.indexOf('T_A_Left_px')], (-8.5 * 15.0).toFixed(1));
  assert.equal(row.cols[headers.indexOf('T_A_Right_px')], (-6.0 * 15.0).toFixed(1));
}

// 3. Multi-line preset (T_A + T_B) parity + zero blank padding when max span exceeds available strip!
{
  const { packet, vectors } = makeSyntheticFixture({ flipped: false, len: 260, idxC: 210, ppm: 15.0, multiLine: true });
  const opts = { pxTestSide: 220, pxOtherSide: 70, vectorSource: 'sig_rel' };
  const headers = fmt.buildHeaderColumns(packet, opts);
  const row = fmt.formatRowTsv(packet, vectors, opts);

  const markerIdx = headers.indexOf('Vector_Marker');
  const vecIdx = headers.indexOf('Profile_Vector');
  const unpacked = fmt.parsePackedVectorCell(row.cols[vecIdx]);
  const actualTestPx = parseInt(row.cols[headers.indexOf('Px_Test_Side')], 10);
  const actualOtherPx = parseInt(row.cols[headers.indexOf('Px_Other_Side')], 10);
  assert.equal(row.cols[markerIdx], '*');
  assert.equal(row.cols.length, headers.length);
  assert.ok(headers.includes('T_B_Peak_px'), 'Multi-line header should include T_B');
  // Available strip is 210 px test side + 1 control + 49 px other side = 260 px (ZERO blank padding!)
  assert.equal(actualTestPx, 210, 'Px_Test_Side must record exact emitted test-side pixels (no padding)');
  assert.equal(actualOtherPx, 49, 'Px_Other_Side must record exact emitted other-side pixels (no padding)');
  assert.equal(unpacked.length, 260, 'Packed vector must contain exact 260 valid samples with zero padding');
  assert.equal(unpacked[0].toFixed(2), vectors.sig_rel[0].toFixed(2), 'First value must be first real pixel');
  assert.equal(unpacked[actualTestPx].toFixed(2), vectors.sig_rel[210].toFixed(2), 'Control index must equal smooth/sig_rel[idxC]');
}

// 4. Smart Span Advisor: catches clipping, allows generous max span without false empty-cell alerts
{
  const { packet, vectors } = makeSyntheticFixture({ flipped: false, len: 300, idxC: 220, ppm: 15.0 });
  // Too tight on test side (TA_Left_px = -127.5, req ~143 px)
  const clipped = fmt.evaluateSpanSuggestion(packet, vectors, { pxTestSide: 90, pxOtherSide: 45 });
  assert.equal(clipped.shouldAlert, true, 'Should alert when Test shoulder is clipped');
  assert.ok(clipped.suggestedTestSide >= 140, `Suggested test side (${clipped.suggestedTestSide}) should clear Test shoulder`);

  // Generous max span -> no longer alerts because unused padding is trimmed automatically!
  const generous = fmt.evaluateSpanSuggestion(packet, vectors, { pxTestSide: 400, pxOtherSide: 180 });
  assert.equal(generous.shouldAlert, false, 'Generous max span should not alert when zero-padding trim is active');

  // Properly sized -> clean pass!
  const good = fmt.evaluateSpanSuggestion(packet, vectors, { pxTestSide: 170, pxOtherSide: 50 });
  assert.equal(good.shouldAlert, false, `Well-sized span should not alert: ${good.reasons.join('; ')}`);
}

// 5. PIN gate SHA-256 verification
{
  const h = await pin.sha256Hex('2468');
  assert.equal(h.length, 64);
  assert.equal(await pin.verifyPin('2468', h), true);
  assert.equal(await pin.verifyPin('0000', h), false);
}

console.log('[PASS] All Chrome-Ext-LFACapture row-formatter, span-advisor & PIN tests passed!');
