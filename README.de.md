# Digiversum Web-Tippassistent

[中文](README.md) · [English](README.en.md)

Diese Microsoft-Edge-Erweiterung reagiert auf Digiversum-Seiten nur auf `1`. Sie liest sichtbare Texte aus `.tf-aktuell` und `.tf-rest` in DOM-Reihenfolge und sendet sie an die aktive Übungsseite.

## Installation

1. Das Release-ZIP entpacken und `Install-Helper.bat` doppelklicken.
2. Edge öffnet die Erweiterungsverwaltung und den Erweiterungsordner. Den Entwicklermodus einschalten, **Entpackte Erweiterung laden** wählen und den Ordner `Digiversum-DOM-Helper` auswählen. Dieser manuelle Schritt ist nur beim ersten Mal nötig.
3. Danach `Start-Digiversum-Helper.bat` auf dem Desktop starten, um die Digiversum-Übungsseite zu öffnen.
4. Den Zielbereich auf der Übungsseite anklicken und `1` drücken.

Im Popup der Erweiterung in der Edge-Symbolleiste lässt sich der Zeichenabstand zwischen 0 und 2000 ms einstellen. Der Standardwert ist 60 ms. Beim Speichern wird die Erweiterung neu geladen.

## GitHub Actions

Ein Push auf `main` erstellt ein Actions-Snapshot-ZIP. Es ist im Bereich **Artifacts** des jeweiligen Laufs 90 Tage lang verfügbar. Ein neuer `v*`-Tag erstellt ein Snapshot und hängt dasselbe ZIP an ein Release mit chinesischen und englischen Hinweisen an.

```powershell
git tag v1.2.1
git push origin v1.2.1
```

## Dateien

- `Digiversum-DOM-Helper/`: Quellcode der Edge-Erweiterung.
- `Install-Helper.bat`: kopiert die Erweiterung und öffnet den Ordner für das erstmalige Laden.
- `Start-Digiversum-Helper.bat`: öffnet die Digiversum-Übungsseite.
