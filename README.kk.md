<p align="center">
  <img src="assets/logo.png" alt="ByteForest логотипі" width="112">
</p>

<h1 align="center">ByteForest</h1>

<p align="center">Windows және macOS жүйелеріне арналған, Rust тілінде жазылған, үстел интерфейсі мен CLI құралы бар офлайн диск кеңістігі анализаторы.</p>

<p align="center">
  <a href="https://github.com/ErnarIT12/ByteForest/actions/workflows/ci.yml"><img alt="CI күйі" src="https://img.shields.io/github/actions/workflow/status/ErnarIT12/ByteForest/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Соңғы шығарылым" src="https://img.shields.io/github/v/release/ErnarIT12/ByteForest?include_prereleases&style=flat-square&label=release"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Барлық жүктеулер" src="https://img.shields.io/github/downloads/ErnarIT12/ByteForest/total?style=flat-square&label=downloads"></a>
  <a href="#лицензия"><img alt="Лицензия: MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square"></a>
  <img alt="Платформалар: Windows және macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555555?style=flat-square">
</p>

<p align="center">
  <a href="#жүктеу">Жүктеу</a> ·
  <a href="#мүмкіндіктер">Мүмкіндіктер</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#бастапқы-кодтан-құрастыру">Бастапқы кодтан құрастыру</a> ·
  <a href="#үлес-қосу">Үлес қосу</a>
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

![Graphite тақырыбындағы treemap, қалталар ағашы және таңдау мәліметтері бар ByteForest диск картасы](docs/screenshots/disk-map-treemap-graphite.png)

*Скриншоттар ойдан шығарылған демо-деректермен түсірілген.*

## Неліктен ByteForest

Жүздеген мың файл мен қалтаны бір-бірлеп аралап шыққанда, дискіні не толтырып тұрғанын табу баяу жүреді. Windows жүйесіндегі NTFS томдарында әкімші құқығымен ByteForest Master File Table (MFT) кестесін тікелей оқиды, ал қажет болғанда жазбалап MFT оқуға немесе параллель каталог аралауға ауысады.

Интерактивті treemap және sunburst карталары қалталар ағашымен үйлесіп тұрады, ал Cleanup кезегі таңдалғандарды растаудан кейін ғана Себетке жылжытады. Автоматты `.bfsnap` снапшоттары өзгерістерді уақыт бойынша бақылайды, әрі барлығы құрылғыңызда офлайн орындалады.

### Өнімділік

| Сканерлеу | Режим | Жазбалар | Уақыты |
| --- | --- | --- | --- |
| Windows 11 ПК-дегі `C:` | MFT (жазбалап), әкімші құқығымен | ~1,25 млн | ~2,2 с |
| GitHub Actions раннері | MFT | ~1,2 млн файл | 11,6 с |
| GitHub Actions раннері | Қалталарды аралап шығу | ~1,2 млн файл | 541 с |

Бұл жеке машиналардағы өлшемдер, ресми бенчмарк емес. Өз томдарыңызды `byteforest bench C: --runs 3` командасымен өлшеңіз.

## Мүмкіндіктер

### Сканерлеу

- **NTFS MFT сканерлеуі (Windows)**: әкімші құқығымен MFT кестесін тікелей блоктармен оқиды, тікелей оқу бұғатталса жазбалап оқуға ауысады.
- **Параллель каталог аралау**: әкімші құқығынсыз, NTFS емес томдарда және macOS жүйесінде автоматты түрде қолданылады.
- **Құқықты көтеру (Windows)**: **Fast scan (admin)** әкімші құқығымен қайта іске қосып сканерлеуді жалғастырады; параметрлерде **Always run as administrator** бар.
- **Сканерлеуден тыс қалдыру**: атауларды, үлгілерді (`*`, `?`, мысалы `node_modules` не `*.tmp`) немесе нақты абсолютті жолдарды қалдырыңыз; қалдырылған көлем күй жолында көрінеді.

### Визуализация

- **Treemap және Sunburst**: squarified treemap пен 6 сақиналы sunburst диаграммасы арасында қос басу үлкейтуі, breadcrumbs, кеңестер және пернетақтамен басқару арқылы ауысыңыз.
- **Үйлесімді ағаш пен инспектор**: таңдау ағаш, карта және мәліметтер тақтасы арасында үйлесіп, өлшемді, бөлінген орын бағасын, үлесті, файлдар санын, күнді және файл түрлерін көрсетеді.
- **Түс режимдері және есептер**: карталарды **Folders** немесе **File types** бойынша бояп, кез келген қалтаны **Export report…** арқылы CSV не JSON форматына экспорттаңыз.

![Silver тақырыбындағы ByteForest sunburst диаграммасы, қалталар ағашы және таңдау мәліметтері](docs/screenshots/disk-map-sunburst-silver.png)

### Іздеу және тазалау

- **Ірі файлдар және пресеттер**: атау, кеңейту, түр немесе өлшем бойынша сүзіңіз, не босатуға болатын көлемі бар бір жолдық пресеттерді (`Cache folders`, `node_modules`, `target`, `.venv`, `.git`, `Disk images`, `Over 1 GB`) қолданыңыз.
- **Дәл дубликаттарды іздеу**: **Duplicates** не **Find duplicates here** арқылы BLAKE3 хештеуімен дәл көшірмелерді тексеріңіз, сүзгілер мен **Keep oldest**, **Keep newest**, **Keep shortest path** пресеттерін қолданыңыз.
- **Кезеңдік тазалау (Cleanup)**: кез келген көріністен элементтерді кезекке қосып (`Delete` немесе оң жақ батырма), **Cleanup** ішінде тексеріп, бәрін бірге Себетке жылжытыңыз. Әдепкіде жылжыту алдында растау сұралады.

| Ірі файлдар және кэш пресеттері | Тексерілген BLAKE3 дубликаттары |
| --- | --- |
| ![Graphite тақырыбындағы ірі файлдар кестесі мен пресеттер](docs/screenshots/largest-files-graphite.png) | ![Graphite тақырыбындағы BLAKE3 дубликаттарын іздеу](docs/screenshots/duplicates-graphite.png) |

### Уақыт бойынша салыстыру

- **Снапшоттар және Changes**: сканерлеуді `.bfsnap` файлына сақтап, кейінгі сканерлеумен салыстырып, жалпы өзгерісті, ең үлкен өсімдерді (**Changes**) және жойылғандарды көріңіз.
- **Карталардағы айырмашылықтарды бөлектеу**: treemap және sunburst өскен (тұтас), жаңа (нүктелі) және азайған (үзік) элементтерді өлшем өзгерісі белгілерімен жиектейді.
- **Автоматты снапшоттар**: аяқталған сканерлеулер фонда сақталады (әдепкіде соңғы 10; 0–50 не **Off** параметрлерде) және **Scan history** ішінен қайта сканерлемей оқу режимінде ашылады.

### Жүйеге шолу

- **Нақты уақыттағы ресурстар**: **Overview** экранында CPU және жады көрсеткіштері әр дисктің толу сақинасымен қатар көрсетіледі. Томды сканерлеу үшін сақинаны басыңыз; 90%-дан асқанда толған доға кәріптас түске ауысады.
- **Load графигі**: соңғы 60 секундтағы тұтас CPU сызығы мен үзік жады сызығын бақылаңыз; легендада екі ағымдағы мән де көрсетіледі.
- **Топтастырылған Top apps**: бір орындалатын файлдың процестерін процесс санауышымен (`×24`), жиынтық жадымен және CPU %-пен біріктіреді; басу 10-ға дейін процесті ашады, **Memory** / **CPU** сұрыптауы бар.
- **Тек көрініп тұрғанда ғана өлшеу**: Rust ішіндегі қайта қолданылатын `sysinfo` жинағышын тек **Overview** ашық әрі терезе көрініп тұрғанда ғана 2 секунд сайын жаңартады.

| Graphite тақырыбындағы Overview (жады бойынша сұрыптау) | Silver тақырыбындағы Overview (CPU бойынша сұрыптау, ашылған топ) |
| --- | --- |
| ![Graphite тақырыбындағы Load графигі мен топтастырылған Top apps бар ByteForest Overview тақтасы](docs/screenshots/overview-graphite.png) | ![Silver тақырыбындағы CPU бойынша сұрыпталған және ашылған процесс тобы бар ByteForest Overview тақтасы](docs/screenshots/overview-cpu-silver.png) |

### Командалық жол интерфейсі

- **Скрипттерге ыңғайлы операциялар**: дисктер тізімі, қалдырумен сканерлеу, CSV/JSON есептері, `.bfsnap` снапшоттарын сақтау мен салыстыру, BLAKE3 дубликаттарын табу және `byteforest bench`. [CLI](#cli) бөлімін қараңыз.

### Тақырыптар және офлайн құпиялылық

- **Graphite және Silver тақырыптары**: **Graphite** (қараңғы, әдепкі), **Silver** (ашық) және жүйелік тақырып, WCAG AA контрасты, кестелік сандар және анимацияны азайту қолдауы.
- **Баптаулар** бетінде интерфейс көрінісін, әдепкі сканерлеу параметрлерін, сақталатын суреттер санын, шолудың жаңару жиілігін және тазалауды растау тәртібін өзгертуге болады.
- **Толық офлайн**: телеметрия, тіркелгі және жаңарту тексерісі жоқ; терезенің Content Security Policy саясаты тек жергілікті Rust IPC-ге рұқсат береді.
- **Деректердің жергілікті жолдары**:
  - Параметрлер: `%APPDATA%\ByteForest\settings.json` (Windows) · `~/Library/Application Support/ByteForest/settings.json` (macOS)
  - Логтар: `%LOCALAPPDATA%\ByteForest\logs` (Windows) · `~/Library/Logs/ByteForest/logs` (macOS)
  - Автоматты снапшоттар: `%LOCALAPPDATA%\dev.byteforest.app\snapshots\auto` (Windows) · `~/Library/Application Support/dev.byteforest.app/snapshots/auto` (macOS)

## Жүктеу

Соңғы шығарылым файлдарын [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) бетінен жүктеңіз.

| Платформа | Архитектура | Файл | Бума |
| --- | --- | --- | --- |
| Windows 10/11 | x64 | `ByteForest_<version>_x64-setup.exe` | NSIS орнатушысы (Program Files, барлық пайдаланушыларға) |
| Windows 10/11 | x64 | `ByteForest_<version>_x64_en-US.msi` | MSI орнатушысы (Program Files, барлық пайдаланушыларға) |
| Windows 10/11 | x64 | `byteforest-cli-v<version>-x64.zip` | Портативті `byteforest.exe` CLI |
| macOS 15+ (бета) | Apple Silicon және Intel | `ByteForest_<version>_universal.dmg` | Әмбебап диск бейнесі (`ByteForest.app`) |

Әр шығарылымда жүктеуді тексеруге арналған `SHA256SUMS.txt` файлы бар:

```powershell
# Windows (PowerShell)
Get-FileHash <file> -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 <file>
```

### Windows ескертпелері

- Windows 10/11 x64 және WebView2 қажет (Windows 11-де алдын ала орнатылған; Windows 10-да жоқ болса, орнатушы өзі жүктейді).
- Құрастырулар әлі код қолтаңбасымен бекітілмеген, сондықтан Windows SmartScreen ескерту көрсетуі мүмкін. Бақылау сомасын тексергеннен кейін **Қосымша ақпарат**, сосын **Бәрібір орындау** таңдаңыз.
- Орнатушылар бағдарламаны бүкіл компьютерге Program Files ішіне орнатады.
- Тікелей NTFS MFT сканерлеуі әкімші құқығын қажет етеді; әкімші құқығынсыз және NTFS емес томдарда каталог аралау қолданылады.

### macOS ескертпелері (бета)

- Apple Silicon немесе Intel жүйесіндегі macOS 15 не одан жаңа нұсқасы қажет. DMG файлын ашып, `ByteForest.app` қолданбасын **Қолданбалар** қалтасына сүйреңіз.
- Құрастырулар ad hoc қолтаңбамен берілген және Apple нотариалдық тексеруінен өтпеген, сондықтан Gatekeeper алғашқы іске қосуды **Құпиялылық және қауіпсіздік** бөлімінде растауды сұрауы мүмкін ([Apple нұсқаулығы](https://support.apple.com/en-us/102445)).
- ByteForest үй қалтасын, Mac деректер томын, жергілікті қосылған дисктерді және жүйелік терезеден таңдалған кез келген қалтаны ағымдағы пайдаланушы құқығымен каталог аралау арқылы сканерлейді. Өткізіп жіберілген элементтер күй жолында көрсетіледі, ал APFS клондары, ортақ блоктар және снапшоттар сканерлеу қорытындыларының том пайдалануынан өзгеше болуына әкелуі мүмкін.

## Жылдам бастау

1. [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) бетінен ByteForest орнатып, қолданбаны іске қосыңыз.
2. **Overview** экранынан CPU, жады және диск жүктемесін қарап, кез келген диск сақинасын басыңыз немесе бүйір панельден орын (**Choose folder…**) таңдаңыз.
3. Windows NTFS дисктерінде тікелей MFT сканерлеуі үшін әкімші құқығымен қайта іске қосуға **Fast scan (admin)** түймесін басыңыз.
4. Нәтижелерді **Treemap** немесе **Sunburst** картасында зерттеңіз (қос басу үлкейтеді, breadcrumbs немесе тышқан дөңгелегі кері қайтарады), **Largest files** не **Duplicates** бөлімдерін тексеріңіз, содан кейін Себетке жібермес бұрын **Cleanup** кезегін қарап шығыңыз.

## CLI

Windows жүйесінде NTFS MFT сканерін пайдалану үшін `byteforest` құралын әкімші құқығы бар терминалдан іске қосыңыз.

```text
byteforest drives                                                     # қосылған дисктер тізімі (--json қолдауы бар)
byteforest scan C: --top 20                                           # сканерлеу және ең ірі 20 элементті шығару
byteforest scan C: --top 20 --json                                    # сол нәтиже JSON түрінде
byteforest scan C: --save-snapshot before.bfsnap                      # .bfsnap снапшотын сақтау
byteforest scan C: --diff before.bfsnap                               # сканерлеуді снапшотпен салыстыру (--json қолдауы бар)
byteforest scan C: --exclude node_modules --exclude "C:\Windows\WinSxS"
byteforest scan D:\Projects --export report.csv --export-depth 3 --export-rows 10000
byteforest dupes D:\Photos --min-size 10M --top 20                    # дәл BLAKE3 дубликаттары (--include-hidden, --exclude, --json)
byteforest bench C: --runs 3                                          # бірнеше рет сканерлеп уақыт пен жадыны өлшеу
```

`--export` шығыс жолы `.json` болса JSON, әйтпесе CSV жазады (`--export-depth` `0..=16` аралығын қабылдайды, әдепкі `2`; `--export-rows` `1..=1000000` аралығын қабылдайды, әдепкі `10000`).

## Бастапқы кодтан құрастыру

Қажетті құралдар:

- Rust stable тулчейні (`rust-toolchain.toml` файлында бекітілген)
- Node.js 24 немесе одан жаңа
- Windows: Visual Studio Build Tools (MSVC x64 тулчейні және Windows SDK)
- macOS: Xcode Command Line Tools (әмбебап құрастыру үшін `aarch64-apple-darwin` және `x86_64-apple-darwin` Rust мақсаттары)

```powershell
git clone https://github.com/ErnarIT12/ByteForest.git
cd byteforest
npm --prefix app ci
npm --prefix app run build         # workspace Cargo командаларынан бұрын фронтендті құрастырыңыз
cargo test --workspace             # Rust тесттері
npm --prefix app test              # фронтенд тесттері
npm --prefix app run tauri build   # орнатушыларды құрастыру
```

Үстел қолданбасын әзірлеу режимінде іске қосу:

```powershell
npm --prefix app run tauri dev
```

macOS үшін әмбебап DMG құрастыру:

```bash
npm --prefix app run tauri build -- --target universal-apple-darwin --bundles dmg
```

Код стилін тексеру (`cargo fmt`, `cargo clippy`, `cargo deny check`, `typecheck`, `lint`) және әкімші құқығымен орындалатын Windows MFT интеграциялық тесттері (`BF_ADMIN_TESTS=1`) [CONTRIBUTING.md](CONTRIBUTING.md) файлында сипатталған.

## Жоба құрылымы

```text
ByteForest/
├── crates/
│   ├── bf-ntfs/        # NTFS томдары мен MFT жазбаларының таза парсері (Windows API жоқ)
│   ├── bf-core/        # Файлдар ағашы, агрегаттар, treemap/sunburst орналасуы, снапшоттар, есептер (Windows API жоқ)
│   ├── bf-scan/        # NTFS MFT сканері (тікелей + жазбалап), параллель каталог аралаушы, BLAKE3 дубликат тексеруші
│   └── bf-cli/         # `byteforest` командалық жол бағдарламасы (drives, scan, dupes, bench)
└── app/
    ├── src/            # React 19 + TypeScript UI, Zustand күй қоймалары, Vitest тесттері
    └── src-tauri/      # Tauri 2 үстел қабығы, IPC командалары, Overview үшін sysinfo жинағышы, Себет интеграциясы
```

Сканерленген ағаш Rust жадында қалады; интерфейс шектеулі кесінділерді ғана сұрайды (бір көрініске 1 000 қалта элементіне немесе 20 000 treemap/sunburst элементіне дейін).

## Үлес қосу

Issues және pull request-тер қабылданады. Pull request ашпас бұрын [CONTRIBUTING.md](CONTRIBUTING.md) және [Мінез-құлық кодексін](CODE_OF_CONDUCT.md) оқып шығыңыз.

## Қауіпсіздік

Осалдықтар туралы [SECURITY.md](SECURITY.md) файлында сипатталғандай GitHub Security Advisories арқылы жеке хабарлаңыз. Қауіпсіздік мәселелері бойынша жария issue ашпаңыз.

## Лицензия

Сіздің таңдауыңыз бойынша мына лицензиялардың бірімен беріледі:

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE))
- MIT License ([LICENSE-MIT](LICENSE-MIT))

Өзге жағдай нақты көрсетілмесе, осы репозиторийге қосу үшін әдейі жіберілген кез келген үлес жоғарыдағыдай қосарлы лицензияланады, қосымша шарттарсыз.

## Алғыс

[Tauri](https://v2.tauri.app), [React](https://react.dev), [Zustand](https://zustand-demo.pmnd.rs), [TanStack Virtual](https://tanstack.com/virtual), [sysinfo](https://github.com/GuillaumeGomez/sysinfo), [BLAKE3](https://github.com/BLAKE3-team/BLAKE3), [Rayon](https://github.com/rayon-rs/rayon), [clap](https://github.com/clap-rs/clap) және [trash](https://github.com/Byron/trash-rs) негізінде жасалды. Белгішелер [Lucide](https://lucide.dev) (ISC) жинағынан. WinDirStat және WizTree жобаларынан шабыт алды; минималистік интерфейс UX жағынан [Radix](https://github.com/colinvkim/Radix) (MIT) жобасына сүйенеді, Radix коды пайдаланылмайды.

Интерфейс құрамында The Geist Project Authors әзірлеген [Geist және Geist Mono](https://github.com/vercel/geist-font) қаріптері [SIL Open Font License 1.1](app/public/Geist-OFL.txt) лицензиясымен бірге жеткізіледі.
