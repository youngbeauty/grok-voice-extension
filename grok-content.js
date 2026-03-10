// grok-content.js - Injected only on grok.com
// Controls: microphone button clicks, recognition result extraction

(function () {
  if (window.__grokVoiceControlLoaded) return;
  window.__grokVoiceControlLoaded = true;

  // --- DOM Selectors ---
  // These selectors target Grok's voice input UI.
  // If Grok updates their DOM, these may need adjustment.

  function findMicButton() {
    // Strategy 1: Look for the button with lucide-mic SVG icon
    const btn = document.querySelector('button svg.lucide-mic')?.closest('button');
    if (btn) return btn;

    // Strategy 2: Look for button with aria-label containing "听音" (Chinese) or "mic"/"voice"
    const ariaButtons = document.querySelectorAll('button[aria-label]');
    for (const b of ariaButtons) {
      const label = b.getAttribute('aria-label').toLowerCase();
      if (label.includes('听音') || label.includes('voice') || label.includes('mic')) {
        return b;
      }
    }

    return null;
  }

  function findInputElement() {
    // Grok's chat input is a ProseMirror/tiptap contenteditable div
    return document.querySelector('div.tiptap.ProseMirror[contenteditable="true"]') ||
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
    // This selector will need tuning during manual testing
    const recordingIndicators = document.querySelectorAll(
      '[class*="recording"], [class*="listening"], [data-state="recording"]'
    );
    return recordingIndicators.length > 0;
  }

  function findConfirmButton() {
    // The confirm/checkmark button that appears during recording: aria-label="确认 (⌘D)"
    const ariaButtons = document.querySelectorAll('button[aria-label]');
    for (const b of ariaButtons) {
      const label = b.getAttribute('aria-label');
      if (label.includes('确认') || label.includes('confirm') || label.includes('done')) {
        return b;
      }
    }
    // Fallback: look for the filled round button with checkmark SVG
    return document.querySelector('button.bg-button-filled') || null;
  }

  function stopRecording() {
    const confirmBtn = findConfirmButton();
    if (confirmBtn) {
      // Click the confirm/checkmark button to stop recording
      confirmBtn.click();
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
