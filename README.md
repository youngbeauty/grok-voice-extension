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
