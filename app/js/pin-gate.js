/**
 * pin-gate.js — Lightweight Low-Tech PIN Gate for Standalone Public Web Hosting.
 *
 * Automatically bypassed when running inside the local Chrome Extension Side Panel
 * (`chrome-extension:` protocol). When hosted publicly (e.g. GitHub Pages / static web server),
 * set `window.FIA_PIN_CONFIG = { enabled: true, pinSha256: "<hex>" }` (or configure in pin-config.js)
 * to require a simple lab PIN once per browser session.
 */
(function(global) {
  'use strict';

  const SESSION_KEY = 'fia_lfa_capture_pin_unlocked_v1';

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(String(text));
    const subtle = (global.crypto && global.crypto.subtle) || null;
    if (subtle) {
      const buf = await subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback for Node tests if crypto.subtle unavailable
    if (typeof require === 'function') {
      return require('node:crypto').createHash('sha256').update(String(text)).digest('hex');
    }
    throw new Error('Web Crypto SHA-256 unavailable');
  }

  function isChromeExtensionContext() {
    return typeof location !== 'undefined' && location.protocol === 'chrome-extension:';
  }

  async function verifyPin(candidatePin, expectedSha256Hex) {
    if (!expectedSha256Hex) return true;
    const actual = await sha256Hex(candidatePin);
    return actual.toLowerCase() === String(expectedSha256Hex).trim().toLowerCase();
  }

  function mountPinGateIfNeeded(config) {
    if (isChromeExtensionContext()) return;
    const cfg = config || global.FIA_PIN_CONFIG || null;
    if (!cfg || !cfg.enabled || !cfg.pinSha256) return;

    try {
      if (sessionStorage.getItem(SESSION_KEY) === cfg.pinSha256) return;
    } catch (_) {}

    const overlay = document.createElement('div');
    overlay.id = 'fia-pin-overlay';
    overlay.style.cssText = [
      'position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.96);',
      'display:flex;align-items:center;justify-content:center;padding:20px;',
      'font-family:system-ui,-apple-system,sans-serif;color:#f8fafc;'
    ].join('');
    overlay.innerHTML = `
      <form style="width:100%;max-width:300px;background:#0f172a;border:1px solid #334155;border-radius:12px;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
        <h2 style="margin:0 0 6px;font-size:16px;">LFA Capture Access</h2>
        <p style="margin:0 0 14px;font-size:12px;color:#94a3b8;">Enter the lab PIN to unlock this standalone reader.</p>
        <input type="password" inputmode="numeric" autocomplete="one-time-code" placeholder="Enter PIN"
          style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #475569;background:#020617;color:#f8fafc;font-size:16px;letter-spacing:0.2em;text-align:center;" />
        <div data-err style="min-height:18px;margin-top:8px;font-size:11px;color:#f87171;text-align:center;"></div>
        <button type="submit" style="width:100%;margin-top:6px;padding:10px;border:none;border-radius:8px;background:#0284c7;color:#fff;font-weight:700;font-size:13px;cursor:pointer;">Unlock</button>
      </form>
    `;

    const form = overlay.querySelector('form');
    const input = overlay.querySelector('input');
    const errEl = overlay.querySelector('[data-err]');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      errEl.textContent = '';
      const ok = await verifyPin(input.value, cfg.pinSha256);
      if (ok) {
        try { sessionStorage.setItem(SESSION_KEY, cfg.pinSha256); } catch (_) {}
        overlay.remove();
      } else {
        errEl.textContent = 'Incorrect PIN. Try again.';
        input.value = '';
        input.focus();
      }
    });

    document.body.appendChild(overlay);
    setTimeout(() => input.focus(), 50);
  }

  const api = { sha256Hex, verifyPin, isChromeExtensionContext, mountPinGateIfNeeded };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.FIAPinGate = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
