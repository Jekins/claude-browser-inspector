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

const KEY_TO_MODIFIER = { Alt: 'Alt', Control: 'Control', Shift: 'Shift', Meta: 'Meta' };

// ---- DOM refs ----
const $ = (id) => document.getElementById(id);
const toggleEnabled = $('toggle-enabled');
const urlList = $('url-list');
const emptyState = $('empty-state');
const urlInput = $('url-input');
const addUrlBtn = $('add-url-btn');
const shortcutRecorder = $('shortcut-recorder');
const shortcutKeys = $('shortcut-keys');
const shortcutPlaceholder = $('shortcut-placeholder');
const shortcutReset = $('shortcut-reset');

// ---- State ----
let currentUrls = [];
let currentModifierKeys = ['Alt'];
let isRecording = false;
const pressedModifiers = new Set();

// ---- Init ----
document.addEventListener('DOMContentLoaded', async () => {
  const { enabled, urls, modifierKeys } = await chrome.storage.sync.get(['enabled', 'urls', 'modifierKeys']);

  toggleEnabled.checked = enabled !== false;
  currentUrls = urls || [];
  currentModifierKeys = modifierKeys || ['Alt'];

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

// Delegate delete clicks on the list container instead of per-button handlers
urlList.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn-delete');
  if (!btn) return;

  const item = btn.closest('.url-item');
  const index = Number(item.dataset.index);
  if (Number.isFinite(index)) removeUrl(index);
});

function renderUrlList() {
  const hasUrls = currentUrls.length > 0;
  emptyState.style.display = hasUrls ? 'none' : 'flex';

  if (!hasUrls) {
    urlList.innerHTML = '';
    return;
  }

  const fragment = document.createDocumentFragment();

  currentUrls.forEach((url, index) => {
    const item = document.createElement('div');
    item.className = 'url-item';
    item.dataset.index = index;

    const text = document.createElement('span');
    text.className = 'url-text';
    text.textContent = url;
    text.title = url;

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn-delete';
    deleteBtn.title = 'Remove';
    deleteBtn.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="3" y1="3" x2="9" y2="9"/><line x1="9" y1="3" x2="3" y2="9"/></svg>';

    item.append(text, deleteBtn);
    fragment.appendChild(item);
  });

  urlList.innerHTML = '';
  urlList.appendChild(fragment);
}

function addUrl() {
  const raw = urlInput.value.trim();
  if (!raw || currentUrls.includes(raw)) {
    if (raw) urlInput.select();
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

  const sorted = [...keys].sort(
    (a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b)
  );

  const fragment = document.createDocumentFragment();

  sorted.forEach((key, i) => {
    const info = MODIFIER_SYMBOLS[key] || { symbol: '', label: key };
    const badge = document.createElement('span');
    badge.className = 'key-badge';
    if (activeKeys?.has(key)) badge.classList.add('active');
    badge.textContent = `${info.symbol} ${info.label}`;
    fragment.appendChild(badge);

    if (i < sorted.length - 1) {
      const sep = document.createElement('span');
      sep.className = 'key-separator';
      sep.textContent = '+';
      fragment.appendChild(sep);
    }
  });

  shortcutKeys.appendChild(fragment);
}

function startRecording() {
  isRecording = true;
  pressedModifiers.clear();
  shortcutRecorder.classList.add('recording');
  renderShortcutBadges(null);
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
    chrome.runtime.sendMessage({ type: 'updateModifiers', modifierKeys: currentModifierKeys });
  }

  renderShortcutBadges(currentModifierKeys);
  pressedModifiers.clear();
}

shortcutRecorder.addEventListener('focus', startRecording);
shortcutRecorder.addEventListener('blur', stopRecording);

shortcutRecorder.addEventListener('keydown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!isRecording) return;

  const mod = KEY_TO_MODIFIER[e.key];
  if (mod) {
    pressedModifiers.add(mod);
    renderShortcutBadges([...pressedModifiers], pressedModifiers);
    shortcutPlaceholder.style.display = 'none';
  }
});

shortcutRecorder.addEventListener('keyup', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!isRecording || pressedModifiers.size === 0) return;

  stopRecording();
  shortcutRecorder.blur();
});

shortcutReset.addEventListener('click', () => {
  currentModifierKeys = ['Alt'];
  chrome.storage.sync.set({ modifierKeys: currentModifierKeys });
  chrome.runtime.sendMessage({ type: 'updateModifiers', modifierKeys: currentModifierKeys });
  renderShortcutBadges(currentModifierKeys);
});
