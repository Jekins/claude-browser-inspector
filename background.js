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

// ---- URL Matching (supports ports, wildcards, partial paths) ----

function doesTabMatch(tabUrl, userUrl) {
  let raw = userUrl.trim();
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

  let locked = false;

  const highlight = document.createElement('div');
  highlight.id = '__claude-highlight';
  highlight.style.cssText =
    'position:fixed;pointer-events:none;z-index:999999;border:2px solid #ff6b35;background:rgba(255,107,53,0.1);border-radius:3px;transition:all 0.15s ease;display:none;';
  document.body.appendChild(highlight);

  const label = document.createElement('div');
  label.id = '__claude-label';
  label.style.cssText =
    'position:fixed;pointer-events:none;z-index:999999;background:#ff6b35;color:#fff;font:bold 11px/1.4 monospace;padding:2px 6px;border-radius:3px;display:none;white-space:nowrap;';
  document.body.appendChild(label);

  const clearSelection = () => {
    locked = false;
    window.__selected = null;
    highlight.style.display = 'none';
    highlight.style.border = '2px solid #ff6b35';
    highlight.style.background = 'rgba(255,107,53,0.1)';
    label.style.display = 'none';
    label.style.background = '#ff6b35';
  };

  // Read config dynamically on every event
  const checkModifiers = (e) => {
    const cfg = window.__claudeInspectorConfig;
    return cfg && cfg.keys.every((k) => e[k]);
  };

  const onMouseMove = (e) => {
    if (locked) return;
    if (!checkModifiers(e)) {
      highlight.style.display = 'none';
      label.style.display = 'none';
      return;
    }
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === highlight || el === label) return;
    const rect = el.getBoundingClientRect();
    highlight.style.display = 'block';
    highlight.style.left = rect.left + 'px';
    highlight.style.top = rect.top + 'px';
    highlight.style.width = rect.width + 'px';
    highlight.style.height = rect.height + 'px';
    const cls = el.className?.toString?.()?.split(' ')[0] || '';
    label.textContent = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls ? '.' + cls.substring(0, 30) : ''}`;
    label.style.display = 'block';
    label.style.left = rect.left + 'px';
    label.style.top = Math.max(0, rect.top - 22) + 'px';
  };

  const onClick = (e) => {
    if (!checkModifiers(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === highlight || el === label) return;

    window.__selected = el;
    locked = true;

    const rect = el.getBoundingClientRect();
    highlight.style.border = '3px solid #22c55e';
    highlight.style.background = 'rgba(34,197,94,0.12)';
    highlight.style.left = rect.left + 'px';
    highlight.style.top = rect.top + 'px';
    highlight.style.width = rect.width + 'px';
    highlight.style.height = rect.height + 'px';
    highlight.style.display = 'block';

    const cls = el.className?.toString?.()?.split(' ')[0] || '';
    label.textContent = `\u2713 ${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls ? '.' + cls.substring(0, 30) : ''} \u2014 SELECTED (Esc to clear)`;
    label.style.background = '#22c55e';
    label.style.display = 'block';
    label.style.left = rect.left + 'px';
    label.style.top = Math.max(0, rect.top - 22) + 'px';
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && locked) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      clearSelection();
    }
  };

  const onConfigReset = () => clearSelection();

  document.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('__claude-inspector-reset', onConfigReset);

  window.__inspectCleanup = () => {
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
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
      func: (keys, label) => {
        window.__claudeInspectorConfig = { keys, label };
      },
      args: [keys, keyLabel],
    });
  } catch {
    // Ignore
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

// Update config only (no full re-injection) on all matching tabs
async function updateConfigOnMatchingTabs() {
  const { enabled, urls, modifierKeys } = await chrome.storage.sync.get(['enabled', 'urls', 'modifierKeys']);
  if (!enabled || !urls || urls.length === 0) return;

  const keys = toKeyProps(modifierKeys);
  const keyLabel = (modifierKeys || ['Alt']).join('+');

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.url || !doesTabMatchAny(tab.url, urls)) continue;
    await setConfigOnTab(tab.id, keys, keyLabel);
  }
}

async function cleanupTab(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        if (typeof window.__inspectCleanup === 'function') {
          window.__inspectCleanup();
        }
      },
    });
  } catch {
    // Ignore
  }
}

async function injectAllMatchingTabs() {
  const { enabled, urls, modifierKeys } = await chrome.storage.sync.get(['enabled', 'urls', 'modifierKeys']);
  if (!enabled || !urls || urls.length === 0) return;

  const config = { keys: toKeyProps(modifierKeys), keyLabel: (modifierKeys || ['Alt']).join('+') };
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.url || !doesTabMatchAny(tab.url, urls)) continue;
    await injectIntoTab(tab.id, config);
  }
}

async function cleanupAllTabs() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    await cleanupTab(tab.id);
  }
}

async function cleanupNonMatchingTabs() {
  const { urls } = await chrome.storage.sync.get(['urls']);
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.url) continue;
    if (!doesTabMatchAny(tab.url, urls || [])) {
      await cleanupTab(tab.id);
    }
  }
}

// ---- Event listeners ----

// Direct messages from popup — most reliable way to update state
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

    // Update config on ALL tabs that have the inspector (skip URL matching)
    chrome.tabs.query({}).then(async (tabs) => {
      for (const tab of tabs) {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            world: 'MAIN',
            func: (keys, label) => {
              if (window.__claudeInspectorConfig) {
                window.__claudeInspectorConfig = { keys, label };
                // Signal inspector to clear selection so hover works with new modifier
                document.dispatchEvent(new CustomEvent('__claude-inspector-reset'));
              }
            },
            args: [keys, keyLabel],
          });
        } catch {
          // Non-injectable tab
        }
      }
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

// React to settings changes
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'sync') return;

  if (changes.enabled) {
    if (changes.enabled.newValue === false) {
      await cleanupAllTabs();
    } else {
      await injectAllMatchingTabs();
    }
  }

  if (changes.urls) {
    await cleanupNonMatchingTabs();
    const { enabled } = await chrome.storage.sync.get(['enabled']);
    if (enabled !== false) {
      await injectAllMatchingTabs();
    }
  }

  // Modifier change: just update config, no full re-injection
  if (changes.modifierKeys) {
    await updateConfigOnMatchingTabs();
  }
});
