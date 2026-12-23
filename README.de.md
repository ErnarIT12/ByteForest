<p align="center">
  <img src="assets/logo.png" alt="ByteForest-Logo" width="112">
</p>

<h1 align="center">ByteForest</h1>

<p align="center">Offline-Analysator für die Speicherbelegung unter Windows und macOS, entwickelt in Rust mit Desktop-Oberfläche und CLI.</p>

<p align="center">
  <a href="https://github.com/ErnarIT12/ByteForest/actions/workflows/ci.yml"><img alt="CI-Status" src="https://img.shields.io/github/actions/workflow/status/ErnarIT12/ByteForest/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Neuestes Release" src="https://img.shields.io/github/v/release/ErnarIT12/ByteForest?include_prereleases&style=flat-square&label=release"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Downloads gesamt" src="https://img.shields.io/github/downloads/ErnarIT12/ByteForest/total?style=flat-square&label=downloads"></a>
  <a href="#lizenz"><img alt="Lizenz: MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square"></a>
  <img alt="Plattformen: Windows und macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555555?style=flat-square">
</p>

<p align="center">
  <a href="#download">Download</a> ·
  <a href="#funktionen">Funktionen</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#aus-dem-quellcode-bauen">Aus dem Quellcode bauen</a> ·
  <a href="#mitwirken">Mitwirken</a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.kk.md">Қазақша</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.ja.md">日本語</a>
</p>

![ByteForest-Speicherkarte mit Treemap, Ordnerbaum und Auswahldetails im Graphite-Design](docs/screenshots/disk-map-treemap-graphite.png)

*Die Screenshots zeigen fiktive Demodaten.*

## Warum ByteForest

Herauszufinden, was ein Laufwerk füllt, dauert lange, wenn ein Werkzeug Hunderttausende Dateien Ordner für Ordner durchsucht. Auf Windows-NTFS-Laufwerken mit Administratorrechten liest ByteForest die Master File Table (MFT) direkt und weicht bei Bedarf auf datensatzweises MFT-Lesen oder einen parallelen Verzeichnisdurchlauf aus.

Interaktive Treemap- und Sunburst-Ansichten bleiben synchron mit dem Ordnerbaum, und **Cleanup** schlägt Caches, Build-Ausgaben und anderes vor, das weg kann. Was Sie auswählen, wandert erst nach Ihrer Bestätigung in den Papierkorb. Automatische `.bfsnap`-Snapshots verfolgen Veränderungen über die Zeit, während alles offline auf dem eigenen Rechner läuft.

### Leistung

| Scan | Modus | Einträge | Zeit |
| --- | --- | --- | --- |
| `C:` auf einem Windows-11-PC | MFT (Eintrag für Eintrag), mit Administratorrechten | ~1,25 Mio. | ~2,2 s |
| GitHub-Actions-Runner | MFT | ~1,2 Mio. Dateien | 11,6 s |
| GitHub-Actions-Runner | Verzeichnisdurchlauf | ~1,2 Mio. Dateien | 541 s |

Dies sind Messwerte einzelner Rechner, kein formaler Benchmark. Messen Sie Ihre eigenen Laufwerke mit `byteforest bench C: --runs 3`.

## Funktionen

### Scannen

- **Laufwerke und Ordner**: Scannen Sie ein Laufwerk über **Overview** oder die Seitenleiste, wählen Sie einen Ordner mit **Choose folder…** oder ziehen Sie ihn auf das Fenster (unter Windows, sofern ByteForest nicht als Administrator läuft). Ein laufender Scan zeigt, wie weit er ist, und bei einem nicht lesbaren Ort steht der Grund dabei.
- **NTFS-MFT-Scannen (Windows)**: Liest die MFT mit Administratorrechten blockweise direkt und weicht auf datensatzweises Lesen aus, wenn Rohzugriff blockiert ist.
- **Paralleler Verzeichnisdurchlauf**: Wird ohne Administratorrechte, auf Nicht-NTFS-Laufwerken und unter macOS automatisch genutzt.
- **Rechteerhöhung (Windows)**: **Fast scan (admin)** startet mit erhöhten Rechten neu und setzt den Scan fort; **Always run as administrator** steht in den Einstellungen bereit.
- **Scan-Ausschlüsse**: Schließt Namen, Platzhalter (`*`, `?`, etwa `node_modules` oder `*.tmp`) oder bestimmte absolute Pfade aus; ausgeschlossene Summen erscheinen in der Statusleiste.

### Visualisieren

- **Treemap und Sunburst**: Wechsel zwischen squarified Treemap und 6-Ring-Sunburst. Das Mausrad zoomt hinein und heraus, ein Doppelklick öffnet Ordner, **Back** und **Forward** führen durch das bisher Gezeigte; dazu kommen Brotkrumen, Tooltips und Tastatursteuerung.
- **Synchronisierter Baum und Inspektor**: Die Auswahl bleibt zwischen Baum, Karte und Detailbereich synchron (Größe, geschätzte Belegung, Anteil, Anzahl der Dateien und Ordner, Änderungsdatum, Dateitypen).
- **Farbmodi und Berichte**: Färbt beide Karten nach **Folders**, **File types** oder **Age** (wie lange Dateien unverändert sind); ein Klick auf einen Eintrag der Legende hebt nur diesen Typ oder dieses Alter hervor. Jeder Ordner lässt sich über **Export report…** als CSV oder JSON exportieren.

| Alter der Dateien in Graphite | Sunburst in Silver |
| --- | --- |
| ![ByteForest-Treemap, nach dem Alter der Dateien gefärbt, mit Legende im Graphite-Design](docs/screenshots/disk-map-age-graphite.png) | ![ByteForest-Sunburst-Diagramm, Ordnerbaum und Auswahldetails im Silver-Design](docs/screenshots/disk-map-sunburst-silver.png) |

### Finden und bereinigen

- **Suche**: `Ctrl+K` (`⌘K` auf dem Mac) findet Ansichten, Aktionen, Orte sowie Dateien und Ordner des Scans über ein einziges Feld. `F1` listet alle Tastenkürzel auf.
- **Größte Dateien und Ordner**: Filtert nach Name, Erweiterung, Typ, Größe oder Alter (seit sechs Monaten bis fünf Jahren unverändert) und sortiert alle Treffer nach Name, Datum oder Größe. **Folders** findet außerdem `Cache folders`, `node_modules`, `target` und `.venv`.
- **Exakte Duplikatsuche**: Öffnen Sie **Duplicates** oder **Find duplicates here** für einen Ordner, um Treffer per BLAKE3 zu prüfen; die Suche läuft weiter, während Sie andere Ansichten nutzen. Wählen Sie **Keep oldest**, **Keep newest** oder **Keep shortest path** für eine Gruppe oder für alle. Die Kopie, die bleibt, ist mit **Kept** markiert.
- **Vorschläge zum Aufräumen**: **Cleanup** listet Caches, Build-Ausgaben, unvollständige Downloads, alte Installationsdateien, KI-Modelle und mehr auf, von unbedenklich bis überlegenswert. Nichts ist vorab ausgewählt.
- **Gestufte Bereinigung (Cleanup)**: Einträge aus jeder Ansicht vormerken (`Delete` oder Rechtsklick), in **Cleanup** Pfade, Summe und den frei werdenden Platz prüfen und alles gemeinsam in den Papierkorb verschieben. Standardmäßig ist dafür eine Bestätigung erforderlich. Direkt vor dem Verschieben prüft ByteForest, ob jeder Pfad noch zu dem gescannten Eintrag führt.

![ByteForest-Cleanup mit Vorschlägen, ausgewählten Einträgen und frei werdendem Platz im Graphite-Design](docs/screenshots/cleanup-graphite.png)

| Größte Dateien mit Filtern | Per BLAKE3 geprüfte Duplikate |
| --- | --- |
| ![Tabelle der größten Dateien mit Filtern und Dateitypen in Graphite](docs/screenshots/largest-files-graphite.png) | ![Duplikatsuche mit geprüften BLAKE3-Gruppen in Graphite](docs/screenshots/duplicates-graphite.png) |

### Über die Zeit vergleichen

- **Snapshots und Changes**: Speichert Scans als `.bfsnap` und vergleicht sie mit späteren: die Nettoveränderung und alles, was gewachsen, geschrumpft, neu oder verschwunden ist, die größten Änderungen zuerst (**Changes**).
- **Karten-Vergleichshervorhebung**: Treemap und Sunburst umranden gewachsene (durchgezogen), neue (gepunktet) und geschrumpfte (gestrichelt) Einträge samt Größenänderung.
- **Scan-Verlauf**: **Scan history** listet die Scans jedes Ortes mit Größe, Veränderung seit dem vorherigen und einem Diagramm über die Zeit auf.
- **Automatische Snapshots**: Abgeschlossene Scans werden im Hintergrund gesichert (Standard: die letzten 10 je Ort; 0 bis 50 oder **Off** in den Einstellungen) und schreibgeschützt aus **Scan history** geöffnet.

![Scan history in ByteForest mit dem Größenverlauf eines Ordners und seinen Scans im Silver-Design](docs/screenshots/scan-history-silver.png)

### Systemübersicht

- **Live-Ressourcen**: **Overview** zeigt CPU-Auslastung und Arbeitsspeicher neben einem Kapazitätsring und der Schaltfläche **Scan** für jedes Laufwerk. Ab 90% Belegung färbt sich der belegte Bogen bernsteinfarben.
- **Load-Diagramm**: Verfolgen Sie die durchgezogene CPU-Linie und die gestrichelte Speicherlinie der letzten 60 Sekunden; die Legende zeigt beide aktuellen Werte.
- **Gruppierte Top apps**: Fasst Prozesse derselben ausführbaren Datei mit Prozessanzahl (`×24`), summiertem Speicher und CPU % zusammen; Klick zeigt bis zu 10 Prozesse, umschaltbar zwischen **Memory** und **CPU**.
- **Abfrage nur bei sichtbarem Fenster**: Fragt einen wiederverwendbaren `sysinfo`-Sampler in Rust nur alle 2 Sekunden ab, solange **Overview** geöffnet und das Fenster sichtbar ist.

| Overview in Graphite (Speicher-Sortierung) | Overview in Silver (CPU-Sortierung, aufgeklappte Gruppe) |
| --- | --- |
| ![ByteForest-Overview-Dashboard im Graphite-Design mit Load-Diagramm und gruppierten Top apps](docs/screenshots/overview-graphite.png) | ![ByteForest-Overview-Dashboard im Silver-Design nach CPU sortiert mit aufgeklappter Prozessgruppe](docs/screenshots/overview-cpu-silver.png) |

### Kommandozeile

- **Für Skripte geeignet**: Laufwerke auflisten, mit Ausschlüssen scannen, CSV/JSON exportieren, `.bfsnap`-Snapshots speichern und vergleichen, BLAKE3-Duplikate finden, mit `byteforest suggest` auflisten, was weg kann, und mit `byteforest bench` messen. Siehe [CLI](#cli).

### Designs und Offline-Datenschutz

- **Graphite- und Silver-Design**: Bietet **Graphite** (dunkel, Standard), **Silver** (hell) und Systemdesign, WCAG-AA-Kontrast, Windows-Kontrastdesigns, Tabellenziffern und reduzierte Bewegung.
- Unter **Einstellungen** lassen sich das Erscheinungsbild, die Scan-Vorgaben, die Anzahl gespeicherter Snapshots, das Aktualisierungsintervall der Übersicht und die Bestätigung vor dem Aufräumen anpassen.
- **Vollständig offline**: Keine Telemetrie, kein Konto, keine Update-Prüfung; die Content Security Policy erlaubt ausschließlich lokales Rust-IPC.
- **Lokale Speicherorte**:
  - Einstellungen: `%APPDATA%\ByteForest\settings.json` (Windows) · `~/Library/Application Support/ByteForest/settings.json` (macOS)
  - Logs: `%LOCALAPPDATA%\ByteForest\logs` (Windows) · `~/Library/Logs/ByteForest/logs` (macOS)
  - Automatische Snapshots und Scan-Verlauf: `%LOCALAPPDATA%\dev.byteforest.app\snapshots` (Windows) · `~/Library/Application Support/dev.byteforest.app/snapshots` (macOS)

## Download

Laden Sie das aktuelle Release von [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) herunter.

| Plattform | Architektur | Datei | Paket |
| --- | --- | --- | --- |
| Windows 10/11 | x64 | `ByteForest_<version>_x64-setup.exe` | NSIS-Installer (Program Files, alle Benutzer) |
| Windows 10/11 | x64 | `ByteForest_<version>_x64_en-US.msi` | MSI-Installer (Program Files, alle Benutzer) |
| Windows 10/11 | x64 | `byteforest-cli-v<version>-x64.zip` | Portables CLI `byteforest.exe` |
| macOS 15+ (Beta) | Apple Silicon & Intel | `ByteForest_<version>_universal.dmg` | Universelles Disk-Image (`ByteForest.app`) |

Jedes Release enthält eine Datei `SHA256SUMS.txt` zur Prüfung der Downloads:

```powershell
# Windows (PowerShell)
Get-FileHash <file> -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 <file>
```

### Hinweise für Windows

- Erfordert Windows 10/11 x64 und WebView2 (unter Windows 11 vorinstalliert; unter Windows 10 lädt der Installer es bei Bedarf nach).
- Die Builds sind noch nicht code-signiert, daher kann Windows SmartScreen eine Warnung anzeigen. Wählen Sie nach Prüfung der Prüfsumme **Weitere Informationen** und dann **Trotzdem ausführen**.
- Die Installer installieren systemweit in Program Files.
- Direktes NTFS-MFT-Scannen erfordert Administratorrechte; ohne erhöhte Rechte und auf Nicht-NTFS-Volumes greift der Verzeichnisdurchlauf.

### Hinweise für macOS (Beta)

- Erfordert macOS 15 oder neuer auf Apple Silicon oder Intel. Öffnen Sie die DMG-Datei und ziehen Sie `ByteForest.app` in **Programme**.
- Die Builds sind ad hoc signiert und nicht von Apple notarisiert, weshalb Gatekeeper beim ersten Start eine Freigabe unter **Datenschutz & Sicherheit** verlangen kann ([Anleitung von Apple](https://support.apple.com/en-us/102445)).
- ByteForest scannt den Home-Ordner, das Mac-Datenvolume, lokal eingebundene Laufwerke oder über den Systemdialog gewählte Ordner per Verzeichnisdurchlauf mit den Rechten des aktuellen Benutzers. Übersprungene Einträge erscheinen in der Statusleiste; APFS-Klone, gemeinsam genutzte Blöcke und Snapshots können zu Abweichungen von der gemeldeten Volume-Belegung führen.

## Schnellstart

1. Installieren Sie ByteForest über [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) und starten Sie die App.
2. Prüfen Sie auf **Overview** CPU, Arbeitsspeicher und Laufwerke, und klicken Sie bei einem Laufwerk auf **Scan**, wählen Sie einen Ort in der Seitenleiste (**Choose folder…** für jeden anderen Ordner) oder ziehen Sie einen Ordner auf das Fenster.
3. Klicken Sie bei Windows-NTFS-Laufwerken auf **Fast scan (admin)**, um für direktes MFT-Scannen mit erhöhten Rechten neu zu starten.
4. Erkunden Sie die Ergebnisse in **Treemap** oder **Sunburst** (Mausrad nach oben oder Doppelklick zum Hineinzoomen, Mausrad nach unten oder Brotkrumen zum Herauszoomen), prüfen Sie **Largest files** oder **Duplicates** und sehen Sie sich die Vorschläge in **Cleanup** an. Dort kontrollieren Sie auch alles Ausgewählte, bevor es in den Papierkorb wandert.

## CLI

Führen Sie `byteforest` unter Windows in einem Terminal mit Administratorrechten aus, um den NTFS-MFT-Scanner zu nutzen.

```text
byteforest drives                                                     # eingebundene Laufwerke auflisten (--json unterstützt)
byteforest scan C: --top 20                                           # scannen und die 20 größten Elemente ausgeben
byteforest scan C: --top 20 --json                                    # dieselbe Ausgabe als JSON
byteforest scan C: --save-snapshot before.bfsnap                      # .bfsnap-Snapshot speichern
byteforest scan C: --diff before.bfsnap                               # Scan mit einem Snapshot vergleichen (--json unterstützt)
byteforest scan C: --exclude node_modules --exclude "C:\Windows\WinSxS"
byteforest scan D:\Projects --export report.csv --export-depth 3 --export-rows 10000
byteforest dupes D:\Photos --min-size 10M --top 20                    # exakte BLAKE3-Duplikate (--include-hidden, --exclude, --json)
byteforest suggest C: --top 5                                         # Caches, Build-Ausgaben und alte Installationsdateien auflisten, die weg können; liest nur (--min-size, --exclude, --json)
byteforest bench C: --runs 3                                          # mehrere Scans ausführen und Zeit sowie Speicher melden
```

`--export` schreibt JSON, wenn der Ausgabepfad auf `.json` endet, andernfalls CSV (`--export-depth` akzeptiert `0..=16`, Standard `2`; `--export-rows` akzeptiert `1..=1000000`, Standard `10000`).

## Aus dem Quellcode bauen

Voraussetzungen:

- Rust-Stable-Toolchain (festgelegt in `rust-toolchain.toml`)
- Node.js 24 oder neuer
- Windows: Visual Studio Build Tools (MSVC-x64-Toolchain und Windows SDK)
- macOS: Xcode Command Line Tools (sowie die Rust-Targets `aarch64-apple-darwin` und `x86_64-apple-darwin` für universelle Builds)

```powershell
git clone https://github.com/ErnarIT12/ByteForest.git
cd ByteForest
npm --prefix app ci
npm --prefix app run build         # Frontend vor Workspace-weiten Cargo-Befehlen bauen
cargo test --workspace             # Rust-Tests ausführen
npm --prefix app test              # Frontend-Tests ausführen
npm --prefix app run tauri build   # Desktop-Installer bauen
```

Desktop-App im Entwicklungsmodus starten:

```powershell
npm --prefix app run tauri dev
```

Universelles macOS-DMG bauen:

```bash
npm --prefix app run tauri build -- --target universal-apple-darwin --bundles dmg
```

Hinweise zu Stilprüfungen (`cargo fmt`, `cargo clippy`, `cargo deny check`, `typecheck`, `lint`) und den Windows-MFT-Integrationstests mit Administratorrechten (`BF_ADMIN_TESTS=1`) stehen in [CONTRIBUTING.md](CONTRIBUTING.md).

## Projektstruktur

```text
ByteForest/
├── crates/
│   ├── bf-ntfs/        # Reiner Parser für NTFS-Volumes und MFT-Datensätze (ohne Windows-APIs)
│   ├── bf-core/        # Dateibaum, Aggregate, Treemap-/Sunburst-Layout, Snapshots, Vorschläge zum Aufräumen, Berichte (ohne Windows-APIs)
│   ├── bf-scan/        # NTFS-MFT-Scanner (Rohblöcke + Datensatz-Fallback), paralleler Verzeichnisdurchlauf, BLAKE3-Prüfung
│   └── bf-cli/         # Kommandozeilenprogramm `byteforest` (drives, scan, dupes, suggest, bench)
└── app/
    ├── src/            # React-19- und TypeScript-Oberfläche, Zustand-Stores, Vitest-Tests
    └── src-tauri/      # Tauri-2-Desktop-Hülle, IPC-Befehle, sysinfo-Sampler für Overview, Papierkorb-Integration
```

Der gescannte Baum bleibt im Rust-Speicher; die Oberfläche fragt begrenzte Ausschnitte ab (höchstens 1 000 Ordnerkinder oder 20 000 Treemap-/Sunburst-Elemente pro Ansicht).

## Mitwirken

Issues und Pull Requests sind willkommen. Lesen Sie vor dem Erstellen eines Pull Requests bitte [CONTRIBUTING.md](CONTRIBUTING.md) und den [Verhaltenskodex](CODE_OF_CONDUCT.md).

## Sicherheit

Melden Sie Sicherheitslücken privat über GitHub Security Advisories wie in [SECURITY.md](SECURITY.md) beschrieben. Eröffnen Sie keine öffentlichen Issues für Sicherheitsprobleme.

## Lizenz

Doppelt lizenziert nach Ihrer Wahl unter einer der folgenden Lizenzen:

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE))
- MIT License ([LICENSE-MIT](LICENSE-MIT))

Sofern Sie nicht ausdrücklich etwas anderes angeben, wird jeder Beitrag, der absichtlich zur Aufnahme in dieses Repository eingereicht wird, wie oben doppelt lizenziert, ohne zusätzliche Bedingungen.

## Danksagung

Erstellt mit [Tauri](https://v2.tauri.app), [React](https://react.dev), [Zustand](https://zustand-demo.pmnd.rs), [TanStack Virtual](https://tanstack.com/virtual), [sysinfo](https://github.com/GuillaumeGomez/sysinfo), [BLAKE3](https://github.com/BLAKE3-team/BLAKE3), [Rayon](https://github.com/rayon-rs/rayon), [clap](https://github.com/clap-rs/clap) und [trash](https://github.com/Byron/trash-rs). Icons stammen von [Lucide](https://lucide.dev) (ISC). Inspiriert von WinDirStat und WizTree; die minimalistische Oberfläche orientiert sich in der Bedienung an [Radix](https://github.com/colinvkim/Radix) (MIT), ohne Radix-Code zu verwenden.

Die Oberfläche bündelt [Geist und Geist Mono](https://github.com/vercel/geist-font) der Geist Project Authors unter der [SIL Open Font License 1.1](app/public/Geist-OFL.txt).
