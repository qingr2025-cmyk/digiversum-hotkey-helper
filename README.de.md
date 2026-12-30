<p align="center">
  <img src="Digiversum-DOM-Helper/icons/icon-128.png" width="128" height="128" alt="Digiversum DOM Text Helper">
</p>

<h1 align="center">Digiversum DOM Text Helper</h1>

<p align="center">
  <a href="../../releases"><img src="https://img.shields.io/github/v/release/qingr2025-cmyk/digiversum-hotkey-helper?color=0ea5e9" alt="Release"></a>
  <a href="Digiversum-DOM-Helper/manifest.json"><img src="https://img.shields.io/badge/manifest-v3-16a34a" alt="Manifest V3"></a>
  <a href="README.de.md"><img src="https://img.shields.io/badge/license-All%20Rights%20Reserved-64748b" alt="License"></a>
  <a href="https://app.digiversum.at"><img src="https://img.shields.io/badge/platform-Digiversum-3b82f6" alt="Platform"></a>
</p>

<p align="center">
  Eine Browsererweiterung für die Lernplattform Digiversum – mit automatischem Tippen, automatischem Weiterblättern auf Ergebnis-Seiten und durchgehendem Ausführen über mehrere Übungen und Level hinweg.
</p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a>
</p>

> **Dokumentationshinweis**: Die vereinfachte chinesische Fassung ist die ursprüngliche und maßgebliche Quelle. Die englische und deutsche Fassung wurden zu Referenzzwecken mit KI übersetzt; bei inhaltlichen Abweichungen gilt die vereinfachte chinesische Fassung.

---

## Funktionen

### Automatisches Tippen
- **Reguläre Textübungen** — automatisch tippen, Ergebnis-Seite behandeln, Wiederholung, nächste Übung
- **Neue-Tasten-Übungen** — erkennt das Zielzeichen und sendet die passende Taste samt Modifikatoren
- **Wörterregen** — automatisch tippen und Levelabschluss behandeln
- **Duell** — automatisch tippen und nächste Runde starten
- **Rennen** — automatisch tippen und nächste Runde starten
- **Tresor knacken** — erfasst die Leuchtsequenz und spielt sie automatisch ab
- **Blitzwissen** — wählt automatisch eine Kategorie und tippt passende Begriffe, mit lokalen Wortlisten und deutscher Wikipedia als Fallback

### Tastenkürzel

| Taste | Funktion |
|---|---|
| `1` | Aktuellen Abschnitt tippen |
| `2` | Alle Abschnitte der aktuellen Übung tippen |
| `3` | Dauerbetrieb: tippen, Ergebnisse bestätigen, nächste Übung / Runde / Level |
| `Leertaste` | Laufende Automatik stoppen |

### Einstellungen
- Verzögerung zwischen Zeichen (0–2000 ms)
- Tastaturlayout (Deutsch QWERTZ / US QWERTY)
- Ein-/Ausschalten pro Tastenkürzel
- Leertaste-zum-Stoppen ein/aus
- Letztes Aktivitätsprotokoll (kopieren / leeren)

---

## Installation

### Edge / Chrome / andere Chromium-Browser

1. Auf der [Releases](../../releases)-Seite die aktuelle `digiversum-helper-vX.Y.Z.zip` herunterladen
2. In ein festes Verzeichnis entpacken
3. `edge://extensions` (bzw. `chrome://extensions`) öffnen
4. **Entwicklermodus** aktivieren
5. **Entpackte Erweiterung laden** anklicken und das Verzeichnis **`Digiversum-DOM-Helper`** auswählen (das mit der `manifest.json`)
6. `app.digiversum.at` öffnen, Erweiterungssymbol anklicken und einstellen

### Aus dem Quellcode

```bash
git clone https://github.com/qingr2025-cmyk/digiversum-hotkey-helper.git
```

Die Erweiterung selbst liegt im Verzeichnis `Digiversum-DOM-Helper/`. Auf der Erweiterungsseite **Entpackte Erweiterung laden** anklicken und dieses Verzeichnis auswählen.

---

## Verwendung

1. Eine Digiversum-Übung oder ein Spiel öffnen
2. Erweiterungssymbol anklicken und das Tastaturlayout auf **Deutsch QWERTZ** (Standard) prüfen
3. Zifferntaste drücken, um die Automatik zu starten:
   - **Reguläre Übungen**: `1` aktueller Abschnitt, `2` alle Abschnitte, `3` abschließen und weiter
   - **Wörterregen / Duell / Rennen / Tresor / Blitzwissen**: `3` zum Starten
4. **Leertaste** drücken zum Stoppen
5. Im Protokoll Fortschritt, bestandene Level und Fehler prüfen

### Empfohlene Verzögerungen

| Szenario | Wert (ms) |
|---|---|
| Reguläre Textübungen | 40–60 |
| Neue-Tasten-Übungen | 60 |
| Wörterregen | 20–40 |
| Duell / Rennen | 15–30 |
| Tresor | 80–120 |
| Blitzwissen | 10–25 |

Der Wert aus **Verzögerung zwischen Zeichen (ms)** wird direkt verwendet. Duell / Rennen erzwingen mindestens 15 ms.

---

## Tastaturlayout

Digiversum ist für deutsches QWERTZ ausgelegt. Hauptunterschiede zu US QWERTY:

| Zeichen | Physische Taste (DE QWERTZ) | Physische Taste (US QWERTY) |
|---|---|---|
| `z` | `KeyY` | `KeyZ` |
| `y` | `KeyZ` | `KeyY` |

Die Erweiterung sendet `KeyboardEvent.code` passend zum gewählten Layout. Standard ist Deutsch QWERTZ; im Popup umschaltbar.

---

## Protokoll

Unten im Popup wird ein **Aktivitätsprotokoll** angezeigt. Beispiel:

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

Über **Protokoll kopieren** lässt sich der Inhalt für Fehlermeldungen exportieren.

---

## Häufige Fragen

### Taste 3 reagiert nicht
- Erweiterung aktiviert?
- Seite nach Laden / Aktualisieren der Erweiterung neu geladen?
- Tastenkürzel im Popup aktiviert?
- Protokoll auf Fehlermeldungen prüfen

### Ein Zeichen lässt sich nicht tippen
- Tastaturlayout-Einstellung prüfen
- Bei Deutsch QWERTZ sind die physischen Tasten für `z` und `y` vertauscht

### Ergebnis-Seite wird nicht weitergeblättert
- Die Erweiterung sendet 3 Runden × 3 `Enter`; bei komplettem Fehlschlag wird gestoppt
- Prüfen, ob weitere Dialoge auf der Seite offen sind

### Kontosicherheit
- Die Erweiterung sendet nur Tastaturereignisse auf der Seite; sie verändert keine Anfragen und liest keine Kontodaten
- Tippgeschwindigkeit hängt von der eingestellten Verzögerung ab
- Verzögerung ≥ 15 ms halten und keinen langen unbeaufsichtigten Betrieb durchführen

### Tastenkürzel deaktivieren
Popup öffnen, Häkchen entfernen, speichern.

---

## Berechtigungen

In `Digiversum-DOM-Helper/manifest.json` deklariert:

| Berechtigung | Zweck |
|---|---|
| `storage` | Lokale Einstellungen (Verzögerung, Kürzel-Schalter, Layout, Protokoll) |
| `https://app.digiversum.at/*` | Automatik-Skript in Digiversum-Seiten einbinden |

Keine Netzwerkanfrage-Berechtigung. Keine Datenübertragung an Server. Kein Zugriff auf Seiten außerhalb von Digiversum.

---

## Dateistruktur

```text
digiversum-hotkey-helper/
├─ Digiversum-DOM-Helper/
│  ├─ icons/
│  │  ├─ icon.svg
│  │  ├─ icon-16.png
│  │  ├─ icon-32.png
│  │  ├─ icon-48.png
│  │  └─ icon-128.png
│  ├─ manifest.json    Manifest (Version, Berechtigungen, Content-Skript)
│  ├─ popup.html       UI des Einstellungs-Popups
│  ├─ popup.js         Logik des Einstellungs-Popups
│  └─ content.js       Kern-Automatik, in Seiten injiziert
├─ README.md           Vereinfachte chinesische Dokumentation
├─ README.en.md        Englische Dokumentation
└─ README.de.md        Deutsche Dokumentation
```

---

## Changelog

Vollständige Historie auf der [Releases](../../releases)-Seite.

### v1.2.0
- Automatik für Rennen hinzugefügt
- Automatik für Blitzwissen mit über 50 lokalen Kategorie-Wortlisten hinzugefügt
- Blitzwissen fragt deutsche Wikipedia im Hintergrund ab und wechselt bei fehlendem lokalen Treffer auf Wiki-Begriffe
- Zuordnung von `z`/`y` auf physische Tasten im deutschen Layout korrigiert
- Deutsche Satzzeichen-Zuordnung und Backspace-Unterstützung in `dispatchLessonKey`
- Kategorie-Zuordnung für `Insekten und Spinnen`, `Dinge im Garten`, `Österreichische Speisen` korrigiert

---

## Haftungsausschluss

Dieses Projekt steht in keiner Verbindung zu Digiversum. Nur für persönliches Lernen und technische Untersuchungen gedacht.

- Der Autor haftet nicht für Folgen der Nutzung dieser Erweiterung
- Vor der Nutzung die Vorgaben der Schule oder Einrichtung prüfen
- Bei Aufforderung durch die Plattform wird das Projekt zeitnah entfernt

---

## Lizenz

Für dieses Repository wurde keine Open-Source-Lizenz hinzugefügt. Alle Rechte vorbehalten.

- Nur für persönliches Lernen, Forschung und private Nutzung
- Keine Weitergabe, Veröffentlichung geänderter Versionen oder kommerzielle Nutzung ohne Zustimmung des Autors
- Vor Wiederverwendung von Code bitte den Autor kontaktieren
