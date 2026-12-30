<p align="center">
  <img src="Digiversum-DOM-Helper/icons/icon-128.png" width="128" height="128" alt="Digiversum DOM Text Helper">
</p>

<h1 align="center">Digiversum DOM Text Helper</h1>

<p align="center">
  <a href="../../releases"><img src="https://img.shields.io/github/v/release/qingr2025-cmyk/digiversum-hotkey-helper?color=0ea5e9" alt="Release"></a>
  <a href="Digiversum-DOM-Helper/manifest.json"><img src="https://img.shields.io/badge/manifest-v3-16a34a" alt="Manifest V3"></a>
  <a href="README.en.md"><img src="https://img.shields.io/badge/license-All%20Rights%20Reserved-64748b" alt="License"></a>
  <a href="https://app.digiversum.at"><img src="https://img.shields.io/badge/platform-Digiversum-3b82f6" alt="Platform"></a>
</p>

<p align="center">
  A browser extension for the Digiversum learning platform, providing auto-typing, automatic result-screen advancing, and continuous multi-exercise execution for typing exercises and bundled games.
</p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.de.md">Deutsch</a>
</p>

> **Documentation note**: The Simplified Chinese version of this documentation is the original and authoritative source. The English and German versions are AI-translated for reference only; in case of any semantic discrepancy, the Simplified Chinese version prevails.

---

## Features

### Auto-typing
- **Regular text exercises** — auto-typing, result screens, retries, next exercise
- **New-key exercises** — detects target symbols and sends the correct key + modifiers
- **Wörterregen** — auto-typing and automatic level-complete handling
- **Duell** — auto-typing and automatic next-round handling
- **Rennen** — auto-typing and automatic next-round handling
- **Tresor knacken** — records the light sequence and replays it automatically
- **Blitzwissen** — selects a category automatically, types valid terms, with local word banks and German Wikipedia fallback

### Shortcuts

| Key | Action |
|---|---|
| `1` | Type the current part |
| `2` | Type all parts of the current exercise |
| `3` | Continuous mode: type, advance results, continue to the next exercise / round / level |
| `Space` | Stop the running automation |

### Settings panel
- Delay between characters (0–2000 ms)
- Keyboard layout (German QWERTZ / US QWERTY)
- Per-shortcut enable / disable toggles
- Space-to-stop toggle
- Recent activity log (copy / clear)

---

## Installation

### Edge / Chrome / other Chromium browsers

1. Go to [Releases](../../releases) and download the latest `digiversum-helper-vX.Y.Z.zip`
2. Extract it to a fixed directory
3. Open `edge://extensions` (or `chrome://extensions`)
4. Enable **Developer mode**
5. Click **Load unpacked** and select the **`Digiversum-DOM-Helper`** directory (the one containing `manifest.json`)
6. Open `app.digiversum.at` and click the extension icon to configure

### From source

```bash
git clone https://github.com/qingr2025-cmyk/digiversum-hotkey-helper.git
```

The extension itself lives in the `Digiversum-DOM-Helper/` directory. In the extensions page click **Load unpacked** and select that directory.

---

## Usage

1. Open any Digiversum exercise or game
2. Click the extension icon and confirm the keyboard layout is **German QWERTZ** (default)
3. Press a number key to start automation:
   - **Regular exercises**: `1` current part, `2` all parts, `3` finish and go to next
   - **Wörterregen / Duell / Rennen / Tresor / Blitzwissen**: `3` to start
4. Press **Space** to stop
5. Check the activity log for progress, levels passed, and errors

### Suggested delays

| Scenario | Value (ms) |
|---|---|
| Regular text exercises | 40–60 |
| New-key exercises | 60 |
| Wörterregen | 20–40 |
| Duell / Rennen | 15–30 |
| Tresor | 80–120 |
| Blitzwissen | 10–25 |

The value in **Delay between characters (ms)** is used as-is. Duell / Rennen enforce a 15 ms minimum.

---

## Keyboard layout

Digiversum is designed for German QWERTZ. Key differences vs. US QWERTY:

| Character | German QWERTZ physical key | US QWERTY physical key |
|---|---|---|
| `z` | `KeyY` | `KeyZ` |
| `y` | `KeyZ` | `KeyY` |

The extension dispatches `KeyboardEvent.code` according to the selected layout. Default is German QWERTZ; switchable from the popup.

---

## Log

The popup shows a **Recent activity log** recording key steps. Example format:

```text
18:39:26 [INFO] 开始 Tresor knacken 自动玩。
18:39:26 [INFO] 按空格开始新序列。
18:39:26 [INFO] k1 亮起：t=Q
18:39:27 [INFO] k2 亮起：t=M
18:39:28 [INFO] k3 亮起：t=S
18:39:29 [INFO] 重放序列（3 项）：k1(Q) → k2(M) → k3(S)
18:39:29 [INFO] 发送 "Q"
18:39:29 [INFO] 发送 "M"
18:39:29 [INFO] 发送 "S"
```

Use the **Copy log** button to export it when reporting issues.

---

## FAQ

### Pressing 3 does nothing
- Confirm the extension is enabled
- Confirm the page was refreshed after loading or updating the extension
- Confirm the shortcut is enabled in the settings panel
- Check the log for error messages

### A character won't type
- Check the keyboard layout setting
- On German QWERTZ the physical keys for `z` and `y` are swapped

### Result screen not advancing
- The extension sends 3 rounds × 3 `Enter` presses; it stops with an error if all fail
- Check for other open dialogs on the page

### Account safety
- The extension only dispatches keyboard events on the page; it does not modify requests or read account data
- Typing speed depends on the configured delay
- Keep delay ≥ 15 ms and avoid long unattended runs

### Disable a shortcut
Open the popup, uncheck the corresponding option, and save.

---

## Permissions

Declared in `Digiversum-DOM-Helper/manifest.json`:

| Permission | Purpose |
|---|---|
| `storage` | Store local settings (delay, shortcut toggles, layout, logs) |
| `https://app.digiversum.at/*` | Inject the automation script into Digiversum pages |

No network-request permission. No data is sent to any server. No pages other than Digiversum are accessed.

---

## File structure

```text
digiversum-hotkey-helper/
├─ Digiversum-DOM-Helper/
│  ├─ icons/
│  │  ├─ icon.svg
│  │  ├─ icon-16.png
│  │  ├─ icon-32.png
│  │  ├─ icon-48.png
│  │  └─ icon-128.png
│  ├─ manifest.json    Extension manifest (version, permissions, content script)
│  ├─ popup.html       Settings panel UI
│  ├─ popup.js         Settings panel logic
│  └─ content.js       Core automation logic injected into pages
├─ README.md           Simplified Chinese documentation
├─ README.en.md        English documentation
└─ README.de.md        German documentation
```

---

## Changelog

See the [Releases](../../releases) page for full history.

### v1.2.0
- Added auto-play for Rennen
- Added auto-play for Blitzwissen with 50+ local category word banks
- Blitzwissen queries German Wikipedia in the background and switches to wiki terms when no local match is found
- Fixed `z`/`y` physical key mapping on German layout
- Added German punctuation mapping and Backspace support to `dispatchLessonKey`
- Fixed category matching for `Insekten und Spinnen`, `Dinge im Garten`, `Österreichische Speisen`

---

## Disclaimer

This project is not affiliated with Digiversum. For personal study and technical research only.

- The author is not responsible for any consequences of using this extension
- Check your school's or institution's policy before use
- If requested by the platform, this project will be removed promptly

---

## License

No open-source license is attached to this repository. All rights reserved by default.

- For personal study, research, and private use only
- Do not redistribute, republish modified versions, or use commercially without the author's permission
- Contact the author before reusing any part of the code
