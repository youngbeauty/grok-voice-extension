// content.js - Injected on all pages
// Handles: shortcut key (Cmd+V on Mac), text insertion, status indicator

(function () {
  // Avoid double injection
  if (window.__grokVoiceInputLoaded) return;
  window.__grokVoiceInputLoaded = true;

  const SHORTCUT_KEY = 'q';
  const SHORTCUT_MODIFIER = null; // No modifier, single key press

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
    if (e.key.toLowerCase() !== SHORTCUT_KEY) return;
    if (SHORTCUT_MODIFIER && !e[SHORTCUT_MODIFIER]) return;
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
