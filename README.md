# Digiversum Hotkey Helper

Windows helper for sending text from a Digiversum typing lesson and for OCR hotkeys.

## Requirements

- Windows with Windows PowerShell 5.1
- Microsoft Edge
- The included Atkinson Mono font file and glyph atlas

## Setup

1. Extract the complete ZIP and double-click `Install-Helper.bat`. It copies the helper files to LocalAppData, creates a desktop launcher, and opens the Edge extension page and folder.
2. In Edge, turn on **Developer mode**, choose **Load unpacked**, and select the `Digiversum-DOM-Helper` folder shown by Explorer. This is a one-time Edge setup step.
3. Double-click the desktop `Start-Digiversum-Helper.bat` launcher. Keep its console open while using the global hotkeys.
4. On the Digiversum lesson page, click the destination area and press `1`.

The extension reads visible `.tf-aktuell` and `.tf-rest` lesson text from the page. Its toolbar popup lets you set the delay between characters from 0 to 2000 milliseconds; the default is 60 ms. Saving reloads the extension.

## Hotkeys

- `1`: Read the visible lesson text from the page and send it through the extension.
- `2`: Capture the configured screen rectangle, recognize it, and type the result. Its recognition mode alternates between Atkinson glyph matching and Windows OCR.
- `3`: Clear the local `captures` folder.
- `Ctrl+C` in the helper console: Clear `captures` and exit.

The OCR helper uses a fixed 60 ms character interval. Its capture coordinates and typing behavior are documented in [使用说明.md](使用说明.md).

## Automatic snapshots and releases

Pushing a commit to `main` builds a setup ZIP and uploads it as an Actions artifact snapshot. Open the run under **Actions** to download it. Snapshots are kept for 90 days.

Pushing a new version tag such as `v1.1.1` builds the same ZIP, uploads a snapshot for that run, and attaches the ZIP to a GitHub Release. To publish a new version:

```powershell
git tag v1.1.1
git push origin v1.1.1
```

Use a new tag for each release. The existing `v1.1.0` release was published before this workflow was added.

## Files

- `Digiversum-DOM-Helper/`: Edge extension source.
- `OCR-Hotkey-Helper.ps1`: Windows OCR and Atkinson glyph matching helper.
- `Atkinson-Glyph-Atlas.png`: Glyph atlas used by the helper.
- `AtkinsonMono500.woff2`: Font used to render the glyph atlas.
- `FONT-LICENSE-OFL.txt`: SIL Open Font License for the included font.

Local screenshots and browser profile data are intentionally excluded from Git.
