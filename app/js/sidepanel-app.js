/**
 * sidepanel-app.js — Controller for Chrome-Ext-LFACapture (Chrome Side Panel & Standalone Web App).
 */
(function() {
  'use strict';

  const SETTINGS_KEY = 'fia_lfa_capture_settings_v1';
  const HK = window.FIAHotkeyUtil;
  const FMT = window.LFARowFormatter;
  const isExt = Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);

  // Mount optional PIN gate when hosted as a standalone public web URL
  if (window.FIAPinGate) {
    window.FIAPinGate.mountPinGateIfNeeded(window.FIA_PIN_CONFIG);
  }

  // DOM Elements
  const $ = (id) => document.getElementById(id);
  const elStatusBadge = $('statusBadge');
  const elRollingBadge = $('rollingBadge');
  const elHotkeyBadge = $('hotkeyBadge');
  const elBtnHotkeyLabel = $('btnHotkeyLabel');
  const elCamSelect = $('camSelect');
  const elRotateSelect = $('rotateSelect');
  const elBtnStartCam = $('btnStartCam');
  const elBtnLoadPhoto = $('btnLoadPhoto');
  const elPhotoInput = $('photoInput');
  const elVideoStage = $('videoStage');
  const elVideo = $('videoEl');
  const elPhotoCanvas = $('photoCanvas');
  const elOverlayLayer = $('overlayLayer');
  const elStagePlaceholder = $('stagePlaceholder');
  const elLivePlot = $('livePlot');
  const elCapturePlot = $('capturePlot');
  const elCaptureBox = $('captureBox');
  const elBtnCapture = $('btnCapture');
  const elBtnCopyHeader = $('btnCopyHeader');
  const elChkRequireLocked = $('chkRequireLocked');
  const elChkChime = $('chkChime');
  const elColCountLabel = $('colCountLabel');
  const elToast = $('toastBanner');

  // Span alert elements
  const elSpanAlert = $('spanAlert');
  const elSpanAlertReasons = $('spanAlertReasons');
  const elSpanAlertSuggestion = $('spanAlertSuggestion');
  const elBtnApplySpan = $('btnApplySpan');
  const elBtnIgnoreSpan = $('btnIgnoreSpan');

  // Settings elements
  const elHotkeyPreset = $('hotkeyPresetSelect');
  const elBtnRecordHotkey = $('btnRecordHotkey');
  const elInPxTestSide = $('inPxTestSide');
  const elInPxOtherSide = $('inPxOtherSide');
  const elSelVectorSource = $('selVectorSource');
  const elBtnRearmSpan = $('btnRearmSpan');
  const elSelRollingN = $('selRollingN');
  const elSelEsd = $('selEsd');
  const elSelLocalBg = $('selLocalBg');
  const elSelGuide = $('selGuide');
  const elSelCalibration = $('selCalibration');
  const elSelControlSide = $('selControlSide');
  const elSelConjugate = $('selConjugate');
  const elInTestOffset = $('inTestOffset');
  const elInTestSigma = $('inTestSigma');
  const elInMadMult = $('inMadMult');

  // History elements
  const elHistoryCount = $('historyCount');
  const elHistoryList = $('historyList');
  const elBtnCopyAll = $('btnCopyAll');
  const elBtnClearHistory = $('btnClearHistory');

  // Runtime state
  let camera = null;
  let viewport = null;
  let stream = null;
  let camRunning = false;
  let photoMode = false;
  let lastPacket = null;
  let lastVectors = null;
  let captureSeq = 0;
  let sessionCaptures = []; // [{ id, packet, vectors, crop, tsv, headersTsv, summary }]
  let spanCheckDone = false;
  let pendingSpanSuggestion = null;
  let recordingHotkey = false;
  let audioCtx = null;

  const state = {
    hotkey: HK.DEFAULT_HOTKEY,
    pxTestSide: 160,
    pxOtherSide: 50,
    vectorSource: 'smooth',
    requireLocked: true,
    chime: true,
    rotation: 0,
    lfaConfig: {
      registration_mode: 'guide_assisted',
      guide_orientation: 'landscape',
      calibration_mode: 'legacy',
      control_side: 'auto',
      channel: 'G',
      conjugate_color: 'magenta',
      local_bg_mode: 'warrick',
      rolling_frames: 9,
      rolling_outlier_confidence: 0.99,
      test_offset_mm: -5.0,
      test_min_dist_mm: 3.5,
      test_beta_mode_t: 0.2,
      test_use_beta: true,
      test_search_sigma_mm: 1.5,
      min_peak_mad_mult: 0.0,
      compute_auc: true
    }
  };

  // --- Audio feedback (zero external files) ---
  function playChime(ok) {
    if (!state.chime) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      if (ok) {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(1175, now + 0.065);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.17);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.setValueAtTime(190, now + 0.09);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.23);
      }
    } catch (_) {}
  }

  // --- Storage persistence ---
  function saveSettings() {
    const payload = {
      hotkey: state.hotkey,
      pxTestSide: state.pxTestSide,
      pxOtherSide: state.pxOtherSide,
      vectorSource: state.vectorSource,
      requireLocked: state.requireLocked,
      chime: state.chime,
      rotation: state.rotation,
      lfaConfig: state.lfaConfig
    };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
    } catch (_) {}
    if (isExt && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        [SETTINGS_KEY]: payload,
        [HK.STORAGE_KEY]: state.hotkey
      });
    }
  }

  function loadSettings() {
    return new Promise((resolve) => {
      const applyObj = (saved) => {
        if (!saved) return;
        if (saved.hotkey) state.hotkey = saved.hotkey;
        if (Number.isFinite(saved.pxTestSide)) state.pxTestSide = saved.pxTestSide;
        if (Number.isFinite(saved.pxOtherSide)) state.pxOtherSide = saved.pxOtherSide;
        if (saved.vectorSource) state.vectorSource = saved.vectorSource;
        if (typeof saved.requireLocked === 'boolean') state.requireLocked = saved.requireLocked;
        if (typeof saved.chime === 'boolean') state.chime = saved.chime;
        if (Number.isFinite(saved.rotation)) state.rotation = saved.rotation;
        if (saved.lfaConfig) {
          Object.assign(state.lfaConfig, saved.lfaConfig);
          if (state.lfaConfig.test_search_sigma_mm === 3.15) state.lfaConfig.test_search_sigma_mm = 1.5;
          if (state.lfaConfig.test_offset_mm === -5.5) state.lfaConfig.test_offset_mm = -5.0;
        }
      };

      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw) applyObj(JSON.parse(raw));
      } catch (_) {}

      if (isExt && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get([SETTINGS_KEY, HK.STORAGE_KEY], (res) => {
          if (res && res[SETTINGS_KEY]) applyObj(res[SETTINGS_KEY]);
          if (res && res[HK.STORAGE_KEY]) state.hotkey = res[HK.STORAGE_KEY];
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  // --- UI Sync ---
  let toastTimer = null;
  function showToast(ok, text) {
    elToast.className = `toast-banner show ${ok ? 'toast-ok' : 'toast-warn'}`;
    elToast.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      elToast.classList.remove('show');
    }, 3200);
  }

  function updateColCount() {
    const cols = FMT.buildHeaderColumns(lastPacket, {
      pxTestSide: state.pxTestSide,
      pxOtherSide: state.pxOtherSide,
      vectorSource: state.vectorSource
    });
    elColCountLabel.textContent = `${cols.length} cols (${state.pxTestSide}+1+${state.pxOtherSide} px)`;
  }

  function updateHotkeyUI() {
    const lbl = HK.formatHotkeyLabel(state.hotkey);
    elHotkeyBadge.textContent = lbl;
    elBtnHotkeyLabel.textContent = lbl;
    const matchPreset = HK.PRESETS.find((p) => p.label === lbl);
    elHotkeyPreset.value = matchPreset ? matchPreset.id : 'custom';
  }

  function syncInputsFromState() {
    updateHotkeyUI();
    elInPxTestSide.value = String(state.pxTestSide);
    elInPxOtherSide.value = String(state.pxOtherSide);
    elSelVectorSource.value = state.vectorSource;
    elChkRequireLocked.checked = state.requireLocked;
    elChkChime.checked = state.chime;
    elRotateSelect.value = String(state.rotation);

    const cfg = state.lfaConfig;
    elSelRollingN.value = String(cfg.rolling_frames);
    elSelEsd.value = String(cfg.rolling_outlier_confidence);
    elSelLocalBg.value = cfg.local_bg_mode;
    elSelGuide.value = cfg.guide_orientation;
    if (elSelCalibration) elSelCalibration.value = cfg.calibration_mode || 'legacy';
    syncControlSideUI();
    elSelConjugate.value = cfg.conjugate_color;
    elInTestOffset.value = String(cfg.test_offset_mm);
    elInTestSigma.value = String(cfg.test_search_sigma_mm);
    elInMadMult.value = String(cfg.min_peak_mad_mult);
    updateColCount();
  }

  // --- Clipboard helper (with local + focused-tab fallback) ---
  async function writeClipboardLocal(text, html) {
    const richHtml = html || (text && text.includes('\t') ? FMT.tsvToHtmlTable(text) : '');
    try {
      if (richHtml && navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([richHtml], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' })
          })
        ]);
        return true;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const onCopy = (ev) => {
        ev.preventDefault();
        ev.clipboardData.setData('text/plain', text);
        if (richHtml) ev.clipboardData.setData('text/html', richHtml);
      };
      document.addEventListener('copy', onCopy, { once: true });
      const ok = document.execCommand('copy');
      document.removeEventListener('copy', onCopy);
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  // --- WASM Stream Setup ---
  async function initStream() {
    if (window.FIAViewport) {
      viewport = new window.FIAViewport({
        stageEl: elVideoStage,
        mediaEls: [elVideo, elPhotoCanvas],
        overlayContainerEl: elOverlayLayer,
        rotation: state.rotation,
        viewZoom: 1.0
      });
    }
    stream = new window.FIAStream({
      workerUrl: './vendor/fia/js/fia-worker.js',
      wasmJsUrl: './vendor/fia/dist/lfa_computer.js',
      config: state.lfaConfig,
      fps: 15,
      rotation: state.rotation,
      overlayContainerEl: elOverlayLayer,
      viewport,
      onResult: handleStreamResult,
      onError: (err) => {
        showToast(false, `Engine error: ${err.message || err}`);
      }
    });
    await stream.init();
    // Side Panel defaults to sleek 1-panel plot
    elLivePlot.setOptions({ panels: 1, yMax: 150, asinh: false, asinhCofactor: 5 });
    elCapturePlot.setOptions({ panels: 1, yMax: 150, asinh: false, asinhCofactor: 5 });
  }

  function handleStreamResult(packet, vectors) {
    lastPacket = packet;
    lastVectors = vectors;

    const st = (packet && packet.status) || {};
    const stateStr = (st.state || 'idle').toLowerCase();
    elStatusBadge.textContent = st.ok ? stateStr.toUpperCase() : (st.codes?.[0] || stateStr.toUpperCase());
    elStatusBadge.className = 'pill ' + (
      stateStr === 'locked' ? 'pill-locked' :
      stateStr === 'tracking' ? 'pill-tracking' :
      stateStr === 'degraded' ? 'pill-degraded' : ''
    );

    const qual = packet?.data?.quality;
    if (qual) {
      const bc = qual.rolling_buffer_count ?? qual.burst_frames ?? 1;
      const bt = qual.rolling_target ?? state.lfaConfig.rolling_frames;
      const culled = qual.rolling_culled ?? 0;
      elRollingBadge.textContent = `N=${bc}/${bt}${culled > 0 ? ` (-${culled})` : ''}`;
    }

    let liveCrop = null;
    if (packet?.data?.pose?.valid && stream && stream.sampleCanvas && stream.sampleCanvas.width > 0) {
      liveCrop = window.FiaPlot.extractAlignedStripCrop(stream.sampleCanvas, packet);
    }
    elLivePlot.update(packet, vectors, liveCrop);
    updateColCount();
  }

  async function pushLfaConfig() {
    state.lfaConfig.registration_mode = state.lfaConfig.guide_orientation === 'auto' ? 'auto_strip' : 'guide_assisted';
    saveSettings();
    if (stream && stream.ready) {
      await stream.updateConfig(state.lfaConfig);
      if (photoMode && elPhotoCanvas.width > 0) {
        await stream.reset();
        const msg = await stream.analyzeElementOnce(elPhotoCanvas);
        handleStreamResult(msg.packet, msg.vectors);
      }
    }
  }

  // --- Camera Enumeration & Start/Stop ---
  async function refreshCameras(probe) {
    if (!camera) {
      camera = new window.FIACameraSource(elVideo, {
        preferredWidth: 1280,
        preferredHeight: 960,
        facingMode: 'environment'
      });
    }
    try {
      const devs = await camera.listDevices(probe);
      elCamSelect.innerHTML = '';
      if (!devs.length) {
        elCamSelect.innerHTML = '<option value="">No camera found</option>';
        return;
      }
      let dinoIdx = -1;
      devs.forEach((d, i) => {
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        opt.textContent = d.label || `Camera ${i + 1}`;
        if (/dino|anmo|microscope|usb/i.test(opt.textContent) && dinoIdx === -1) dinoIdx = i;
        elCamSelect.appendChild(opt);
      });
      if (dinoIdx >= 0) elCamSelect.selectedIndex = dinoIdx;
    } catch (e) {
      elCamSelect.innerHTML = '<option value="">Camera unavailable</option>';
    }
  }

  async function startCamera() {
    if (!camera) await refreshCameras(false);
    photoMode = false;
    elPhotoCanvas.style.display = 'none';
    elVideo.style.display = 'block';
    elStagePlaceholder.style.display = 'none';

    const devId = elCamSelect.value || undefined;
    try {
      await camera.start(devId);
      await refreshCameras(false);
      if (camera.activeDeviceId) elCamSelect.value = camera.activeDeviceId;
      camRunning = true;
      elBtnStartCam.textContent = 'Stop';
      elBtnStartCam.classList.remove('btn-primary');
      if (stream) {
        if (viewport) viewport.refresh();
        await stream.reset();
        stream.startVideo(elVideo);
      }
    } catch (e) {
      elStagePlaceholder.style.display = 'flex';
      showToast(false, `Camera error: ${e.message || e}`);
    }
  }

  function stopCamera() {
    if (stream) {
      stream.stopVideo();
      stream.reset().catch(() => {});
    }
    if (camera) camera.stop();
    camRunning = false;
    if (elOverlayLayer) elOverlayLayer.innerHTML = '';
    elBtnStartCam.textContent = 'Start';
    elBtnStartCam.classList.add('btn-primary');
    if (!photoMode) elStagePlaceholder.style.display = 'flex';
  }

  // --- Static Photo Test Mode ---
  async function loadPhotoFile(file) {
    if (!file) return;
    stopCamera();
    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      URL.revokeObjectURL(imgUrl);
      elPhotoCanvas.width = img.naturalWidth;
      elPhotoCanvas.height = img.naturalHeight;
      const ctx = elPhotoCanvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      photoMode = true;
      elVideo.style.display = 'none';
      elPhotoCanvas.style.display = 'block';
      elStagePlaceholder.style.display = 'none';

      if (stream && stream.ready) {
        if (viewport) viewport.setSourceSize(img.naturalWidth, img.naturalHeight);
        await stream.reset();
        const msg = await stream.analyzeElementOnce(elPhotoCanvas);
        handleStreamResult(msg.packet, msg.vectors);
        showToast(true, `Loaded photo (${img.naturalWidth}×${img.naturalHeight}). Ready to capture!`);
      }
    };
    img.src = imgUrl;
  }

  // --- Capture & Copy Single-Row TSV ---
  function cloneVectors(vecs) {
    if (!vecs) return null;
    const out = {};
    for (const [k, v] of Object.entries(vecs)) {
      if (v && typeof v.length === 'number') out[k] = new Float32Array(v);
    }
    return out;
  }

  async function triggerCapture({ source = 'button', tabId = null } = {}) {
    if (!lastPacket || !lastPacket.data || !lastPacket.data.control) {
      playChime(false);
      const msg = 'No LFA strip detected yet.';
      showToast(false, msg);
      if (isExt && tabId) {
        chrome.runtime.sendMessage({ type: 'FIA_TOAST_TO_TAB', tabId, ok: false, text: `⚠ ${msg}` }).catch(() => {});
      }
      return;
    }

    const st = lastPacket.status || {};
    const stateStr = (st.state || '').toLowerCase();
    if (state.requireLocked && !photoMode && stateStr !== 'locked') {
      playChime(false);
      const msg = `Strip is ${stateStr.toUpperCase()} — hold steady until LOCKED (or uncheck Require LOCKED).`;
      showToast(false, msg);
      if (isExt && tabId) {
        chrome.runtime.sendMessage({ type: 'FIA_TOAST_TO_TAB', tabId, ok: false, text: `⚠ Not LOCKED (${stateStr.toUpperCase()})` }).catch(() => {});
      }
      return;
    }

    const pktCopy = JSON.parse(JSON.stringify(lastPacket));
    const vecCopy = cloneVectors(lastVectors);
    const crop = (stream && stream.sampleCanvas && stream.sampleCanvas.width > 0)
      ? window.FiaPlot.extractAlignedStripCrop(stream.sampleCanvas, pktCopy)
      : null;

    captureSeq++;
    const spanOpts = {
      pxTestSide: state.pxTestSide,
      pxOtherSide: state.pxOtherSide,
      vectorSource: state.vectorSource,
      seqNum: captureSeq
    };
    const rowRes = FMT.formatRowTsv(pktCopy, vecCopy, spanOpts);
    const headersTsv = FMT.formatHeaderTsv(pktCopy, spanOpts);

    // Copy to clipboard as dual-MIME (text/html <table> + text/plain TSV)
    const localOk = await writeClipboardLocal(rowRes.tsv, rowRes.html);
    const t = pktCopy.data.lines && pktCopy.data.lines[0];
    const cVal = pktCopy.data.control.signal;
    const tVal = t ? t.signal : null;
    const tcVal = t ? t.ratio_to_control : null;
    const shortStats = `C=${cVal.toFixed(1)}${tVal !== null ? `, T=${tVal.toFixed(1)}, T/C=${tcVal.toFixed(3)}` : ''}`;
    const idLabel = rowRes.deviceId ? `#${rowRes.deviceId} (${rowRes.captureId})` : rowRes.captureId;
    const toastMsg = `✓ Copied ${idLabel} (${shortStats}) — Press Cmd+V, ↓`;

    if (isExt && tabId) {
      chrome.runtime.sendMessage({
        type: 'FIA_CLIPBOARD_AND_TOAST_TO_TAB',
        tabId,
        ok: true,
        tsv: rowRes.tsv,
        html: rowRes.html,
        text: toastMsg
      }).catch(() => {});
    }

    playChime(true);
    showToast(true, localOk || tabId ? toastMsg : `Captured ${idLabel} (click Re-Copy in panel to copy).`);

    // Update Fast View 3 (<fia-lfa-capture>)
    elCapturePlot.setResult(pktCopy, crop, null, vecCopy);
    const entry = {
      id: rowRes.captureId,
      deviceId: rowRes.deviceId || '',
      label: idLabel,
      timestamp: rowRes.timestamp,
      packet: pktCopy,
      vectors: vecCopy,
      crop,
      tsv: rowRes.tsv,
      headersTsv,
      shortStats
    };
    sessionCaptures.unshift(entry);
    renderHistory(entry.id);

    // First-Acquisition Smart Span Check
    if (!spanCheckDone) {
      const check = FMT.evaluateSpanSuggestion(pktCopy, vecCopy, spanOpts);
      if (check.shouldAlert) {
        pendingSpanSuggestion = { check, entry };
        elSpanAlertReasons.innerHTML = check.reasons.map((r) => `<li>${r}</li>`).join('');
        elSpanAlertSuggestion.innerHTML =
          `Suggested bounds for current zoom (<strong>${check.ppm.toFixed(1)} px/mm</strong>): ` +
          `<strong>Test side = ${check.suggestedTestSide} px</strong>, ` +
          `<strong>Opposite side = ${check.suggestedOtherSide} px</strong>.`;
        elSpanAlert.classList.add('show');
      } else {
        spanCheckDone = true;
      }
    }
  }

  function renderHistory(activeId) {
    elHistoryCount.textContent = String(sessionCaptures.length);
    elBtnCopyAll.disabled = sessionCaptures.length === 0;
    elBtnClearHistory.disabled = sessionCaptures.length === 0;

    if (!sessionCaptures.length) {
      elHistoryList.innerHTML = '<div class="hint" style="text-align:center;padding:8px 0;">No captures yet.</div>';
      return;
    }

    elHistoryList.innerHTML = '';
    for (const item of sessionCaptures) {
      const row = document.createElement('div');
      row.className = 'history-item' + (item.id === activeId ? ' active' : '');
      row.innerHTML = `
        <div class="history-meta">
          <span class="history-id">${item.label || item.id}</span>
          <span class="history-vals">${item.shortStats}</span>
        </div>
        <div class="history-btns">
          <button type="button" class="btn btn-sm" data-act="inspect">View</button>
          <button type="button" class="btn btn-sm" data-act="copy">Copy</button>
        </div>
      `;
      row.querySelector('[data-act="inspect"]').addEventListener('click', () => {
        elCapturePlot.setResult(item.packet, item.crop, null, item.vectors);
        elCaptureBox.open = true;
        renderHistory(item.id);
      });
      row.querySelector('[data-act="copy"]').addEventListener('click', async () => {
        await writeClipboardLocal(item.tsv);
        playChime(true);
        showToast(true, `Re-copied ${item.id} — Press Cmd+V, ↓`);
      });
      elHistoryList.appendChild(row);
    }
  }

  // --- Event Listeners ---
  elBtnStartCam.addEventListener('click', () => {
    if (camRunning) stopCamera();
    else startCamera();
  });

  elCamSelect.addEventListener('change', () => {
    if (camRunning) startCamera();
  });

  elRotateSelect.addEventListener('change', async () => {
    state.rotation = parseInt(elRotateSelect.value, 10) || 0;
    saveSettings();
    if (stream) {
      stream.setOrientation(state.rotation, false, false);
      if (photoMode && elPhotoCanvas.width > 0) {
        await stream.reset();
        const msg = await stream.analyzeElementOnce(elPhotoCanvas);
        handleStreamResult(msg.packet, msg.vectors);
      }
    }
  });

  elBtnLoadPhoto.addEventListener('click', () => elPhotoInput.click());
  elPhotoInput.addEventListener('change', () => {
    if (elPhotoInput.files && elPhotoInput.files[0]) {
      loadPhotoFile(elPhotoInput.files[0]);
      elPhotoInput.value = '';
    }
  });

  elBtnCapture.addEventListener('click', () => triggerCapture({ source: 'button' }));

  elBtnCopyHeader.addEventListener('click', async () => {
    const hdr = FMT.formatHeaderTsv(lastPacket, {
      pxTestSide: state.pxTestSide,
      pxOtherSide: state.pxOtherSide,
      vectorSource: state.vectorSource
    });
    await writeClipboardLocal(hdr);
    playChime(true);
    showToast(true, 'Header row copied! Paste into Row 1 of your spreadsheet.');
  });

  elChkRequireLocked.addEventListener('change', () => {
    state.requireLocked = elChkRequireLocked.checked;
    saveSettings();
  });
  elChkChime.addEventListener('change', () => {
    state.chime = elChkChime.checked;
    saveSettings();
  });

  // Span alert buttons
  elBtnApplySpan.addEventListener('click', async () => {
    if (!pendingSpanSuggestion) return;
    const { check, entry } = pendingSpanSuggestion;
    state.pxTestSide = check.suggestedTestSide;
    state.pxOtherSide = check.suggestedOtherSide;
    elInPxTestSide.value = String(state.pxTestSide);
    elInPxOtherSide.value = String(state.pxOtherSide);
    saveSettings();
    updateColCount();

    // Re-format and re-copy the exact same captured packet with the updated pixel bounds!
    const reOpts = {
      pxTestSide: state.pxTestSide,
      pxOtherSide: state.pxOtherSide,
      vectorSource: state.vectorSource,
      captureId: entry.id,
      timestamp: entry.timestamp
    };
    const fresh = FMT.formatRowTsv(entry.packet, entry.vectors, reOpts);
    entry.tsv = fresh.tsv;
    entry.headersTsv = FMT.formatHeaderTsv(entry.packet, reOpts);
    await writeClipboardLocal(entry.tsv);

    spanCheckDone = true;
    pendingSpanSuggestion = null;
    elSpanAlert.classList.remove('show');
    playChime(true);
    showToast(true, `Updated span (${state.pxTestSide} / ${state.pxOtherSide} px) & re-copied ${entry.id}! Remember to re-copy Header Row.`);
  });

  elBtnIgnoreSpan.addEventListener('click', () => {
    spanCheckDone = true;
    pendingSpanSuggestion = null;
    elSpanAlert.classList.remove('show');
  });

  // Hotkey configuration
  elHotkeyPreset.addEventListener('change', () => {
    const preset = HK.PRESETS.find((p) => p.id === elHotkeyPreset.value);
    if (preset) {
      state.hotkey = preset;
      updateHotkeyUI();
      saveSettings();
      showToast(true, `Capture hotkey set to ${preset.label} (active immediately in Sheets & Excel Web).`);
    } else if (elHotkeyPreset.value === 'custom') {
      startHotkeyRecord();
    }
  });

  function startHotkeyRecord() {
    recordingHotkey = true;
    elBtnRecordHotkey.textContent = 'Press keys...';
    elBtnRecordHotkey.classList.add('btn-warn');
  }

  elBtnRecordHotkey.addEventListener('click', () => {
    if (recordingHotkey) {
      recordingHotkey = false;
      elBtnRecordHotkey.textContent = 'Record Key';
      elBtnRecordHotkey.classList.remove('btn-warn');
      updateHotkeyUI();
    } else {
      startHotkeyRecord();
    }
  });

  window.addEventListener('keydown', (ev) => {
    if (recordingHotkey) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.code === 'Escape') {
        recordingHotkey = false;
        elBtnRecordHotkey.textContent = 'Record Key';
        elBtnRecordHotkey.classList.remove('btn-warn');
        updateHotkeyUI();
        return;
      }
      const hk = HK.eventToHotkey(ev);
      if (!hk) return; // wait for non-modifier key
      state.hotkey = hk;
      recordingHotkey = false;
      elBtnRecordHotkey.textContent = 'Record Key';
      elBtnRecordHotkey.classList.remove('btn-warn');
      updateHotkeyUI();
      saveSettings();
      showToast(true, `Custom hotkey saved: ${hk.label}`);
      return;
    }

    // Also allow the active hotkey when focus is inside the Side Panel / Standalone Web App
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (HK.matchesHotkey(ev, state.hotkey)) {
      ev.preventDefault();
      triggerCapture({ source: 'panel_hotkey' });
    }
  });

  // Pixel span inputs
  const onSpanInputChange = () => {
    const t = parseInt(elInPxTestSide.value, 10);
    const o = parseInt(elInPxOtherSide.value, 10);
    if (Number.isFinite(t) && t >= 0) state.pxTestSide = t;
    if (Number.isFinite(o) && o >= 0) state.pxOtherSide = o;
    state.vectorSource = elSelVectorSource.value;
    saveSettings();
    updateColCount();
  };
  elInPxTestSide.addEventListener('change', onSpanInputChange);
  elInPxOtherSide.addEventListener('change', onSpanInputChange);
  elSelVectorSource.addEventListener('change', onSpanInputChange);
  elBtnRearmSpan.addEventListener('click', () => {
    spanCheckDone = false;
    showToast(true, 'Span check re-armed for your next capture.');
  });

  function syncControlSideUI() {
    if (!elSelControlSide) return;
    const isCalibrated = state.lfaConfig.calibration_mode === 'smart_fiducial';
    if (isCalibrated) {
      elSelControlSide.value = 'auto';
      elSelControlSide.disabled = true;
      elSelControlSide.title = 'Auto-disabled in Calibrated (Smart Fiducial) mode: fiducial marks determine orientation';
    } else {
      elSelControlSide.disabled = false;
      elSelControlSide.value = state.lfaConfig.control_side || 'auto';
      elSelControlSide.title = '';
    }
  }

  // LFA WASM parameter hot-reload
  elSelRollingN.addEventListener('change', () => {
    state.lfaConfig.rolling_frames = parseInt(elSelRollingN.value, 10) || 9;
    pushLfaConfig();
  });
  elSelEsd.addEventListener('change', () => {
    state.lfaConfig.rolling_outlier_confidence = parseFloat(elSelEsd.value) || 0;
    pushLfaConfig();
  });
  elSelLocalBg.addEventListener('change', () => {
    state.lfaConfig.local_bg_mode = elSelLocalBg.value;
    pushLfaConfig();
  });
  elSelGuide.addEventListener('change', () => {
    state.lfaConfig.guide_orientation = elSelGuide.value;
    pushLfaConfig();
  });
  if (elSelCalibration) {
    elSelCalibration.addEventListener('change', () => {
      state.lfaConfig.calibration_mode = elSelCalibration.value;
      if (state.lfaConfig.calibration_mode === 'smart_fiducial') {
        state.lfaConfig.control_side = 'auto';
      }
      syncControlSideUI();
      pushLfaConfig();
    });
  }
  if (elSelControlSide) {
    elSelControlSide.addEventListener('change', () => {
      state.lfaConfig.control_side = elSelControlSide.value;
      pushLfaConfig();
    });
  }
  elSelConjugate.addEventListener('change', () => {
    state.lfaConfig.conjugate_color = elSelConjugate.value;
    pushLfaConfig();
  });
  elInTestOffset.addEventListener('change', () => {
    const v = parseFloat(elInTestOffset.value);
    if (Number.isFinite(v)) { state.lfaConfig.test_offset_mm = v; pushLfaConfig(); }
  });
  elInTestSigma.addEventListener('change', () => {
    const v = parseFloat(elInTestSigma.value);
    if (Number.isFinite(v) && v > 0) { state.lfaConfig.test_search_sigma_mm = v; pushLfaConfig(); }
  });
  elInMadMult.addEventListener('change', () => {
    const v = parseFloat(elInMadMult.value);
    if (Number.isFinite(v) && v >= 0) { state.lfaConfig.min_peak_mad_mult = v; pushLfaConfig(); }
  });

  // History actions
  elBtnCopyAll.addEventListener('click', async () => {
    if (!sessionCaptures.length) return;
    const chronological = [...sessionCaptures].reverse();
    const tsvAll = [chronological[0].headersTsv, ...chronological.map((c) => c.tsv)].join('\n');
    await writeClipboardLocal(tsvAll);
    playChime(true);
    showToast(true, `Copied header + ${chronological.length} rows to clipboard!`);
  });

  elBtnClearHistory.addEventListener('click', () => {
    sessionCaptures = [];
    renderHistory(null);
  });

  // Listen for Chrome Extension triggers from background.js / content-hotkey.js
  if (isExt && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'FIA_CAPTURE_TRIGGER') {
        triggerCapture({ source: msg.source || 'hotkey', tabId: msg.tabId || null });
      }
    });
  }

  // Boot sequence
  (async function boot() {
    const verEl = $('extVersionBadge');
    if (verEl) {
      let tag = (window.CHROME_EXT_VERSION && window.CHROME_EXT_VERSION.tag) || 'v1.0.0';
      try {
        if (isExt && chrome.runtime && chrome.runtime.getManifest) {
          const mf = chrome.runtime.getManifest();
          tag = mf.version_name || (mf.version ? `v${mf.version}` : tag);
        }
      } catch (_) {}
      verEl.textContent = tag;
      verEl.title = `Extension version ${tag}`;
    }
    await loadSettings();
    syncInputsFromState();
    saveSettings(); // Ensure content-hotkey.js sees initial hotkey in chrome.storage.local
    await initStream();
    await refreshCameras(false);
  })();
})();
