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
