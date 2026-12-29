[中文](README.md) · [English](README.en.md) · [Deutsch](README.de.md)

# Digiversum DOM Text Helper

Browsererweiterung für die Lernplattform [Digiversum](https://app.digiversum.at). Bietet automatisches Tippen, automatisches Weiterblättern auf Ergebnis-Seiten und durchgehendes Ausführen über mehrere Übungen und Level hinweg – für Tipp-Übungen und die zugehörigen Mini-Spiele.

---

## Funktionen

### Automatisches Tippen
- **Reguläre Textübungen** — automatisch tippen, Ergebnis-Seite behandeln, Wiederholung, nächste Übung
- **Neue-Tasten-Übungen** — erkennt das Zielzeichen und sendet die passende Taste samt Modifikatoren
- **Wörterregen** — automatisch tippen und Levelabschluss behandeln
- **Duell** — automatisch tippen und nächste Runde starten
- **Tresor knacken** — erfasst die Leuchtsequenz und spielt sie automatisch ab

### Tastenkürzel

| Taste | Funktion |
|---|---|
| `1` | Aktuellen Abschnitt tippen |
| `2` | Alle Abschnitte der aktuellen Übung tippen |
| `3` | Dauerbetrieb: tippen, Ergebnisse bestätigen, nächste Übung |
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
5. **Entpackte Erweiterung laden** anklicken und das Verzeichnis mit der `manifest.json` auswählen
6. `app.digiversum.at` öffnen, Erweiterungssymbol anklicken und einstellen

### Aus dem Quellcode

```bash
git clone https://github.com/<your-username>/digiversum-helper.git
```

Auf der Erweiterungsseite **Entpackte Erweiterung laden** anklicken und das Verzeichnis `digiversum-helper/` auswählen.

---

## Verwendung

1. Eine Digiversum-Übung oder ein Spiel öffnen
2. Erweiterungssymbol anklicken und das Tastaturlayout auf **Deutsch QWERTZ** (Standard) prüfen
3. Zifferntaste drücken, um die Automatik zu starten:
   - **Reguläre Übungen**: `1` aktueller Abschnitt, `2` alle Abschnitte, `3` abschließen und weiter
   - **Wörterregen / Duell / Tresor**: `3` zum Starten
4. **Leertaste** drücken zum Stoppen
5. Im Protokoll Fortschritt, bestandene Level und Fehler prüfen

### Empfohlene Verzögerungen

| Szenario | Wert (ms) |
|---|---|
| Reguläre Textübungen | 40–60 |
| Neue-Tasten-Übungen | 60 |
| Wörterregen | 20–40 |
| Duell | 15–30 |
| Tresor | 80–120 |

Der Wert aus **Verzögerung zwischen Zeichen (ms)** wird direkt verwendet. Duell erzwingt mindestens 15 ms.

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

In `manifest.json` deklariert:

| Berechtigung | Zweck |
|---|---|
| `storage` | Lokale Einstellungen (Verzögerung, Kürzel-Schalter, Layout, Protokoll) |
| `https://app.digiversum.at/*` | Automatik-Skript in Digiversum-Seiten einbinden |

Keine Netzwerkanfrage-Berechtigung. Keine Datenübertragung an Server. Kein Zugriff auf Seiten außerhalb von Digiversum.

---

## Dateistruktur

```text
digiversum-helper/
├─ manifest.json    Manifest (Version, Berechtigungen, Content-Skript)
├─ popup.html       UI des Einstellungs-Popups
├─ popup.js         Logik des Einstellungs-Popups
├─ content.js       Kern-Automatik, in Seiten injiziert
├─ LICENSE          Lizenz
├─ README.md        Chinesische Dokumentation
├─ README.en.md     Englische Dokumentation
└─ README.de.md     Deutsche Dokumentation
```

---

## Changelog

Vollständige Historie auf der [Releases](../../releases)-Seite.

### v1.1.0
- Automatik für Wörterregen, Duell und Tresor knacken hinzugefügt
- Tastaturlayout-Einstellung (Deutsch QWERTZ / US QWERTY)
- Zuordnung von `z`/`y` auf physische Tasten im deutschen Layout korrigiert
- Weiter-Taste auf Ergebnis-Seiten auf `Enter` umgestellt
- Meilenstein-Dialog (Level 5 Meilenstein) wird erkannt
- Ereignisversand in `inert`-Containern korrigiert
- Einheitliche Tippgeschwindigkeit für alle Modi

---

## Haftungsausschluss

Dieses Projekt steht in keiner Verbindung zu Digiversum. Nur für persönliches Lernen und technische Untersuchungen gedacht.

- Der Autor haftet nicht für Folgen der Nutzung dieser Erweiterung
- Vor der Nutzung die Vorgaben der Schule oder Einrichtung prüfen
- Bei Aufforderung durch die Plattform wird das Projekt zeitnah entfernt

---

## Lizenz

Veröffentlicht unter der MIT-Lizenz. Siehe [LICENSE](LICENSE).
