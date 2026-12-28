# Digiversum Web Typing Helper

[中文](README.md) · [Deutsch](README.de.md)

This Microsoft Edge extension responds only to `1` on Digiversum pages. It reads visible `.tf-aktuell` and `.tf-rest` text in DOM order and sends it to the focused lesson page.

## Install

1. Extract the Release ZIP and double-click `Install-Helper.bat`.
2. Edge opens the extensions page and the extension folder. Turn on Developer mode, choose **Load unpacked**, and select `Digiversum-DOM-Helper`. This manual load is required once.
3. After that, launch `Start-Digiversum-Helper.bat` from the Desktop to open the Digiversum lesson page.
4. Click the destination area in the lesson and press `1`.

Open the extension popup from the Edge toolbar to adjust the character interval from 0 to 2000 ms. The default is 60 ms. Saving reloads the extension.

## GitHub Actions

A push to `main` creates an Actions snapshot ZIP, available from that run's **Artifacts** section for 90 days. Pushing a new `v*` tag creates a snapshot and attaches the same ZIP to a bilingual Chinese and English Release.

```powershell
git tag v1.2.1
git push origin v1.2.1
```

## Files

- `Digiversum-DOM-Helper/`: Edge extension source.
- `Install-Helper.bat`: copies the extension and opens its first-load location.
- `Start-Digiversum-Helper.bat`: opens the Digiversum lesson page.
