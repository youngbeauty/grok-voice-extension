# Grok Voice Input Chrome Extension - Design Spec

## Overview

A Chrome extension that leverages Grok's free speech-to-text on grok.com to provide voice input on any webpage. User holds a keyboard shortcut, speaks, releases the key, and the recognized text is automatically inserted into the currently focused input field.

## Core Experience

**Hold Alt+V → Speak → Release → Text appears in current input**

## Architecture

### Components

1. **Background Service Worker** (`background.js`) - Message routing between content scripts, state management
2. **Page Content Script** (`content.js`) - Injected on all pages. Listens for keydown/keyup on the configured shortcut, records the active element, receives recognized text and inserts it
3. **Grok Content Script** (`grok-content.js`) - Injected only on grok.com. Controls the microphone button via DOM manipulation, extracts recognized text via MutationObserver
4. **Popup UI** (`popup.html/js/css`) - Simple status page showing connection state and settings

### Data Flow

1. User presses shortcut key on any page
2. Page content script captures keydown, records `document.activeElement`, sends message to background
3. Background activates grok.com tab's content script
4. Grok content script clicks microphone button to start recording
5. User releases key → background notifies grok content script to stop recording
6. Grok content script observes DOM for recognition result, extracts text
7. Text sent via background to originating page's content script
8. Content script inserts text into the saved input element using `execCommand('insertText')` or InputEvent

## Implementation Details

### Keyboard Shortcut

- Content script listens for keydown/keyup events (not Chrome commands API) to support hold-to-talk
- Default: `Alt+V`
- Prevents default behavior while held

### Grok Page DOM Manipulation

- Locate microphone button via CSS selectors (aria-label, SVG icon characteristics)
- Click to start recording on keydown, click again to stop on keyup
- Use MutationObserver on the input/textarea to capture recognized text
- Clear Grok's input field after extracting the result

### Text Insertion

- Save reference to `document.activeElement` at keydown time
- On result: restore focus, use `execCommand('insertText')` for framework compatibility
- Fallback: if no input focused, copy to clipboard via `navigator.clipboard.writeText()`

### Status Indicator

- Floating overlay in bottom-right corner of the current page
- States: "Recording..." (red dot), "Recognizing..." (spinner), "Done" (brief green), Error (red text)
- Auto-dismisses after 2 seconds on success

### Error Handling

- No grok.com tab open → prompt to open one
- Microphone permission denied → guide user to allow on grok.com
- DOM selector broken (Grok update) → "Extension needs update"
- Recognition timeout (10s) → auto-stop, show "Timeout"
- No focused input → copy result to clipboard

## File Structure

```
grok-extensin/
├── manifest.json
├── background.js
├── content.js
├── grok-content.js
├── popup.html
├── popup.js
├── popup.css
├── indicator.css
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

## Technical Decisions

- **Manifest V3** - Required for new Chrome extensions
- **No build tools** - Project is small, vanilla JS sufficient
- **No dependencies** - Keep it simple and maintainable
- **Content script keydown/keyup** - Enables true hold-to-talk (Chrome commands API doesn't support this)
