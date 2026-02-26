// ========================================
// Claude Browser Inspector — Background Service Worker
// Uses chrome.tabs.onUpdated + chrome.scripting.executeScript (world: MAIN)
// No registerContentScripts — avoids Chrome match pattern port limitation
// ========================================

const DEFAULT_SETTINGS = {
  enabled: true,
  urls: [],
  modifierKeys: ['Alt'],
};

const KEY_PROP_MAP = { Alt: 'altKey', Control: 'ctrlKey', Shift: 'shiftKey', Meta: 'metaKey' };

function toKeyProps(keys) {
  return (keys || ['Alt']).map((k) => KEY_PROP_MAP[k] || k.toLowerCase() + 'Key');
}

// ---- URL Matching (supports ports, wildcards, partial paths, subdomains) ----

function doesTabMatch(tabUrl, userUrl) {
  const raw = userUrl.trim();
  if (!raw) return false;

  try {
    const tabParsed = new URL(tabUrl);

    const hasProtocol = /^https?:\/\//.test(raw);
    const hasWildcardProtocol = raw.startsWith('*://');

    let testStr = raw;
    if (hasWildcardProtocol) {
      testStr = 'http://' + raw.slice(4);
    } else if (!hasProtocol) {
      testStr = 'http://' + raw;
    }

    testStr = testStr.replace(/\/\*$/, '/');
    const userParsed = new URL(testStr);

    if (hasProtocol && tabParsed.protocol !== userParsed.protocol) {
      return false;
    }

    const rawHost = hasWildcardProtocol
      ? raw.slice(4).split('/')[0]
      : hasProtocol
        ? raw.replace(/^https?:\/\//, '').split('/')[0]
        : raw.split('/')[0];

    const hostPart = rawHost.split(':')[0];

    if (hostPart.startsWith('*.')) {
      const domain = hostPart.slice(2);
      if (tabParsed.hostname !== domain && !tabParsed.hostname.endsWith('.' + domain)) {
        return false;
      }
    } else {
      if (tabParsed.hostname !== userParsed.hostname && !tabParsed.hostname.endsWith('.' + userParsed.hostname)) {
        return false;
      }
    }

    if (userParsed.port && tabParsed.port !== userParsed.port) {
      return false;
    }

    const userPath = userParsed.pathname.replace(/\/+$/, '');
    if (userPath && userPath !== '/') {
      const tabPath = tabParsed.pathname.replace(/\/+$/, '');
      if (!tabPath.startsWith(userPath)) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

function doesTabMatchAny(tabUrl, urls) {
  return urls.some((u) => doesTabMatch(tabUrl, u));
}

// ---- Inspector function (injected into MAIN world) ----
// Reads modifier config from window.__claudeInspectorConfig dynamically
// so we can update it without re-injecting the entire inspector.

function inspectorFn() {
  if (window.__inspectCleanup) window.__inspectCleanup();

  // Config is set on window BEFORE this function runs
  // and can be updated later without re-injection
  if (!window.__claudeInspectorConfig) {
    window.__claudeInspectorConfig = { keys: ['altKey'], label: 'Alt' };
  }

  // ---- Style constants ----
  const COLORS = {
    hover: { border: '2px solid #ff6b35', bg: 'rgba(255,107,53,0.1)', label: '#ff6b35' },
    selected: { border: '3px solid #22c55e', bg: 'rgba(34,197,94,0.12)', label: '#22c55e' },
  };

  // ---- State ----
  let locked = false;
  // Tracks whether we're currently showing the hover preview while locked.
  // Prevents redundant showSelected() calls on every mousemove.
  let hoveringWhileLocked = false;

  // ---- DOM elements ----
  const highlight = document.createElement('div');
  highlight.id = '__claude-highlight';
  highlight.style.cssText = `position:fixed;pointer-events:none;z-index:999999;border:${COLORS.hover.border};background:${COLORS.hover.bg};border-radius:3px;display:none;`;
  document.body.appendChild(highlight);

  const label = document.createElement('div');
  label.id = '__claude-label';
  label.style.cssText = `position:fixed;pointer-events:none;z-index:999999;background:${COLORS.hover.label};color:#fff;font:bold 11px/1.4 monospace;padding:2px 6px;border-radius:3px;display:none;white-space:nowrap;`;
  document.body.appendChild(label);

  // ---- Helpers ----

  const positionOverlay = (rect) => {
    highlight.style.left = rect.left + 'px';
    highlight.style.top = rect.top + 'px';
    highlight.style.width = rect.width + 'px';
    highlight.style.height = rect.height + 'px';
    highlight.style.display = 'block';
    label.style.left = rect.left + 'px';
    label.style.top = rect.top - 22 + 'px';
    label.style.display = 'block';
  };

  const buildLabel = (el) => {
    const cls = el.className?.toString?.()?.split(' ')[0] || '';
    return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls ? '.' + cls.substring(0, 30) : ''}`;
  };

  const clearSelection = () => {
    locked = false;
    hoveringWhileLocked = false;
    window.__selected = null;
    highlight.style.display = 'none';
    highlight.style.border = COLORS.hover.border;
    highlight.style.background = COLORS.hover.bg;
    label.style.display = 'none';
    label.style.background = COLORS.hover.label;
  };

  // Restore green highlight on the currently selected element
  const showSelected = () => {
    const el = window.__selected;
    if (!el || !el.isConnected) return;
    const rect = el.getBoundingClientRect();
    highlight.style.border = COLORS.selected.border;
    highlight.style.background = COLORS.selected.bg;
    positionOverlay(rect);
    label.textContent = '\u2713 ' + buildLabel(el) + ' \u2014 SELECTED (Esc to clear)';
    label.style.background = COLORS.selected.label;
  };

  // Read config dynamically on every event
  const checkModifiers = (e) => {
    const cfg = window.__claudeInspectorConfig;
    return cfg && cfg.keys.every((k) => e[k]);
  };

  // ---- Event handlers ----

  const onMouseMove = (e) => {
    if (!checkModifiers(e)) {
      if (locked && hoveringWhileLocked) {
        // Was hovering, modifier released — restore green selection
        hoveringWhileLocked = false;
        showSelected();
      } else if (!locked) {
        highlight.style.display = 'none';
        label.style.display = 'none';
      }
      return;
    }

    // Modifier held — show orange hover preview (even if an element is already selected)
    if (locked) hoveringWhileLocked = true;

    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === highlight || el === label) return;

    const rect = el.getBoundingClientRect();
    highlight.style.border = COLORS.hover.border;
    highlight.style.background = COLORS.hover.bg;
    positionOverlay(rect);
    label.textContent = buildLabel(el);
    label.style.background = COLORS.hover.label;
  };

  const onClick = (e) => {
    if (!checkModifiers(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === highlight || el === label) return;

    window.__selected = el;
    locked = true;
    hoveringWhileLocked = false;
    showSelected();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && locked) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      clearSelection();
    }
  };

  // When modifier released while locked — restore green highlight
  // (handles case where user releases Alt without moving mouse)
  const onKeyUp = (e) => {
    if (locked && hoveringWhileLocked && !checkModifiers(e)) {
      hoveringWhileLocked = false;
      showSelected();
    }
  };

  // Keep highlight aligned with the selected element during scroll
  const onScroll = () => {
    if (locked && !hoveringWhileLocked) showSelected();
  };

  const onConfigReset = () => clearSelection();

  document.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('__claude-inspector-reset', onConfigReset);

  window.__inspectCleanup = () => {
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('keyup', onKeyUp, true);
    document.removeEventListener('scroll', onScroll, { capture: true, passive: true });
    document.removeEventListener('__claude-inspector-reset', onConfigReset);
    highlight.remove();
    label.remove();
    delete window.__selected;
    delete window.__inspectCleanup;
    delete window.__claudeInspectorConfig;
  };

  const cfg = window.__claudeInspectorConfig;
  console.log(
    '%c[Claude Inspector]%c Active. ' + cfg.label + '+hover to preview, ' + cfg.label + '+click to select, Escape to clear.',
    'color:#ff6b35;font-weight:bold',
    'color:inherit'
  );
}

// ---- Injection helpers ----

// Set config on the page (lightweight, no re-injection needed)
async function setConfigOnTab(tabId, keys, keyLabel) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (keys, lbl) => {
        window.__claudeInspectorConfig = { keys, label: lbl };
      },
      args: [keys, keyLabel],
    });
  } catch {
    // Ignore — non-injectable tab
  }
}

// Full injection: set config first, then inject inspector.
// Accepts optional pre-computed config to avoid redundant storage reads in loops.
async function injectIntoTab(tabId, config) {
  if (!config) {
    const { enabled, urls, modifierKeys } = await chrome.storage.sync.get(['enabled', 'urls', 'modifierKeys']);
    if (!enabled || !urls || urls.length === 0) return;
    config = { keys: toKeyProps(modifierKeys), keyLabel: (modifierKeys || ['Alt']).join('+') };
  }

  await setConfigOnTab(tabId, config.keys, config.keyLabel);

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: inspectorFn,
    });
  } catch {
    // Tab might not be injectable (chrome://, about:, etc.)
  }
}

// Run an async operation on multiple tabs in parallel
async function forEachTab(tabs, fn) {
  await Promise.allSettled(tabs.map(fn));
}

async function injectAllMatchingTabs() {
  const { enabled, urls, modifierKeys } = await chrome.storage.sync.get(['enabled', 'urls', 'modifierKeys']);
  if (!enabled || !urls || urls.length === 0) return;

  const config = { keys: toKeyProps(modifierKeys), keyLabel: (modifierKeys || ['Alt']).join('+') };
  const tabs = await chrome.tabs.query({});
  const matching = tabs.filter((t) => t.url && doesTabMatchAny(t.url, urls));
  await forEachTab(matching, (tab) => injectIntoTab(tab.id, config));
}

async function cleanupTab(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        if (typeof window.__inspectCleanup === 'function') window.__inspectCleanup();
      },
    });
  } catch {
    // Ignore
  }
}

async function cleanupAllTabs() {
  const tabs = await chrome.tabs.query({});
  await forEachTab(tabs, (tab) => cleanupTab(tab.id));
}

async function cleanupNonMatchingTabs() {
  const { urls } = await chrome.storage.sync.get(['urls']);
  const tabs = await chrome.tabs.query({});
  const nonMatching = tabs.filter((t) => t.url && !doesTabMatchAny(t.url, urls || []));
  await forEachTab(nonMatching, (tab) => cleanupTab(tab.id));
}

// ---- Event listeners ----

// Direct messages from popup — fast, reliable path for user actions
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'toggleEnabled') {
    if (msg.enabled === false) {
      cleanupAllTabs();
    } else {
      injectAllMatchingTabs();
    }
  }

  if (msg.type === 'updateModifiers' && msg.modifierKeys) {
    const keys = toKeyProps(msg.modifierKeys);
    const keyLabel = msg.modifierKeys.join('+');

    chrome.tabs.query({}).then(async (tabs) => {
      await forEachTab(tabs, async (tab) => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            world: 'MAIN',
            func: (k, lbl) => {
              if (window.__claudeInspectorConfig) {
                window.__claudeInspectorConfig = { keys: k, label: lbl };
                document.dispatchEvent(new CustomEvent('__claude-inspector-reset'));
              }
            },
            args: [keys, keyLabel],
          });
        } catch {
          // Non-injectable tab
        }
      });
    });
  }
  return false;
});

// Inject when a matching tab finishes loading
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;

  const { enabled, urls } = await chrome.storage.sync.get(['enabled', 'urls']);
  if (!enabled || !urls || urls.length === 0) return;

  if (doesTabMatchAny(tab.url, urls)) {
    await injectIntoTab(tabId);
  }
});

// Initialize default settings on install/update
chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(null);
  const settings = { ...DEFAULT_SETTINGS, ...existing };
  await chrome.storage.sync.set(settings);
});

// React to settings changes from OTHER sources (e.g. sync from another device).
// Popup already sends direct messages via onMessage for immediate response,
// so we only handle changes that didn't come from the popup.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'sync') return;

  if (changes.urls) {
    await cleanupNonMatchingTabs();
    const { enabled } = await chrome.storage.sync.get(['enabled']);
    if (enabled !== false) {
      await injectAllMatchingTabs();
    }
  }

  if (changes.modifierKeys) {
    const { enabled, urls, modifierKeys } = await chrome.storage.sync.get(['enabled', 'urls', 'modifierKeys']);
    if (!enabled || !urls || urls.length === 0) return;
    const keys = toKeyProps(modifierKeys);
    const keyLabel = (modifierKeys || ['Alt']).join('+');
    const tabs = await chrome.tabs.query({});
    const matching = tabs.filter((t) => t.url && doesTabMatchAny(t.url, urls));
    await forEachTab(matching, (tab) => setConfigOnTab(tab.id, keys, keyLabel));
  }
});
