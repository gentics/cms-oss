---
paths:
  - "**/*.{tsx,css}"
---

# Gentics GenAIx UI: Design-System

Dieses Dokument beschreibt die gemeinsame Designsprache von Workspace UI und Design Studio: Farben, Schrift, Abstände, Formen, Schatten, Icons, Bewegung, Zustände und die Bausteine des gemeinsamen Komponenten-Layers. Die Werte der Tokens stehen als CSS Custom Properties in den globalen Styles von `libs/shared`; dieses Dokument sagt, wofür welcher Token da ist.

Layout und Bausteine, die es nur in der Workspace UI gibt: `design-workspace.md` (§11, §12).

---

## 1. Grundregeln

1. **Nur Tokens.** Jede Farbe, jeder Radius, Schatten, jede Dauer und jede Schriftgröße kommt aus einem Token. Keine weiteren Hex- oder Alpha-Werte.
2. **Fehlt ein Wert,** gilt der nächstliegende Token.
3. **Beide Themes.** Jeder Baustein funktioniert in Hell und Dunkel. Farben laufen immer über Tokens; beim Theme-Wechsel ändert sich nur der Farbblock der Tokens.
4. **Barrierefreiheit geht vor Branding** (WCAG 2.2 AA), mit zwei festgelegten Ausnahmen (§4.1, §4.2).

---

## 2. Look & Feel

- **Ruhiges Werkzeug, keine Marketing-Seite.** Das Interface wirkt wie eine IDE: feste Spalten, klare 1-px-Linien, dichte, aber luftige Listen. Die bunte Fläche ist die **Vorschau der Website**, nicht die Arbeitsoberfläche drumherum.
- **Weiß trägt.** Arbeitsflächen, Chat, Panels, Karten und Formulare sind weiß (`--bg-surface`). Getönte Flächen (`--bg-subtle`) gibt es nur klein: Hover, Chips, Kopfzeilen von Chat-Karten, Fußleisten.
- **Blau heißt: interaktiv.** Azure/Akzent markieren nur Aktion, Auswahl, Fokus und Verweise. Blau ist nie Dekoration und nie Fließtext.
- **Hierarchie über Größe und Farbe, nicht über Gewicht** (§5).
- **Eins nach dem anderen.** Ein Schritt ist sichtbar, der Rest wartet. Keine Erklär- oder Hinweiszeilen unter Bausteinen: Labels und Zustände sprechen für sich.
- **Bewegung ist kurz und hat eine Richtung.** Dinge steigen leicht auf oder erscheinen an Ort und Stelle. Nichts springt oder federt (Ausnahme: das Erfolgs-Häkchen).

---

## 3. Farben

### 3.1 Tokens

Jede Farbe, die mit Transparenz gebraucht wird, hat eine `-rgb`-Variante (`rgba(var(--interactive-rgb), .10)`). Nur der Farbblock wechselt zwischen den Themes.

| Token | Rolle |
|---|---|
| `--fg-primary` | Primärer Text, Überschriften, Werte, starke Labels |
| `--fg-primary-rgb` | Basis für Linien, Scrollbar, Skeletons |
| `--fg-secondary` | Sekundärer Text, Beschreibungen, Tabellenköpfe |
| `--fg-secondary-rgb` | Basis für Feldränder, Chevrons u. Ä. |
| `--fg-muted` | Meta-Text, Zähler, Overlines, Platzhalter |
| `--interactive` | Aktiver Zustand, Fokus, Auswahlrahmen, Icon-Akzent, Links |
| `--interactive-fill` | Füllung primärer Buttons, Senden, Häkchen-Boxen |
| `--interactive-rgb` | Basis aller blauen Hover-/Auswahl-Flächen (§3.2) |
| `--bg-surface` | Panels, Karten, Chat-Karten, Popover, Inputs |
| `--bg-canvas` | Fläche hinter Chat und Spalten |
| `--bg-subtle` | Kleine Füllungen: Zeilen-Hover, Chips, Kopf-/Fußleisten |
| `--bg-preview-stage` | Nur die Bühne hinter der Seiten-Vorschau |
| `--bg-solid` / `--fg-on-solid` | Dunkle Fläche und Text darauf: eigene Chat-Nachricht, Toast, Auswahl-Leiste, Primär-Button auf dunklen Flächen |
| `--agent-message-bg` / `--agent-message-border` | Hintergrund und Rand der Agent-Nachricht |
| `--border-subtle` | Standard-Trennlinie, Kartenrand |
| `--border-strong` | Stärkerer Rand: Buttons, Popover, Composer |
| `--border-field` | Rand von Eingabefeldern (§4.2) |
| `--shadow-tone-rgb` | Farbe aller Schatten und Backdrops |
| `--error` / `--error-bg` | Fehler, blockierende Prüfung, Löschen |
| `--warning` / `--warning-bg` | Warnung, gesperrtes Element, neuer Tag-Typ |
| `--success` / `--success-bg` | Erfolg, bestandene Prüfung, geänderte Stelle |

### 3.2 Blaue Zustandsflächen (Alpha von `--interactive-rgb` auf `--bg-surface`)

| Zweck | Wert | Beispiele |
|---|---|---|
| Hover leicht | `.05`–`.07` | Menüeinträge, To-do-Zeilen, sekundärer Button (`.06`) |
| Hover Icon/Ghost | `.10` | Icon-Buttons, Ghost-Buttons, Marke in der Topbar |
| Ausgewählt | Fläche `.09` + Rand `.26` | Aktive Session, aktuelle Seite, gewählte Tabellenzeile |
| Gedrückt / an | `.14`–`.16` | Toggle-Icon-Button, aktiver Viewport, aktiver Tab (`.12` + Rand `.28`), sekundärer und Ghost-Button beim Drücken (`.14`) |
| Verweis / Chip | Fläche `.13` + Rand `.30` | `@`-Token, Referenz-Chip |
| Fokus-Halo (Felder) | `0 0 0 3px rgba(interactive, .16)` | Inputs, Suchfeld, Textarea |
| Treffer-Markierung | `.26`–`.30` | `<mark>` in Suchergebnissen |

Zeilen-Hover in Listen (Sessions, Tabellen, Auswahllisten) nutzt `--bg-subtle` statt Blau.

### 3.3 Status-Farben

- Status nie nur über Farbe: immer **Icon + Text** (z. B. `circle-alert` + „2 fehlen“).
- Status-Chip: Text `--error|--warning|--success` auf `--error-bg|--warning-bg|--success-bg`.
- Prüfzeile mit Fehler: Rand `rgba(error, .30)` plus **3 px** linke Kante in `--error`; Warnung: 3 px linke Kante in `--warning`.
- Ungültiges Feld: Rand `rgba(error, .55)`, Fläche `--error-bg`, Pflicht-Stern in `--error`.
- „Neuer Tag-Typ“ / gesperrt durch Template: Warn-Familie (`--warning-bg`, Rand `rgba(warning, .45)`).

---

## 4. Kontrast

Schwellen nach WCAG 2.2 AA: **1.4.3** Text ≥ 4.5:1 (große Schrift ≥ 3:1; groß heißt ≥ 24 px regulär oder ≥ 18,66 px fett, Medium 500 zählt nicht als fett); **1.4.11** UI-Grenzen und Fokus ≥ 3:1. Die Text- und Flächen-Paare der Tokens erfüllen das; Ausnahmen gibt es nur in §4.1 und §4.2.

**Meta-Text:** Informationstragender Text ist nie heller als `--fg-muted`. Ausgenommen sind deaktivierte Elemente und reine Deko-Icons.

### 4.1 Ausnahme: Markenblau als Fläche und Linkfarbe

Primäre Buttons, Senden, aktive Checkboxen und Plan-Schritte nutzen `--interactive-fill` mit weißem Inhalt, Hover `--interactive`. Textlinks und Text-Buttons (z. B. „Show all“, „Add step“) nutzen `--interactive`. Diese Paare liegen bei 2.35–3.06:1 und damit unter WCAG 1.4.3. Das ist festgelegt.

- Gilt **nur** für die genannten Stellen.
- Kein Fließtext, keine Meta-Texte und keine Status-Texte in `--interactive` oder `--interactive-fill`.
- Weißer Text auf `--interactive-fill`/`--interactive` immer in Gewicht 500, mindestens 12 px, kurz (1–3 Wörter), möglichst mit Icon.
- Links in `--interactive` werden bei Hover und Fokus unterstrichen (`text-underline-offset: 2px`).

### 4.2 Ausnahme: Rand von Eingabefeldern

Der Ruhe-Rand von Inputs, Selects und Textareas (`--border-field`) liegt bei ≈ 2:1 und damit unter WCAG 1.4.11. Das ist festgelegt.

- Gilt nur für den Ruhe-Rand. Fokus (`--interactive` + Halo) und Ungültig (§3.3) bleiben unverändert.
- Jedes Feld hat ein sichtbares Label darüber.

---

## 5. Typografie

- **Schrift:** `--font-sans`. **Mono:** `--font-mono`, nur für Code, IDs, Dateinamen.
- **Nur zwei Gewichte:** 400 für Text, Daten und Meta; 500 für Überschriften, Buttons, Labels, Namen in Listen, aktive Tabs.
- **Zahlen** in Tabellen, Zählern, KPIs und Zeitangaben: `font-variant-numeric: tabular-nums`.

### 5.1 Größen

| Token | Gewicht | Farbe | Einsatz |
|---|---|---|---|
| `--font-size-overline` | 500 | `--fg-muted` | `uppercase`, Laufweite `.07em`–`.08em`: Abschnitts-Köpfe, Kopf von Chat-Karten (dort `--fg-primary`), Tabellenköpfe, Feld-Keys |
| `--font-size-xs` | 400 | `--fg-muted` | Meta, Zeitangaben, Zähler, Status in der Kopfzeile |
| `--font-size-sm` | 400/500 | `--fg-secondary` | Sekundärtext, kleine Buttons, Tabellen, Chips |
| `--font-size-base` | 400/500 | `--fg-primary` | Fließtext, Buttons, Listennamen, Inputs, Panel-Titel |
| `--font-size-md` | 500 | `--fg-primary` | Titel von Dialog und Drawer, Hervorhebung auf der Review-Seite |
| `--font-size-lg` | 400 | `--fg-primary` | Eingabe auf dem Dashboard |
| `--font-size-xl` | 500 | `--fg-muted` | Laufweite `-.01em`: Begrüßung auf dem Dashboard; KPI-Wert in `--fg-primary` |
| `--font-size-2xl` | 500 | `--fg-primary` | Laufweite `-.015em`: Erfolgs-Überschrift nach dem Veröffentlichen |

Badges: `--font-size-overline`, 500, `uppercase`, Laufweite `.06em`. Beschriftungen von Formularfeldern: `--font-size-sm`, 500, `--fg-primary`, über dem Feld.

---

## 6. Form: Radius, Linien, Schatten

### 6.1 Radius

| Token | Einsatz |
|---|---|
| `--corner-xs` | Checkbox, `kbd`, Mini-Schließen-Buttons, Textmarkierungen, Element-Labels |
| `--corner-sm` | Badges, `@`-Tokens, Status-Chips |
| `--corner-md` | Kleine Buttons, Icon-Buttons, Inputs, Selects, Menü- und Popover-Einträge, Tabs |
| `--corner-lg` | Buttons, Listenzeilen, Prüfzeilen, Anhänge, KPI-Kacheln, Toast |
| `--corner-xl` | Chat-Karten (Parts), Popover, Menüs, schwebende Leisten, Vorschau-Seite |
| `--corner-2xl` | Karten, Chat-Blasen, Composer |
| `--corner-3xl` | Modale Dialoge |
| `--corner-full` | Avatare, Pills, Icon-Chips, Schritt-Nummern |

### 6.2 Linien

- Zonen werden durch **1-px-Linien** in `--border-subtle` getrennt, nicht durch Schatten oder Farbflächen.
- `--border-strong` für Ränder, die ein Bedienelement umreißen (Buttons, Composer, Popover, Dialog).
- Splitter: Trefferfläche 9 px, sichtbar 1 px `--border-subtle`; bei Hover/Ziehen 2 px `--interactive` plus Griff (4 × 30 px → 46 px, Farbe von `rgba(fg-primary,.22)` zu `--interactive`).

### 6.3 Schatten

Standard ist **flach**. Schatten bekommt nur, was über dem Inhalt schwebt. Abweichende Werte in Klammern sind Varianten des Tokens; ihre Farbe ist immer `rgba(var(--shadow-tone-rgb), a)`.

| Token | Einsatz |
|---|---|
| `--elevation-1` | Composer in Ruhe, Vorschau-Seite (`0 1px 3px .07`), aktiver Segment-Knopf (`.10`) |
| `--elevation-float` | Schwebender Composer; Release-Leiste `0 4px 16px .10` |
| `--elevation-pop` | Popover, Menüs, Hover-Karte (`.20`), Element-Menü (`0 14px 38px .22`) |
| `--elevation-sheet` | Seiten-Einstellungen, die über die Vorschau fallen |
| `--elevation-modal` | Modale Dialoge; Drawer `0 0 40px .22` |
| `--elevation-toast` | Toast, Auswahl-Leiste (`0 8px 22px .30`) |

Hintergrund hinter Drawer/Dialog: `rgba(var(--shadow-tone-rgb), .28)`.

---

## 7. Abstände & Dichte

Die Oberfläche ist **kompakt**. Skala in px: `2 · 4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 24 · 28`.

| Element | Innenabstand / Maß |
|---|---|
| Button | 8 × 12 px; klein 4 × 10 px; Abstand Icon–Text 6 px |
| Icon-Button | 28 × 28 px, Icon 16–20 px |
| Input / Suchfeld | Höhe 32 px, 6 × 8 px |
| Listenzeile | 8 × 8 px, Abstand zwischen Zeilen 2 px |
| Chat-Karte (Part) | Kopf 8 × 10 px, Körper 10 × 10 px, Fuß 8 × 10 px |
| Chat-Blase | 10 × 12 px, Abstand zwischen Nachrichten 12 px |
| Karte / Panel-Inhalt | 12–16 px |
| Topbar | Höhe 48 px, seitlich 12 px |
| Panel-Kopf | Höhe mind. 44 px |
| Tab-Leiste (Vorschau) | Höhe 40 px |

---

## 8. Zustände & Fokus

| Zustand | Aussehen |
|---|---|
| **Fokus (Tastatur)** | Jedes interaktive Element: `box-shadow: 0 0 0 2px var(--bg-surface), 0 0 0 4px var(--interactive)` bei `:focus-visible`. |
| **Fokus (Textfeld)** | Rand `--interactive` + Halo `0 0 0 3px rgba(interactive,.16)` statt Ring. |
| **Hover** | Siehe §3.2. Übergang `--duration-state` auf `background`, `color`, `border-color`, `opacity`. |
| **Gedrückt (Button)** | Solange der Button gedrückt wird (`:active`): Skalierung `--press-scale`, Übergang `--duration-state` (§10). Sekundär und Ghost zusätzlich Fläche `rgba(interactive,.14)` (§3.2). Nicht bei deaktivierten Buttons. |
| **Ausgewählt** | `rgba(interactive,.09)` + Rand `rgba(interactive,.26)`; bei Kacheln 2 px `--interactive` + Häkchen-Badge. |
| **Deaktiviert** | `opacity: .42`, `cursor: not-allowed`, kein Hover. |
| **Nur lesen** | Fläche `--bg-subtle`, Text `--fg-secondary`, Rand `--border-subtle` (bei Eigenschafts-Feldern gestrichelt). |
| **Ungültig** | Siehe §3.3. |
| **Lädt** | Skeleton: Verlauf `rgba(fg-primary,.05 → .11 → .05)`, 200 % breit, `--duration-skeleton` linear endlos. „Denkt“: drei 5-px-Punkte in `--interactive-fill`, 1 s, versetzt um 0.14 s, 3 px Hub. Streaming: kein Cursor, der Text wächst an Ort und Stelle (Entscheidung GPU-2725). |
| **Leer** | Zentrierter Text 12–13 px in `--fg-muted`, 26 px oben/unten. Keine Illustration. |
| **Aufmerksamkeit** | Puls-Ring `0 → 12px`, `rgba(interactive,.45 → 0)`, `--duration-attention`, höchstens 2-mal. |

---

## 9. Icons

- **Bibliothek:** Lucide. Kein Icon-Font.
- **Strichstärke:** 1.7; `stroke-linecap` und `stroke-linejoin`: `round`.
- **Größen:** 14 · 16 · 18 (Standard) · 20 · 22 px. Inline in Chips 11–13 px.
- **Farbe:** `currentColor`. Dezente Icons in `--fg-muted`/`--fg-secondary`, Icons mit Aussage (Karten-Kopf, Verweis, aktive Aktion) in `--interactive`, Status-Icons in ihrer Statusfarbe.
- **Icon-Chip** (runder Hintergrund `rgba(interactive,.11)`, 28 px): nur für Absender-Avatar, herausgehobene Hauptaktionen und Eintragsarten im `@`-Menü.
- **Logo:** Gentics-Logomark als Maske in `currentColor` = `--interactive`, Seitenverhältnis 218:256, in der Topbar 20 × 24 px.

**Icon-Zuordnung**

| Bedeutung | Icon | Bedeutung | Icon |
|---|---|---|---|
| Bestätigen | `check` | Schließen | `x` |
| Aufklappen | `chevron-down` | Weiter | `chevron-right` |
| Senden | `arrow-up` | Zurück | `arrow-left` |
| Hinzufügen | `plus` | Suchen | `search` |
| Sessions / Chat | `messages-square` | `@`-Verweis | `at-sign` |
| Datei anhängen | `paperclip` | Bild hinzufügen | `image-plus` |
| Spracheingabe | `mic` | Stoppen | `square` |
| Verbatim | `quote` | Release | `rocket` |
| Erfolg | `circle-check` | Fehler | `circle-alert` |
| Abgebrochen | `circle-x` | Info | `info` |
| Hilfe | `circle-question-mark` | Geprüft | `badge-check` |
| Gesperrt / entsperrt | `lock` / `lock-open` | Ansehen | `eye` |
| Bearbeiten | `pencil` | Notiz bearbeiten | `notebook-pen` |
| Löschen | `trash` | Rückgängig | `undo-2` |
| Aktualisieren | `refresh-cw` | Verlauf | `rotate-ccw-clock` |
| Speichern | `save` | Einstellungen | `sliders-horizontal` |
| Seite / Dokument | `file-text` | Ordner | `folder` |
| Bild | `image` | Bildauswahl | `images` |
| Hochladen | `upload` | Link | `link` |
| Extern öffnen | `external-link` | Vergrößern / verkleinern | `maximize-2` / `minimize-2` |
| Desktop | `monitor` | Mobil | `smartphone` |
| Seitenleiste öffnen / schließen | `panel-left-open` / `panel-left-close` | Dunkel / Hell | `moon` / `sun` |
| Baumansicht | `list-tree` | Tabelle | `rows-3` |
| Checkliste | `list-checks` | Alle erledigt | `check-check` |
| Ebenen | `layers` | KI / automatisch verbessern | `sparkles` / `wand-sparkles` |
| Fett / Kursiv / Liste | `bold` / `italic` / `list` | Text | `type` |
| Tauschen | `arrow-left-right` | Abspielen | `play` |
| Blockiert | `ban` | Schnellaktion | `zap` |
| Barrierefreiheit | `accessibility` | Ablauf | `route` |
| Person | `user` | Datenquelle | `database` |

Für Bedeutungen, die hier fehlen, gilt das nächstliegende Lucide-Icon.

---

## 10. Bewegung

- **Kurve:** `--easing` für alles, was erscheint oder sich bewegt.
- **Dauer:** Zustandswechsel `--duration-state` · Popover/Menü `--duration-popover` · Nachricht/Karte `--duration-card` · Dashboard-Einstieg 340 ms, gestaffelt um je 30–40 ms · Vorschau-Spalte ein-/ausfahren 420 ms.
- **Muster:** `rise` (7 px nach oben + einblenden) für Nachrichten und Listen, `pop` (5 px + Skalierung .985) für Popover und Karten, `drop` (−8 px) für Sheets, die von oben fallen, und Toasts. Drawer: 24 px von links.
- **Drücken:** Buttons skalieren beim Drücken auf `--press-scale` und beim Loslassen zurück, `--duration-state` mit `--easing`. Kein Federn.
- **Erfolg:** Häkchen-Marke skaliert von .6 auf 1 (`--easing-success`, `--duration-success`). Die einzige federnde Bewegung.
- **`prefers-reduced-motion: reduce`:** alle Animationen und Übergänge auf praktisch 0 ms.

---

## 11. Layout-Muster

- Nur ausgewiesene Zonen scrollen, nie die ganze Seite.
- **Overlays:** Drawer links 380 px · Dialog max. 720 × 600 px · Popover 350–410 px · Toast oben rechts, max. 520 px.
- **Kundenseite in der Vorschau:** hat eigene Stile (u. a. Gewicht 600, Verläufe). Diese gelten **nicht** für die UI.
- Layout der Workspace UI (Shell, Spalten, Chat, Dashboard, Review, Vorschau-Bühne): `design-workspace.md` §11.

---

## 12. Bausteine (gemeinsamer Komponenten-Layer)

**Buttons**
- *Primär:* Fläche `--interactive-fill`, Text weiß, Rand gleich Fläche; Hover `--interactive` (§4.1).
- *Sekundär:* `--bg-surface`, Rand `--border-strong`; Hover Rand `--interactive` + Fläche `rgba(interactive,.06)`.
- *Ghost:* transparent; Hover `rgba(interactive,.10)`.
- *Gefahr:* Text `--error`, Rand `rgba(error,.30)`; Hover `--error-bg` + Rand `--error`.
- *Auf dunklen Flächen* (Hover-Karte, Toast): Primär = `--bg-solid` mit weißem Text; Toast-Aktion `rgba(255,255,255,.14)`, Hover `.26`.
- Alle: Gewicht 500, `--corner-lg` (klein `--corner-md`), Icon links.

**Eingabefelder:** Fläche `--bg-surface`, Rand `--border-field`, `--corner-md`, 32 px hoch, Label darüber. Select mit eigenem Chevron (zwei 5-px-Dreiecke), kein natives Aussehen. Textarea vertikal skalierbar.

**Checkbox / Radio:** 16–18 px, Rand 1.5 px `--border-strong` (bzw. `rgba(fg-secondary,.45)`), `--corner-xs`. An: Fläche `--interactive-fill`/`--interactive`, weißes Häkchen. Radio an: 4-px-Ring `--interactive`.

**Badge:** `--font-size-overline`, `uppercase`, `--corner-sm`, 2 × 8 px. Standard `rgba(interactive,.12)` + `--fg-primary`; Status-Varianten siehe §3.3; „flat“ ohne Fläche in `--fg-muted`.

**Listenzeile:** `--corner-lg`, Name 13 px/500 mit Auslassungspunkten, Meta 11 px `--fg-muted`. Hover `--bg-subtle`; aktuell = Ausgewählt-Stil (§8). Löschen-Knopf erscheint bei Hover/Fokus, Hover `--error-bg`/`--error`.

**Tabelle:** 12 px; Kopf als Overline mit Linie `--border-strong`; Zeilen 6 × 8 px mit Linie `--border-subtle`; Zahlen `tabular-nums` in `--fg-secondary`. Status-Punkt 7 px (ok / warn / offline = `rgba(fg-secondary,.40)`).

**Tabs / Segmente:** Tab: 12 px, `--corner-md`, aktiv `rgba(interactive,.12)` + Rand `.28` + 500. Segment-Umschalter: Spur `--bg-subtle`, aktives Segment `--bg-surface` + `--elevation-1`.

**Popover / Menü:** `--bg-surface`, Rand `--border-strong`, `--corner-xl`, `--elevation-pop`. Gruppen-Köpfe als Overline. Eintrag: `--corner-md`, Hover `rgba(interactive,.07)`, Tastatur-Auswahl `rgba(interactive,.15)` + innerer Ring `rgba(interactive,.55)`. Kopf- und Fußzeilen `--bg-subtle`.

**Dialog / Drawer:** `--bg-surface`, Rand `--border-strong`; Dialog `--corner-3xl` + `--elevation-modal`; Drawer ohne Radius, `--elevation-modal`-Variante. Kopf mit Titel 14 px/500, Fußzeile `--bg-subtle` mit Linie oben.

**Toast:** `--bg-solid`, weißer Text, `--corner-lg`, `--elevation-toast`, Icon `#7FC7EA` (4.90:1 auf `--bg-solid` hell), optional eine Aktion (z. B. „Undo“). Höchstens 3 gleichzeitig; ältere erscheinen wieder, sobald ein neuerer geschlossen wird.
**Fehler-Toast:** Fläche `--error-bg`, Rand `rgba(error,.30)` plus **3 px** linke Kante in `--error` (wie die Prüfzeile mit Fehler, §3.3), `--corner-lg`, `--elevation-toast`. Icon `circle-alert` und Titel (500) in `--error`, Detail 12 px in `--fg-secondary`. Schließen in `--error`, Hover `rgba(error,.10)`; Aktion wie der Gefahr-Button. Bleibt stehen, bis er geschlossen wird.

Bausteine, die es nur in der Workspace UI gibt (Senden/Mikrofon, `@`-Token, Chat, Plan, Vorschau, Erfolg): `design-workspace.md` §12.

---

## 13. Texte (Ton)

- Kurz, aktiv, Satzanfang groß, Rest klein („Review & release“, „Find a session“, „What should happen?“).
- Keine Erklärzeilen unter Feldern, Karten oder Buttons. Hilfetext nur dort, wo er Pflicht ist (Seiten-Einstellungen).
- Zwei Sprachen (EN/DE).
- Status sagt, was ist („3 published, 1 sent to review“), nicht, was das System tut.

---

## 14. Niemals

- **Nie** Fließtext oder große Textblöcke in Azure oder Akzent.
- **Nie** Blau auf Blau mit wenig Kontrast (z. B. `--interactive` auf `--bg-preview-stage`).
- **Nie** Gewicht 600 oder 700 in der UI.
- **Nie** Fokus ausblenden, ohne ihn zu ersetzen.
- **Nie** informationstragenden Text heller als `--fg-muted`.
- **Nie** Status nur über Farbe.
- **Nie** große getönte Flächen als Hintergrund der Arbeitsbereiche; `--bg-subtle` nur klein, `--bg-preview-stage` nur hinter der Vorschau.
- **Nie** Schatten zur Trennung von Zonen; Schatten nur für schwebende Ebenen.
- **Nie** Farben, Radien oder Schatten außerhalb der Tokens.
