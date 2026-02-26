// ========================================
// Claude Browser Inspector — Popup Logic
// ========================================

const MODIFIER_SYMBOLS = {
  Alt: { symbol: '\u2325', label: 'Alt' },
  Control: { symbol: '\u2303', label: 'Ctrl' },
  Shift: { symbol: '\u21E7', label: 'Shift' },
  Meta: { symbol: '\u2318', label: 'Cmd' },
};

const MODIFIER_ORDER = ['Control', 'Shift', 'Alt', 'Meta'];

// ---- DOM refs ----
const toggleEnabled = document.getElementById('toggle-enabled');
const urlList = document.getElementById('url-list');
const emptyState = document.getElementById('empty-state');
const urlInput = document.getElementById('url-input');
const addUrlBtn = document.getElementById('add-url-btn');
const shortcutRecorder = document.getElementById('shortcut-recorder');
const shortcutKeys = document.getElementById('shortcut-keys');
const shortcutPlaceholder = document.getElementById('shortcut-placeholder');
const shortcutReset = document.getElementById('shortcut-reset');

// ---- State ----
let currentUrls = [];
let currentModifierKeys = ['Alt'];
let isRecording = false;
let pressedModifiers = new Set();

// ---- Init ----
document.addEventListener('DOMContentLoaded', async () => {
  const settings = await chrome.storage.sync.get(['enabled', 'urls', 'modifierKeys']);

  toggleEnabled.checked = settings.enabled !== false;
  currentUrls = settings.urls || [];
  currentModifierKeys = settings.modifierKeys || ['Alt'];

  updateDisabledState();
  renderUrlList();
  renderShortcutBadges(currentModifierKeys);
});

// ---- Toggle ----
toggleEnabled.addEventListener('change', () => {
  const enabled = toggleEnabled.checked;
  chrome.storage.sync.set({ enabled });
  chrome.runtime.sendMessage({ type: 'toggleEnabled', enabled });
  updateDisabledState();
});

function updateDisabledState() {
  document.body.classList.toggle('disabled', !toggleEnabled.checked);
}

// ---- URL Management ----
function renderUrlList() {
  urlList.innerHTML = '';

  if (currentUrls.length === 0) {
    emptyState.style.display = 'flex';
    return;
  }

  emptyState.style.display = 'none';

  currentUrls.forEach((url, index) => {
    const item = document.createElement('div');
    item.className = 'url-item';

    const text = document.createElement('span');
    text.className = 'url-text';
    text.textContent = url;
    text.title = url;

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn-delete';
    deleteBtn.title = 'Remove';
    deleteBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="3" y1="3" x2="9" y2="9"/><line x1="9" y1="3" x2="3" y2="9"/></svg>`;
    deleteBtn.addEventListener('click', () => removeUrl(index));

    item.appendChild(text);
    item.appendChild(deleteBtn);
    urlList.appendChild(item);
  });
}

function addUrl() {
  const raw = urlInput.value.trim();
  if (!raw) return;

  // Prevent duplicates
  if (currentUrls.includes(raw)) {
    urlInput.select();
    return;
  }

  currentUrls.push(raw);
  chrome.storage.sync.set({ urls: currentUrls });
  urlInput.value = '';
  renderUrlList();
  urlInput.focus();
}

function removeUrl(index) {
  currentUrls.splice(index, 1);
  chrome.storage.sync.set({ urls: currentUrls });
  renderUrlList();
}

addUrlBtn.addEventListener('click', addUrl);
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addUrl();
});

// ---- Shortcut Recorder ----
function renderShortcutBadges(keys, activeKeys) {
  shortcutKeys.innerHTML = '';

  if (!keys || keys.length === 0) {
    shortcutPlaceholder.style.display = 'block';
    return;
  }

  shortcutPlaceholder.style.display = 'none';

  // Sort by conventional order
  const sorted = [...keys].sort(
    (a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b)
  );

  sorted.forEach((key, i) => {
    const info = MODIFIER_SYMBOLS[key] || { symbol: '', label: key };
    const badge = document.createElement('span');
    badge.className = 'key-badge';
    if (activeKeys && activeKeys.has(key)) {
      badge.classList.add('active');
    }
    badge.textContent = `${info.symbol} ${info.label}`;
    shortcutKeys.appendChild(badge);

    if (i < sorted.length - 1) {
      const sep = document.createElement('span');
      sep.className = 'key-separator';
      sep.textContent = '+';
      shortcutKeys.appendChild(sep);
    }
  });
}

function startRecording() {
  isRecording = true;
  pressedModifiers.clear();
  shortcutRecorder.classList.add('recording');
  renderShortcutBadges(null); // Shows placeholder
  shortcutPlaceholder.textContent = 'Press modifier keys...';
  shortcutPlaceholder.style.display = 'block';
}

function stopRecording() {
  if (!isRecording) return;
  isRecording = false;
  shortcutRecorder.classList.remove('recording');

  if (pressedModifiers.size > 0) {
    currentModifierKeys = [...pressedModifiers];
    chrome.storage.sync.set({ modifierKeys: currentModifierKeys });
    // Directly tell background to update all tabs immediately
    chrome.runtime.sendMessage({ type: 'updateModifiers', modifierKeys: currentModifierKeys });
    renderShortcutBadges(currentModifierKeys);
  } else {
    // No modifiers pressed — revert to current
    renderShortcutBadges(currentModifierKeys);
  }

  pressedModifiers.clear();
}

shortcutRecorder.addEventListener('focus', () => {
  startRecording();
});

shortcutRecorder.addEventListener('blur', () => {
  stopRecording();
});

shortcutRecorder.addEventListener('keydown', (e) => {
  e.preventDefault();
  e.stopPropagation();

  if (!isRecording) return;

  const mod = getModifierFromEvent(e);
  if (mod) {
    pressedModifiers.add(mod);
    renderShortcutBadges([...pressedModifiers], pressedModifiers);
    shortcutPlaceholder.style.display = 'none';
  }
});

shortcutRecorder.addEventListener('keyup', (e) => {
  e.preventDefault();
  e.stopPropagation();

  if (!isRecording) return;

  // When any key is released and we have modifiers, finalize
  if (pressedModifiers.size > 0) {
    stopRecording();
    shortcutRecorder.blur();
  }
});

function getModifierFromEvent(e) {
  switch (e.key) {
    case 'Alt':
      return 'Alt';
    case 'Control':
      return 'Control';
    case 'Shift':
      return 'Shift';
    case 'Meta':
      return 'Meta';
    default:
      return null;
  }
}

// Reset shortcut
shortcutReset.addEventListener('click', () => {
  currentModifierKeys = ['Alt'];
  chrome.storage.sync.set({ modifierKeys: currentModifierKeys });
  chrome.runtime.sendMessage({ type: 'updateModifiers', modifierKeys: currentModifierKeys });
  renderShortcutBadges(currentModifierKeys);
});
