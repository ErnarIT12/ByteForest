<p align="center">
  <img src="assets/logo.png" alt="Логотип ByteForest" width="112">
</p>

<h1 align="center">ByteForest</h1>

<p align="center">Офлайн-анализатор дискового пространства для Windows и macOS на Rust с настольным интерфейсом и CLI.</p>

<p align="center">
  <a href="https://github.com/ErnarIT12/ByteForest/actions/workflows/ci.yml"><img alt="Статус CI" src="https://img.shields.io/github/actions/workflow/status/ErnarIT12/ByteForest/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Последний релиз" src="https://img.shields.io/github/v/release/ErnarIT12/ByteForest?include_prereleases&style=flat-square&label=release"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Всего загрузок" src="https://img.shields.io/github/downloads/ErnarIT12/ByteForest/total?style=flat-square&label=downloads"></a>
  <a href="#лицензия"><img alt="Лицензия: MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square"></a>
  <img alt="Платформы: Windows и macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555555?style=flat-square">
</p>

<p align="center">
  <a href="#загрузка">Загрузка</a> ·
  <a href="#возможности">Возможности</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#сборка-из-исходников">Сборка из исходников</a> ·
  <a href="#участие-в-проекте">Участие в проекте</a>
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

![Карта диска ByteForest с treemap, деревом папок и панелью сведений в теме Graphite](docs/screenshots/disk-map-treemap-graphite.png)

*Скриншоты сделаны на вымышленных демо-данных.*

## Зачем нужен ByteForest

Поиск того, что занимает диск, идёт медленно, когда анализатор обходит сотни тысяч файлов и папок по одной. На томах NTFS в Windows с правами администратора ByteForest читает главную таблицу файлов (MFT) напрямую, а при необходимости переходит на чтение по одной записи или параллельный обход каталогов.

Интерактивные карты treemap и sunburst синхронизированы с деревом папок, а очередь Cleanup переносит выбранные элементы в Корзину только после подтверждения. Автоматические снимки `.bfsnap` отслеживают изменения во времени, и всё работает офлайн на вашем компьютере.

### Производительность

| Скан | Режим | Записей | Время |
| --- | --- | --- | --- |
| `C:` на ПК с Windows 11 | MFT (запись за записью), с правами администратора | ~1,25 млн | ~2,2 с |
| Раннер GitHub Actions | MFT | ~1,2 млн файлов | 11,6 с |
| Раннер GitHub Actions | Обход папок | ~1,2 млн файлов | 541 с |

Это цифры с отдельных машин, а не формальный бенчмарк. Измерьте свои тома командой `byteforest bench C: --runs 3`.

## Возможности

### Сканирование

- **Сканирование NTFS MFT (Windows)**: при правах администратора читает MFT блоками напрямую, переключаясь на чтение по одной записи, если прямой доступ к тому заблокирован.
- **Параллельный обход каталогов**: автоматически используется без прав администратора, на томах не NTFS и в macOS.
- **Повышение прав (Windows)**: **Fast scan (admin)** перезапускает приложение с повышенными правами и продолжает скан; в настройках есть **Always run as administrator**.
- **Исключения из скана**: пропускайте имена, шаблоны (`*`, `?`, например `node_modules` или `*.tmp`) или конкретные абсолютные пути; объём исключённого виден в строке состояния.

### Визуализация

- **Treemap и Sunburst**: переключение между squarified treemap и 6-кольцевой диаграммой sunburst с увеличением двойным щелчком, «хлебными крошками», подсказками и навигацией с клавиатуры.
- **Синхронизированное дерево и инспектор**: выделение синхронизировано между деревом, картой и панелью сведений (размер, оценка занятого места, доля, число файлов, дата изменения, типы файлов).
- **Режимы цвета и отчёты**: раскраска карт по **Folders** или **File types** с легендой и экспорт любой папки в CSV или JSON через **Export report…**.

![Диаграмма Sunburst, дерево папок и панель сведений ByteForest в теме Silver](docs/screenshots/disk-map-sunburst-silver.png)

### Поиск и очистка

- **Крупные файлы и пресеты**: фильтрация по имени, расширению, типу или размеру, а также пресеты в одну строку (`Cache folders`, `node_modules`, `target`, `.venv`, `.git`, `Disk images`, `Over 1 GB`) с освобождаемым объёмом.
- **Поиск точных дубликатов**: откройте **Duplicates** или **Find duplicates here** для любой папки, чтобы проверить совпадения по BLAKE3, отфильтровать результаты и применить **Keep oldest**, **Keep newest** или **Keep shortest path**.
- **Поэтапная очистка (Cleanup)**: добавляйте элементы в очередь из любого вида (`Delete` или правый клик), проверяйте пути и суммарный размер в **Cleanup** и переносите всё в Корзину за один раз. По умолчанию перед переносом запрашивается подтверждение.

| Крупные файлы и пресеты кешей | Проверенные дубликаты BLAKE3 |
| --- | --- |
| ![Таблица крупных файлов и пресеты в теме Graphite](docs/screenshots/largest-files-graphite.png) | ![Поиск дубликатов с группами BLAKE3 в теме Graphite](docs/screenshots/duplicates-graphite.png) |

### Сравнение во времени

- **Снимки и Changes**: сохраните любой скан в `.bfsnap` и сравните с более поздним сканом, чтобы увидеть итоговую разницу, наибольший прирост (**Changes**) и удалённые элементы.
- **Подсветка различий на картах**: treemap и sunburst обводят выросшие (сплошной), новые (точечной) и уменьшившиеся (пунктирной) элементы с подписями изменения размера.
- **Автоматические снимки**: завершённые сканы сохраняются в фоне (последние 10 по умолчанию; 0–50 или **Off** в настройках) и открываются из **Scan history** только для чтения без пересканирования.

### Обзор системы

- **Живые ресурсы**: на экране **Overview** отображаются загрузка ЦП и памяти рядом с кольцом заполнения для каждого диска. Нажмите на кольцо, чтобы просканировать том; заполненная дуга становится янтарной от 90%.
- **График Load**: сплошная линия ЦП и пунктирная линия памяти за последние 60 секунд; легенда показывает оба текущих значения.
- **Группировка Top apps**: объединяет процессы одного исполняемого файла со счётчиком процессов (например, `×24`), суммарной памятью и % ЦП; по клику раскрывается до 10 процессов, доступна сортировка **Memory** / **CPU**.
- **Опрос только пока окно видимо**: переиспользуемый сборщик `sysinfo` в Rust опрашивается каждые 2 секунды только пока открыта вкладка **Overview** и окно видимо.

| Обзор в теме Graphite (сортировка по памяти) | Обзор в теме Silver (сортировка по ЦП, раскрытая группа) |
| --- | --- |
| ![Панель Overview в ByteForest в теме Graphite с графиком Load и сгруппированными Top apps](docs/screenshots/overview-graphite.png) | ![Панель Overview в ByteForest в теме Silver с сортировкой по ЦП и раскрытой группой процессов](docs/screenshots/overview-cpu-silver.png) |

### Командная строка

- **Автоматизация и скрипты**: список дисков, сканирование с исключениями, экспорт CSV/JSON, сохранение и сравнение снимков `.bfsnap`, поиск дубликатов BLAKE3 и замеры `byteforest bench`. См. [CLI](#cli).

### Темы и офлайн-приватность

- **Темы Graphite и Silver**: встроенные **Graphite** (тёмная, по умолчанию), **Silver** (светлая) и системная тема, контрастность WCAG AA, табличные цифры и поддержка уменьшения анимации.
- На странице **«Настройки»** можно изменить оформление, параметры сканирования по умолчанию, число хранимых снимков, частоту обновления обзора и подтверждение очистки.
- **Полностью офлайн**: нет телеметрии, учётных записей и проверки обновлений; Content Security Policy окна разрешает только локальный IPC с Rust.
- **Локальное хранение данных**:
  - Настройки: `%APPDATA%\ByteForest\settings.json` (Windows) · `~/Library/Application Support/ByteForest/settings.json` (macOS)
  - Логи: `%LOCALAPPDATA%\ByteForest\logs` (Windows) · `~/Library/Logs/ByteForest/logs` (macOS)
  - Автоматические снимки: `%LOCALAPPDATA%\dev.byteforest.app\snapshots\auto` (Windows) · `~/Library/Application Support/dev.byteforest.app/snapshots/auto` (macOS)

## Загрузка

Скачайте файлы последнего релиза на странице [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases).

| Платформа | Архитектура | Файл | Формат |
| --- | --- | --- | --- |
| Windows 10/11 | x64 | `ByteForest_<version>_x64-setup.exe` | Установщик NSIS (Program Files, для всех пользователей) |
| Windows 10/11 | x64 | `ByteForest_<version>_x64_en-US.msi` | Установщик MSI (Program Files, для всех пользователей) |
| Windows 10/11 | x64 | `byteforest-cli-v<version>-x64.zip` | Портативный CLI `byteforest.exe` |
| macOS 15+ (бета) | Apple Silicon и Intel | `ByteForest_<version>_universal.dmg` | Универсальный образ диска (`ByteForest.app`) |

Каждый релиз содержит файл `SHA256SUMS.txt` для проверки контрольных сумм:

```powershell
# Windows (PowerShell)
Get-FileHash <file> -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 <file>
```

### Примечания для Windows

- Требуются Windows 10/11 x64 и WebView2 (в Windows 11 установлен заранее; в Windows 10 установщик скачает его при отсутствии).
- Сборки пока не имеют цифровой подписи, поэтому Windows SmartScreen может показать предупреждение. После сверки контрольной суммы выберите **Подробнее**, затем **Выполнить в любом случае**.
- Установщики устанавливают программу на весь компьютер в каталог Program Files.
- Прямое сканирование NTFS MFT требует прав администратора; без них и на томах не NTFS используется обход каталогов.

### Примечания для macOS (бета)

- Требуется macOS 15 или новее на Apple Silicon или Intel. Откройте DMG и перетащите `ByteForest.app` в папку **Программы**.
- Сборки имеют ad hoc-подпись и не нотариализованы Apple, поэтому при первом запуске Gatekeeper может запросить разрешение в разделе **Конфиденциальность и безопасность** ([инструкция Apple](https://support.apple.com/en-us/102445)).
- ByteForest сканирует домашнюю папку, том данных Mac, локальные диски и любые папки из системного диалога методом обхода каталогов с правами текущего пользователя. Пропущенные записи отображаются в строке состояния, а клоны APFS, общие блоки и снимки могут вызывать расхождение сумм скана с общим занятым местом тома.

## Быстрый старт

1. Установите ByteForest со страницы [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) и запустите приложение.
2. На экране **Overview** оцените загрузку ЦП, памяти и дисков, затем нажмите на кольцо нужного диска или выберите расположение (**Choose folder…**) в боковой панели.
3. На дисках NTFS в Windows нажмите **Fast scan (admin)**, чтобы перезапуститься с правами администратора для прямого сканирования MFT.
4. Исследуйте результаты на карте **Treemap** или **Sunburst** (двойной щелчок открывает папку, «хлебные крошки» или колесо мыши возвращают на уровень выше), проверьте **Largest files** и **Duplicates**, а перед переносом в Корзину просмотрите очередь в **Cleanup**.

## CLI

Для использования сканера NTFS MFT в Windows запускайте `byteforest` из терминала с правами администратора.

```text
byteforest drives                                                     # список смонтированных дисков (поддерживается --json)
byteforest scan C: --top 20                                           # сканирование и вывод 20 крупнейших элементов
byteforest scan C: --top 20 --json                                    # тот же вывод в JSON
byteforest scan C: --save-snapshot before.bfsnap                      # сохранение снимка .bfsnap
byteforest scan C: --diff before.bfsnap                               # сравнение скана со снимком (поддерживается --json)
byteforest scan C: --exclude node_modules --exclude "C:\Windows\WinSxS"
byteforest scan D:\Projects --export report.csv --export-depth 3 --export-rows 10000
byteforest dupes D:\Photos --min-size 10M --top 20                    # точные дубликаты BLAKE3 (--include-hidden, --exclude, --json)
byteforest bench C: --runs 3                                          # несколько сканов с замером времени и памяти
```

Флаг `--export` записывает JSON, если путь заканчивается на `.json`, иначе CSV (`--export-depth` принимает значения `0..=16`, по умолчанию `2`; `--export-rows` — `1..=1000000`, по умолчанию `10000`).

## Сборка из исходников

Необходимые компоненты:

- Rust stable (закреплён в `rust-toolchain.toml`)
- Node.js 24 или новее
- Windows: Visual Studio Build Tools (тулчейн MSVC x64 и Windows SDK)
- macOS: Xcode Command Line Tools (и обе цели Rust `aarch64-apple-darwin` и `x86_64-apple-darwin` для универсальной сборки)

```powershell
git clone https://github.com/ErnarIT12/ByteForest.git
cd byteforest
npm --prefix app ci
npm --prefix app run build         # соберите фронтенд перед командами Cargo по всему workspace
cargo test --workspace             # тесты Rust
npm --prefix app test              # тесты фронтенда
npm --prefix app run tauri build   # сборка установщиков
```

Запуск настольного приложения в режиме разработки:

```powershell
npm --prefix app run tauri dev
```

Сборка универсального DMG на macOS:

```bash
npm --prefix app run tauri build -- --target universal-apple-darwin --bundles dmg
```

Проверки стиля (`cargo fmt`, `cargo clippy`, `cargo deny check`, `typecheck`, `lint`) и интеграционные тесты MFT с правами администратора (`BF_ADMIN_TESTS=1`) описаны в [CONTRIBUTING.md](CONTRIBUTING.md).

## Структура проекта

```text
ByteForest/
├── crates/
│   ├── bf-ntfs/        # Чистый парсер томов NTFS и записей MFT (без Windows API)
│   ├── bf-core/        # Дерево файлов, агрегаты, раскладки treemap/sunburst, снимки, отчёты (без Windows API)
│   ├── bf-scan/        # Сканер NTFS MFT (прямой + по записям), параллельный обход каталогов, проверка дубликатов BLAKE3
│   └── bf-cli/         # Консольная утилита `byteforest` (drives, scan, dupes, bench)
└── app/
    ├── src/            # Интерфейс React 19 + TypeScript, хранилища Zustand, тесты Vitest
    └── src-tauri/      # Оболочка Tauri 2, команды IPC, сборщик sysinfo для Overview, интеграция с Корзиной
```

Просканированное дерево остаётся в памяти Rust; интерфейс запрашивает ограниченные срезы (до 1 000 дочерних элементов папки или до 20 000 элементов карты на один вид).

## Участие в проекте

Issues и pull request'ы приветствуются. Перед отправкой pull request ознакомьтесь с [CONTRIBUTING.md](CONTRIBUTING.md) и [Кодексом поведения](CODE_OF_CONDUCT.md).

## Безопасность

Об уязвимостях сообщайте приватно через GitHub Security Advisories, как описано в [SECURITY.md](SECURITY.md). Не открывайте публичные issue по вопросам безопасности.

## Лицензия

Проект распространяется под двойной лицензией на ваш выбор:

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE))
- MIT License ([LICENSE-MIT](LICENSE-MIT))

Если вы явно не указали иное, любой вклад, намеренно отправленный для включения в этот репозиторий, распространяется под обеими указанными лицензиями без дополнительных условий.

## Благодарности

Построено с использованием [Tauri](https://v2.tauri.app), [React](https://react.dev), [Zustand](https://zustand-demo.pmnd.rs), [TanStack Virtual](https://tanstack.com/virtual), [sysinfo](https://github.com/GuillaumeGomez/sysinfo), [BLAKE3](https://github.com/BLAKE3-team/BLAKE3), [Rayon](https://github.com/rayon-rs/rayon), [clap](https://github.com/clap-rs/clap) и [trash](https://github.com/Byron/trash-rs). Значки взяты из [Lucide](https://lucide.dev) (ISC). Проект вдохновлён WinDirStat и WizTree; минималистичный интерфейс заимствует идеи UX из [Radix](https://github.com/colinvkim/Radix) (MIT), код Radix не используется.

Интерфейс включает шрифты [Geist и Geist Mono](https://github.com/vercel/geist-font) от The Geist Project Authors по лицензии [SIL Open Font License 1.1](app/public/Geist-OFL.txt).
