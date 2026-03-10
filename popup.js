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
