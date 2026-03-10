# Grok Voice Input Chrome Extension - Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Chrome extension that lets users hold a keyboard shortcut on any webpage to trigger Grok's speech-to-text via DOM manipulation of a background grok.com tab, then inserts the result into the current input field.

**Architecture:** Chrome Extension (Manifest V3) with a background service worker routing messages between two content scripts: one injected on all pages (handles shortcut + text insertion), one injected on grok.com (controls microphone button + extracts results). A floating indicator overlay provides visual feedback.

**Tech Stack:** Vanilla JavaScript, Chrome Extension Manifest V3, no dependencies, no build tools.

**Spec:** `docs/superpowers/specs/2026-03-09-grok-voice-input-extension-design.md`

---

## File Structure

```
grok-extensin/
├── manifest.json          # Extension manifest (permissions, content scripts, background)
├── background.js          # Service worker: message routing, state, tab management
├── content.js             # All-pages content script: shortcut listener, text insertion, indicator
├── grok-content.js        # grok.com content script: mic button control, result extraction
├── indicator.css           # Styles for the floating status indicator
├── popup.html             # Popup UI shell
├── popup.js               # Popup logic (status display, settings)
├── popup.css              # Popup styles
└── icons/                 # Extension icons (16, 48, 128)
```

---

## Chunk 1: Foundation

### Task 1: Create manifest.json

**Files:**
- Create: `manifest.json`

- [ ] **Step 1: Create the manifest file**

```json
{
  "manifest_version": 3,
  "name": "Grok Voice Input",
  "version": "1.0.0",
  "description": "Use Grok's speech-to-text on any webpage. Hold Alt+V to speak, release to insert text.",
  "permissions": [
    "activeTab",
    "tabs",
    "clipboardWrite"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "exclude_matches": ["https://grok.com/*", "https://www.grok.com/*"],
      "js": ["content.js"],
      "css": ["indicator.css"],
      "run_at": "document_idle"
    },
    {
      "matches": ["https://grok.com/*", "https://www.grok.com/*"],
      "js": ["grok-content.js"],
      "run_at": "document_idle"
    }
  ],
  "action": {
    "default_popup": "popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}
```

Note: `content.js` uses `exclude_matches` to avoid running on grok.com, preventing circular interactions where the shortcut listener on grok.com would try to control itself.

- [ ] **Step 2: Create placeholder icon files**

Create simple SVG-based PNG icons at 16x16, 48x48, 128x128. Use a microphone icon shape. For now, generate minimal placeholder PNGs (can be replaced later with proper artwork).

- [ ] **Step 3: Commit**

```bash
git add manifest.json icons/
git commit -m "feat: add extension manifest and placeholder icons"
```

---

### Task 2: Create background service worker

**Files:**
- Create: `background.js`

- [ ] **Step 1: Implement the background service worker**

The background worker manages state and routes messages between content scripts.

```javascript
// background.js

const RECOGNITION_TIMEOUT_MS = 10000; // 10 second max recording time

// State
let state = {
  recording: false,
  grokTabId: null,
  sourceTabId: null,
  timeoutId: null,
};

// Find an existing grok.com tab
async function findGrokTab() {
  const tabs = await chrome.tabs.query({ url: ['https://grok.com/*', 'https://www.grok.com/*'] });
  return tabs.length > 0 ? tabs[0].id : null;
}

// Auto-stop recording after timeout
function startRecordingTimeout() {
  clearTimeout(state.timeoutId);
  state.timeoutId = setTimeout(async () => {
    if (!state.recording) return;
    state.recording = false;

    // Stop the mic on grok tab
    try {
      await chrome.tabs.sendMessage(state.grokTabId, { type: 'GROK_STOP_MIC' });
    } catch (e) {}

    // Notify source tab of timeout
    if (state.sourceTabId) {
      try {
        await chrome.tabs.sendMessage(state.sourceTabId, {
          type: 'SHOW_ERROR',
          error: 'Recognition timed out',
        });
      } catch (e) {}
    }
    state.sourceTabId = null;
  }, RECOGNITION_TIMEOUT_MS);
}

function clearRecordingTimeout() {
  clearTimeout(state.timeoutId);
  state.timeoutId = null;
}

// Message handler
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true; // async response
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'START_RECORDING': {
      if (state.recording) return { success: false, error: 'Already recording' };

      const grokTabId = await findGrokTab();
      if (!grokTabId) {
        return { success: false, error: 'NO_GROK_TAB' };
      }

      state.recording = true;
      state.grokTabId = grokTabId;
      state.sourceTabId = sender.tab.id;

      // Tell grok content script to start
      try {
        await chrome.tabs.sendMessage(grokTabId, { type: 'GROK_START_MIC' });
        startRecordingTimeout();
        return { success: true };
      } catch (e) {
        state.recording = false;
        return { success: false, error: 'GROK_SCRIPT_ERROR' };
      }
    }

    case 'STOP_RECORDING': {
      if (!state.recording) return { success: false };

      state.recording = false;
      clearRecordingTimeout();

      // Tell grok content script to stop
      try {
        await chrome.tabs.sendMessage(state.grokTabId, { type: 'GROK_STOP_MIC' });
        return { success: true };
      } catch (e) {
        // Grok tab may have closed — notify source tab
        if (state.sourceTabId) {
          try {
            await chrome.tabs.sendMessage(state.sourceTabId, {
              type: 'SHOW_ERROR',
              error: 'Grok tab was closed during recording',
            });
          } catch (e2) {}
        }
        state.sourceTabId = null;
        return { success: false, error: 'GROK_SCRIPT_ERROR' };
      }
    }

    case 'RECOGNITION_RESULT': {
      clearRecordingTimeout();
      // Forward result from grok tab to source tab
      if (state.sourceTabId) {
        try {
          await chrome.tabs.sendMessage(state.sourceTabId, {
            type: 'INSERT_TEXT',
            text: message.text,
          });
        } catch (e) {
          // Source tab might have closed
        }
      }
      state.sourceTabId = null;
      return { success: true };
    }

    case 'RECOGNITION_ERROR': {
      clearRecordingTimeout();
      if (state.sourceTabId) {
        try {
          await chrome.tabs.sendMessage(state.sourceTabId, {
            type: 'SHOW_ERROR',
            error: message.error,
          });
        } catch (e) {}
      }
      state.recording = false;
      state.sourceTabId = null;
      return { success: true };
    }

    case 'GET_STATE': {
      return {
        recording: state.recording,
        hasGrokTab: !!(await findGrokTab()),
      };
    }

    default:
      return { error: 'Unknown message type' };
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add background.js
git commit -m "feat: add background service worker with message routing"
```

---

### Task 3: Create the indicator CSS

**Files:**
- Create: `indicator.css`

- [ ] **Step 1: Write the floating indicator styles**

```css
/* indicator.css - Floating status indicator for voice recording */

#grok-voice-indicator {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 2147483647;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: 8px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 14px;
  color: #fff;
  background: rgba(0, 0, 0, 0.85);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  pointer-events: none;
  opacity: 0;
  transform: translateY(10px);
  transition: opacity 0.2s, transform 0.2s;
}

#grok-voice-indicator.visible {
  opacity: 1;
  transform: translateY(0);
}

#grok-voice-indicator .dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

#grok-voice-indicator.recording .dot {
  background: #ef4444;
  animation: grok-pulse 1s ease-in-out infinite;
}

#grok-voice-indicator.recognizing .dot {
  background: transparent;
  border: 2px solid rgba(245, 158, 11, 0.3);
  border-top-color: #f59e0b;
  animation: grok-spin 0.6s linear infinite;
}

#grok-voice-indicator.done .dot {
  background: #22c55e;
}

#grok-voice-indicator.error .dot {
  background: #ef4444;
}

@keyframes grok-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

@keyframes grok-spin {
  to { transform: rotate(360deg); }
}
```

- [ ] **Step 2: Commit**

```bash
git add indicator.css
git commit -m "feat: add floating indicator styles"
```

---

## Chunk 2: Content Scripts

### Task 4: Create the all-pages content script

**Files:**
- Create: `content.js`

- [ ] **Step 1: Implement keyboard listener and text insertion**

```javascript
// content.js - Injected on all pages
// Handles: shortcut key (Alt+V), text insertion, status indicator

(function () {
  // Avoid double injection
  if (window.__grokVoiceInputLoaded) return;
  window.__grokVoiceInputLoaded = true;

  const SHORTCUT_KEY = 'v';
  const SHORTCUT_MODIFIER = 'altKey';

  let activeInput = null;
  let isHolding = false;

  // --- Indicator ---

  function createIndicator() {
    const el = document.createElement('div');
    el.id = 'grok-voice-indicator';
    el.innerHTML = '<span class="dot"></span><span class="label"></span>';
    document.body.appendChild(el);
    return el;
  }

  function getIndicator() {
    return document.getElementById('grok-voice-indicator') || createIndicator();
  }

  let hideTimer = null;

  function showIndicator(status, text) {
    const el = getIndicator();
    clearTimeout(hideTimer);
    el.className = `visible ${status}`;
    el.querySelector('.label').textContent = text;
  }

  function hideIndicator(delay = 0) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      const el = document.getElementById('grok-voice-indicator');
      if (el) el.className = '';
    }, delay);
  }

  // --- Keyboard Shortcut ---

  document.addEventListener('keydown', async (e) => {
    if (e.key.toLowerCase() !== SHORTCUT_KEY || !e[SHORTCUT_MODIFIER]) return;
    if (isHolding) return; // Prevent repeat
    e.preventDefault();

    isHolding = true;

    // Save the currently focused element
    activeInput = document.activeElement;

    showIndicator('recording', 'Recording...');

    const response = await chrome.runtime.sendMessage({ type: 'START_RECORDING' });
    if (!response.success) {
      isHolding = false;
      if (response.error === 'NO_GROK_TAB') {
        showIndicator('error', 'Please open grok.com first');
      } else {
        showIndicator('error', response.error || 'Error');
      }
      hideIndicator(3000);
    }
  });

  // Note: keyup does NOT check the modifier key (altKey) intentionally.
  // On keyup, the modifier state can be inconsistent (Alt may release before V).
  // We rely on isHolding being set only by a valid keydown with the modifier.
  document.addEventListener('keyup', async (e) => {
    if (e.key.toLowerCase() !== SHORTCUT_KEY || !isHolding) return;
    e.preventDefault();

    isHolding = false;
    showIndicator('recognizing', 'Recognizing...');

    await chrome.runtime.sendMessage({ type: 'STOP_RECORDING' });
  });

  // --- Incoming Messages ---

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.type) {
      case 'INSERT_TEXT': {
        insertText(message.text);
        showIndicator('done', 'Done');
        hideIndicator(2000);
        sendResponse({ success: true });
        break;
      }
      case 'SHOW_ERROR': {
        showIndicator('error', message.error || 'Recognition failed');
        hideIndicator(3000);
        sendResponse({ success: true });
        break;
      }
    }
  });

  // --- Text Insertion ---

  function insertText(text) {
    if (!text) return;

    const target = activeInput;
    if (target && isEditableElement(target)) {
      target.focus();

      // Use execCommand for best framework compatibility
      if (!document.execCommand('insertText', false, text)) {
        // Fallback: use InputEvent
        const event = new InputEvent('input', {
          inputType: 'insertText',
          data: text,
          bubbles: true,
          cancelable: true,
        });
        target.dispatchEvent(event);
      }
    } else {
      // No editable element focused, copy to clipboard
      navigator.clipboard.writeText(text).then(() => {
        showIndicator('done', 'Copied to clipboard');
        hideIndicator(2000);
      });
    }
  }

  function isEditableElement(el) {
    if (!el) return false;
    const tag = el.tagName?.toLowerCase();
    if (tag === 'input' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)) return true;
    if (tag === 'textarea') return true;
    if (el.isContentEditable) return true;
    return false;
  }
})();
```

- [ ] **Step 2: Commit**

```bash
git add content.js
git commit -m "feat: add all-pages content script with shortcut and text insertion"
```

---

### Task 5: Create the Grok content script

**Files:**
- Create: `grok-content.js`

This is the most critical and fragile part. It must interact with Grok's DOM. The selectors below are best-effort based on typical React chat UIs; they will need to be verified and adjusted against the live grok.com DOM.

- [ ] **Step 1: Implement Grok DOM controller**

```javascript
// grok-content.js - Injected only on grok.com
// Controls: microphone button clicks, recognition result extraction

(function () {
  if (window.__grokVoiceControlLoaded) return;
  window.__grokVoiceControlLoaded = true;

  // --- DOM Selectors ---
  // These selectors target Grok's voice input UI.
  // If Grok updates their DOM, these may need adjustment.

  function findMicButton() {
    // Strategy 1: Look for button with microphone-related aria-label
    const ariaButtons = document.querySelectorAll('button[aria-label]');
    for (const btn of ariaButtons) {
      const label = btn.getAttribute('aria-label').toLowerCase();
      if (label.includes('voice') || label.includes('mic') || label.includes('speech')
          || label.includes('record') || label.includes('audio')) {
        return btn;
      }
    }

    // Strategy 2: Look for buttons containing an SVG with microphone path
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const svg = btn.querySelector('svg');
      if (svg) {
        const paths = svg.querySelectorAll('path');
        for (const path of paths) {
          const d = path.getAttribute('d') || '';
          // Common microphone SVG path segments
          if (d.includes('M12') && (d.includes('19') || d.includes('14'))) {
            return btn;
          }
        }
      }
    }

    // Strategy 3: Look for a button near the textarea/input
    const textarea = document.querySelector('textarea, [contenteditable="true"]');
    if (textarea) {
      const container = textarea.closest('form') || textarea.parentElement?.parentElement;
      if (container) {
        const nearbyButtons = container.querySelectorAll('button');
        for (const btn of nearbyButtons) {
          if (btn.querySelector('svg')) {
            // Heuristic: mic button is usually not the send button
            const text = btn.textContent?.toLowerCase() || '';
            if (!text.includes('send') && !text.includes('submit')) {
              return btn;
            }
          }
        }
      }
    }

    return null;
  }

  function findInputElement() {
    // Grok's chat input - could be textarea or contenteditable div
    return document.querySelector('textarea') ||
           document.querySelector('[contenteditable="true"]');
  }

  // --- Recording Control ---

  let observer = null;
  let resultTimeout = null;

  function startRecording() {
    const micBtn = findMicButton();
    if (!micBtn) {
      chrome.runtime.sendMessage({
        type: 'RECOGNITION_ERROR',
        error: 'Extension needs update — mic button not found',
      });
      return;
    }

    // Click to start recording
    micBtn.click();

    // Check if microphone permission was granted by watching for recording UI
    // Grok typically shows a visual change (e.g., button state change) when recording starts
    setTimeout(() => {
      // If the button still looks the same after clicking, permission may have been denied
      const btn = findMicButton();
      if (btn && !isRecordingActive()) {
        chrome.runtime.sendMessage({
          type: 'RECOGNITION_ERROR',
          error: 'Microphone access denied. Please allow mic on grok.com',
        });
        return;
      }
    }, 1000);

    // Start observing for result text
    startObserving();
  }

  function isRecordingActive() {
    // Heuristic: check if Grok's UI shows recording state
    // Look for recording indicators (animated elements, changed button states, etc.)
    // This selector will need tuning during manual testing (Task 7)
    const recordingIndicators = document.querySelectorAll(
      '[class*="recording"], [class*="listening"], [data-state="recording"]'
    );
    return recordingIndicators.length > 0;
  }

  function stopRecording() {
    const micBtn = findMicButton();
    if (micBtn) {
      // Click again to stop recording
      micBtn.click();
    }

    // Set timeout for result extraction
    resultTimeout = setTimeout(() => {
      extractAndSendResult();
    }, 3000); // Wait up to 3s for result to appear after stopping
  }

  // --- Result Extraction ---

  let lastInputValue = '';

  function startObserving() {
    const input = findInputElement();
    if (!input) return;

    // Record current value so we can detect new text
    lastInputValue = getInputValue(input);

    // Watch for DOM changes in the input area
    observer = new MutationObserver(() => {
      // Don't extract during recording, wait for stop
    });

    observer.observe(input, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
    });
  }

  function extractAndSendResult() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }

    const input = findInputElement();
    if (!input) {
      chrome.runtime.sendMessage({
        type: 'RECOGNITION_ERROR',
        error: 'Could not find input element',
      });
      return;
    }

    const currentValue = getInputValue(input);
    const newText = extractNewText(currentValue, lastInputValue);

    if (newText) {
      // Clear the input field on grok.com
      clearInput(input);

      chrome.runtime.sendMessage({
        type: 'RECOGNITION_RESULT',
        text: newText,
      });
    } else {
      // Retry after a short delay - text might not be populated yet
      setTimeout(() => {
        const retryValue = getInputValue(findInputElement());
        const retryText = extractNewText(retryValue, lastInputValue);

        if (retryText) {
          clearInput(findInputElement());
          chrome.runtime.sendMessage({
            type: 'RECOGNITION_RESULT',
            text: retryText,
          });
        } else {
          chrome.runtime.sendMessage({
            type: 'RECOGNITION_ERROR',
            error: 'No speech detected',
          });
        }
      }, 2000);
    }
  }

  function getInputValue(el) {
    if (!el) return '';
    if (el.tagName?.toLowerCase() === 'textarea' || el.tagName?.toLowerCase() === 'input') {
      return el.value || '';
    }
    // contenteditable
    return el.textContent || '';
  }

  function extractNewText(currentValue, previousValue) {
    // Use prefix-based extraction instead of fragile string.replace()
    if (currentValue.startsWith(previousValue)) {
      return currentValue.slice(previousValue.length).trim();
    }
    // If the previous value is empty, the entire current value is new
    if (!previousValue) {
      return currentValue.trim();
    }
    // Fallback: if structure changed, treat entire value as new text
    return currentValue.trim();
  }

  function clearInput(el) {
    if (!el) return;
    if (el.tagName?.toLowerCase() === 'textarea' || el.tagName?.toLowerCase() === 'input') {
      el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      el.textContent = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // --- Message Listener ---

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.type) {
      case 'GROK_START_MIC':
        startRecording();
        sendResponse({ success: true });
        break;
      case 'GROK_STOP_MIC':
        stopRecording();
        sendResponse({ success: true });
        break;
    }
  });

  console.log('[Grok Voice Input] Controller loaded on grok.com');
})();
```

- [ ] **Step 2: Commit**

```bash
git add grok-content.js
git commit -m "feat: add grok.com content script with DOM controller"
```

---

## Chunk 3: Popup UI and Polish

### Task 6: Create the popup UI

**Files:**
- Create: `popup.html`
- Create: `popup.css`
- Create: `popup.js`

- [ ] **Step 1: Create popup.html**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div class="popup">
    <h1>Grok Voice Input</h1>
    <div id="status" class="status">
      <span class="status-dot"></span>
      <span class="status-text">Checking...</span>
    </div>
    <div class="shortcut-info">
      <strong>Shortcut:</strong> Hold <kbd>Alt</kbd> + <kbd>V</kbd>
    </div>
    <p class="help">Hold the shortcut key, speak, then release to insert text into the current input field.</p>
  </div>
  <script src="popup.js"></script>
</body>
</html>
```

- [ ] **Step 2: Create popup.css**

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  width: 280px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 14px;
  color: #1a1a1a;
  background: #fff;
}

.popup {
  padding: 16px;
}

h1 {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
}

.status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  background: #f5f5f5;
  margin-bottom: 12px;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ccc;
}

.status.ready .status-dot {
  background: #22c55e;
}

.status.no-tab .status-dot {
  background: #f59e0b;
}

.status.error .status-dot {
  background: #ef4444;
}

.shortcut-info {
  margin-bottom: 8px;
}

kbd {
  display: inline-block;
  padding: 2px 6px;
  font-size: 12px;
  font-family: monospace;
  background: #f0f0f0;
  border: 1px solid #ccc;
  border-radius: 3px;
}

.help {
  font-size: 12px;
  color: #666;
  line-height: 1.4;
}
```

- [ ] **Step 3: Create popup.js**

```javascript
// popup.js

async function updateStatus() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_STATE' });

    const statusEl = document.getElementById('status');
    const textEl = statusEl.querySelector('.status-text');

    if (response.recording) {
      statusEl.className = 'status ready';
      textEl.textContent = 'Recording...';
    } else if (response.hasGrokTab) {
      statusEl.className = 'status ready';
      textEl.textContent = 'Ready - grok.com tab detected';
    } else {
      statusEl.className = 'status no-tab';
      textEl.textContent = 'Open grok.com to enable voice input';
    }
  } catch (e) {
    const statusEl = document.getElementById('status');
    const textEl = statusEl.querySelector('.status-text');
    statusEl.className = 'status error';
    textEl.textContent = 'Extension error';
  }
}

document.addEventListener('DOMContentLoaded', updateStatus);
```

- [ ] **Step 4: Commit**

```bash
git add popup.html popup.css popup.js
git commit -m "feat: add popup UI with status display"
```

---

### Task 7: Manual testing and DOM selector tuning

**Files:**
- Modify: `grok-content.js` (selector adjustments)

This task requires a human to load the extension and test against the live grok.com site.

- [ ] **Step 1: Load the extension in Chrome**

1. Open `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked" and select the `grok-extensin/` directory
4. The extension should appear with the microphone icon

- [ ] **Step 2: Open grok.com and inspect the DOM**

1. Open https://grok.com in a tab
2. Open DevTools (F12)
3. Find the microphone button element
4. Note its selector: tag, classes, aria-label, parent structure
5. Find the input/textarea element
6. Note its selector

- [ ] **Step 3: Update selectors in grok-content.js**

Based on the actual DOM, update `findMicButton()` and `findInputElement()` with accurate selectors. Replace the heuristic strategies with precise ones.

- [ ] **Step 4: Test the full flow**

1. Open grok.com in one tab
2. Open any other page with an input field (e.g., Google search)
3. Click into the search input
4. Hold Alt+V, speak something, release
5. Verify: indicator shows "Recording...", then "Recognizing...", then text appears in the input

- [ ] **Step 5: Test edge cases**

- No grok.com tab open → should show "Please open grok.com first"
- No input focused → should copy to clipboard
- ContentEditable elements (e.g., Gmail compose) → should work

- [ ] **Step 6: Commit any selector adjustments**

```bash
git add grok-content.js
git commit -m "fix: tune DOM selectors for live grok.com"
```

---

### Task 8: Final cleanup and README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write a brief README**

```markdown
# Grok Voice Input

Chrome extension that uses Grok's speech-to-text to provide voice input on any webpage.

## Usage

1. Open [grok.com](https://grok.com) in a tab (keep it open)
2. Go to any webpage with an input field
3. Click into the input field
4. Hold **Alt+V**, speak, then release
5. Your speech will be transcribed and inserted into the input field

## Install

1. Clone this repository
2. Open `chrome://extensions/` in Chrome
3. Enable "Developer mode"
4. Click "Load unpacked" and select this directory

## How it Works

The extension controls Grok's voice input button via DOM manipulation in a background tab. When you hold the shortcut key, it clicks the microphone button on grok.com to start recording. When you release, it stops recording and extracts the transcribed text, then inserts it into your current input field.

## Troubleshooting

- **"Please open grok.com first"** — Open grok.com in any tab and keep it open
- **No text appears** — Make sure you've allowed microphone access on grok.com
- **Extension stopped working** — Grok may have updated their UI. Check for extension updates.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add README with usage and install instructions"
```
