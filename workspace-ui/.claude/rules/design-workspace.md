---
paths:
  - "apps/workspace-ui/**/*.{tsx,css}"
---

# Workspace UI: Layout und Bausteine

Ergänzt `design.md` (das gemeinsame Design-System) um das, was es nur in der Workspace UI gibt. Die Abschnittsnummern folgen `design.md`.

---

## 11. Layout-Muster

- **Shell:** Topbar (48 px, `--bg-surface`, Linie unten) → Arbeitsfläche mit festen Höhen. Nur ausgewiesene Zonen scrollen, nie die ganze Seite.
- **Drei Spalten mit Splittern:** Sessions (292 px) · Chat (mind. 320 px, flexibel) · Vorschau (46 %). Unter 1180 px: 228 px / 280 px / 42 %. Unter 900 px: 200 px / 240 px / 40 %. Spalten werden schmaler, aber nie zum Overlay.
- **Vorschau erst bei Bedarf:** Bis die Seite angefasst wird, bleibt die Vorschau-Spalte weg und der Chat hat die volle Breite (Inhalt max. 760 px, zentriert).
- **Chat:** Nachrichten max. 740 px breit. Agent links, eigene Nachricht rechts. Der Composer schwebt unten über dem Verlauf, mit Verlauf zu `--bg-canvas` dahinter; die Release-Leiste sitzt direkt darüber.
- **Dashboard:** eine Eingabe, sonst nichts. Oben verankert (Abstand oben `min(28vh, 280px)`), max. 660 px breit. Die Eingabe hat **keinen Kasten**: Text auf der Fläche, beim Fokus eine weiche Fläche `rgba(interactive,.07)`. Offene To-dos ab 1360 px als Karte oben rechts (330 px), darunter in der Spalte.
- **Review:** links die Vorschau (flexibel, auf `--bg-preview-stage`), rechts ein Panel mit 400 px (340 px unter 1180 px) mit Checkliste und Veröffentlichen-Aktionen unten.
- **Vorschau-Bühne:** Die Seite liegt als weißes Blatt (`--bg-surface`, Rand `rgba(fg-primary,.15)`, `--corner-xl`, `--elevation-1`) auf `--bg-preview-stage`, 12 px Rand. Mobil: 390 px breit, 6-px-Rahmen `rgba(fg-primary,.34)`, Radius 22 px.

---

## 12. Bausteine

**Senden / Mikrofon:** 30 px mit `--corner-md`, auf dem Dashboard 34 px mit `--corner-lg`. Senden: `--interactive-fill`, weißes Pfeil-Icon. Mikrofon: Rand `--border-strong`; beim Zuhören Fläche `--interactive` + Puls, daneben Wellen-Balken (3 px, `--interactive`) und Zeit in `tabular-nums`.

**`@`-Token / Referenz:** `rgba(interactive,.13)`, Rand `rgba(interactive,.30)`, `--corner-sm`, 12 px, 500, Icon 13 px `--interactive`, max. 270 px mit Auslassungspunkten. **Verbatim** = gleicher Token mit **gestricheltem** Rand; Verbatim-Textstelle: `rgba(interactive,.14)` + 1-px-Unterstrich `--interactive`. Verbatim-Block in Nachrichten: `rgba(interactive,.11)`, 2 px linke Kante `--interactive`, rechts `--corner-md`.

**Chat-Blasen:** Agent: `--agent-message-bg`, Rand `--agent-message-border`, `--corner-2xl`, Ecke unten links 5 px. Eigene: `--bg-solid`, weißer Text, Ecke unten rechts 5 px; Tokens darin `rgba(255,255,255,.20)`. Absender-Zeile: Overline in `--fg-muted`. Avatar 26 px rund.

**Chat-Karte (Part):** `--bg-surface`, Rand `--border-subtle`, `--corner-xl`. Kopf: `--bg-subtle`, Overline in `--fg-primary`, Icon `--interactive`, Linie darunter. Fuß: Linie oben, Beschriftung links in `--fg-muted`, Aktionen rechts. Gilt für Baumansicht, Auswahlliste, Eigenschaften, Bildraster, Tabelle, Plan, Checkliste.

**Bildraster:** 3 Spalten, 8 px Abstand, Kacheln 16:10, `--corner-lg`. Ausgewählt: 2 px `--interactive` + runder Häkchen-Badge oben rechts. Gesperrt: entsättigt + Schloss-Badge. Upload-Kachel: gestrichelt `--border-strong` auf `--bg-subtle`.

**Plan-Schritte:** Nummer 18 px rund in `rgba(interactive,.13)`; erledigt `--success-bg`/`--success`; läuft `--interactive-fill` + Puls. Bearbeiten direkt in der Zeile (Rand `--border-strong`, Fokus wie Textfeld).

**Checkliste / Guidelines:** Pro Guideline eine Gruppe (`--border-subtle`, `--corner-xl`) mit Kopf (Name 500, Status rechts in Statusfarbe). Punkte mit Status-Icon; nicht erfüllte Punkte in `--fg-primary`/500 mit Lösungs-Button rechts; erfüllte Punkte zusammenklappbar.

**KPI-Kachel:** Rand `--border-subtle`, `--corner-lg`, Wert 23 px/500 `tabular-nums`, Label 11 px `--fg-muted`.

**Elemente in der Vorschau:** Hover 1.5 px gestrichelt `rgba(interactive,.55)`, Abstand 2 px (nur das innerste Element). Ausgewählt 2 px `--interactive`. Ziel des Chats 2 px `--interactive` + Halo `6px rgba(interactive,.12)`. Geändert: Fläche `rgba(success,.07)` (Buttons: Ring `3px rgba(success,.28)`). Fehler 2 px `--error`. Wird bearbeitet 2 px `--interactive-fill`. Gesperrt: Hover-Rahmen in `rgba(warning,.55)`. Läuft: Skeleton über dem Element. Element-Label: 10 px, 500, Fläche `--fg-primary`, Text `--bg-surface`, `--corner-xs`, oben links. Nicht betroffene Teile im Fokus-Modus: Deckkraft .24, Sättigung .3.

**Erfolg nach dem Veröffentlichen:** Marke 72 px, Radius 24 px, `--success-bg`/`--success`, Ring `8px rgba(success,.06)`; Überschrift `--font-size-2xl`; darunter die Eingabe für eine neue Session.
