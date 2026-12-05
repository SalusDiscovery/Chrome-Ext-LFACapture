/**
 * background.js — Manifest V3 Service Worker for Chrome-Ext-LFACapture.
 *
 * 1. Opens the Side Panel on toolbar icon click.
 * 2. Relays capture triggers from content-hotkey.js (Shift+Space / Shift+Enter in Sheets & Excel Web)
 *    and fallback chrome.commands (Alt+Shift+A) to the active Side Panel.
 * 3. Relays capture status toast feedback back to the active spreadsheet tab.
 */
'use strict';

if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

function forwardToSidePanel(payload) {
  chrome.runtime.sendMessage(payload).catch(() => {
    // Side Panel may not be open yet — ignore gracefully
  });
}

chrome.commands.onCommand.addListener((command) => {
  if (command === 'capture-row') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs && tabs[0] ? tabs[0].id : null;
      forwardToSidePanel({
        type: 'FIA_CAPTURE_TRIGGER',
        source: 'chrome_command',
        tabId
      });
    });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'FIA_CAPTURE_TRIGGER') {
    const tabId = (sender && sender.tab) ? sender.tab.id : (msg.tabId || null);
    forwardToSidePanel({
      type: 'FIA_CAPTURE_TRIGGER',
      source: msg.source || 'content_hotkey',
      tabId
    });
    sendResponse({ relayed: true });
    return;
  }

  if (msg.type === 'FIA_TOAST_TO_TAB' || msg.type === 'FIA_CLIPBOARD_AND_TOAST_TO_TAB') {
    const notifyTab = (tabId) => {
      if (!tabId) return;
      chrome.tabs.sendMessage(tabId, {
        type: msg.type === 'FIA_CLIPBOARD_AND_TOAST_TO_TAB' ? 'FIA_WRITE_CLIPBOARD_AND_TOAST' : 'FIA_SHOW_TOAST',
        ok: Boolean(msg.ok),
        text: msg.text || '',
        tsv: msg.tsv || ''
      }).catch(() => {});
    };
    if (msg.tabId) {
      notifyTab(msg.tabId);
    } else {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs && tabs[0]) notifyTab(tabs[0].id);
      });
    }
    sendResponse({ ok: true });
  }
});
