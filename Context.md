# ByteForest: план большого улучшения

> Рабочий документ. Что делаем и почему — здесь, что уже сделано и чем проверено — в [Handoff.md](Handoff.md).
> Правила репозитория — в [AGENTS.md](AGENTS.md), они главнее этого плана.

**Цель:** ByteForest не только показывает, что занимает место, но и помогает безопасно его освободить: сам находит, что можно удалить, не даёт удалить нужное и управляется с клавиатуры.

**Подход:** сначала безопасность удаления, потом сломанные основы, потом новые функции, потом вид и движение. Вся логика, которую можно проверить без ОС, живёт в `bf-core` и в чистых модулях `*.ts`; команды Tauri и компоненты остаются тонкими.

**Стек:** Rust 1.97 (`bf-core`, `bf-scan`, `bf-cli`), Tauri 2.13, React 19, TypeScript 6, Zustand 5, Vitest. Новых зависимостей времени выполнения не добавляем.

**Откуда взят план:** три независимых разбора (функции и архитектура, безопасность и надёжность, UI/UX на живом интерфейсе) и собственная проверка на стенде, где работает настоящий бэкенд.

## Общие ограничения

- `bf-core` и `bf-ntfs` не зависят от API ОС. Байты диска и снимков недоверенные, паники на них недопустимы.
- Интерфейс передаёт бэкенду только `scan_id` и номера узлов. Пути для действий с диском бэкенд выводит сам.
- Удаление только через Корзину. Любое действие с диском проходит `with_live_scan`, `trash_target` и `verify_trash_target`.
- Подсказки ничего не выбирают и не удаляют сами: пользователь добавляет, видит список, подтверждает.
- Приложение остаётся офлайн: ни сети, ни телеметрии, CSP и разрешения окна не расширяем.
- Дизайн-система из AGENTS.md: графит и серебро, металлы с закреплённым смыслом, Geist, веса 400/500, сетка 4px, иконки Lucide, одна кривая `cubic-bezier(0.22, 1, 0.36, 1)`, уважение к `prefers-reduced-motion`.
- Тексты интерфейса — в `app/src/strings.ts`, компоненты до ~300 строк, списки длиннее 100 строк страницами или виртуально.
- Один коммит — одно законченное изменение с тестами. Conventional Commits, без атрибуции ИИ, почта автора `*@users.noreply.github.com`.
- После каждой задачи обновляется `Handoff.md`; заметное пользователю — ещё и `CHANGELOG.md`.

## Решения, которые я принял сам

| Решение | Почему |
|---|---|
| Iconoir в интерфейс не добавлен | Дизайн-система разрешает только Lucide; два набора иконок рядом выглядят чужеродно |
| Fontsource уже используется | Geist и Geist Mono подключены из `@fontsource-variable` |
| Язык интерфейса остаётся английским | Перевод — отдельное продуктовое решение; пока выносим зашитые строки в `strings.ts`, чтобы он стал возможен |
| Поиск пустых папок не делаем | Место почти не освобождает, а непрочитанная папка неотличима от пустой |
| «Старый» значит «давно изменён» | Дата последнего открытия в Windows ненадёжна, и мы её не читаем |
| Архивы в «Загрузках» не предлагаем | Архив может быть единственной копией |

## На что смотреть при проверке

Пять случаев, которые легче всего упустить. Каждый закреплён тестом в своей задаче.

1. macOS показывает личные файлы ещё и под `/System/Volumes/Data`: они должны удаляться, хотя путь начинается с `/System` (задача 1).
2. Файл изменили или заменили после сканирования: этот пункт отклоняется с понятной причиной, остальные идут дальше (задача 3).
3. Дата неизвестна или лежит в будущем: такой файл никогда не «старый» (задачи 10, 13, 18).
4. Дерево глубиной 100 000 уровней и папка с 200 000 одинаковых имён: подсказки считаются без переполнения стека и квадратичного времени (задача 10).
5. Имя файла с управляющими символами направления текста не переставляет слова в диалоге удаления (задача 12).

## Порядок работы над задачей

Тест → убедиться, что он падает → код → тесты зелёные → проверка на стенде, если меняется интерфейс → коммит → запись в `Handoff.md`.

```sh
cargo test -p <crate>                      # Rust
npm --prefix app test -- <файл>            # интерфейс
```

Полный набор проверок из AGENTS.md запускается в конце каждого этапа.

---

## Этап A. Безопасность удаления

### Задача 0. Зависимости с известными уязвимостями

- [x] `cargo update -p serde_json` до 1.0.157 или новее; `cargo deny check` проходит целиком.
- [x] `npm --prefix app audit`: исправить, если правка не ломает мажорные версии.

### Задача 1. Защищённые места

Сейчас бэкенд отказывает только для корня сканирования и корня диска.

**Файлы:** создать `crates/bf-core/src/protect.rs`, `crates/bf-core/tests/protect.rs`, `app/src-tauri/src/places.rs`; изменить `commands.rs`, `contextMenu.ts`, `api.ts`, `strings.ts`.

```rust
pub enum Protection { System, Programs, Profile, AppData }           // serde: snake_case
impl ProtectedPlaces {
    pub fn new(style: PathStyle) -> Self;                            // Windows, Mac, Unix
    pub fn keep(self, path: &str, why: Protection) -> Self;          // сама папка и все её родители
    pub fn keep_tree(self, path: &str, why: Protection) -> Self;     // и всё внутри
    pub fn keep_children(self, path: &str, why: Protection) -> Self; // папка и всё прямо в ней
    pub fn allow_inside(self, path: &str) -> Self;                   // исключение внутри keep_tree
    pub fn allow_file(self, path: &str) -> Self;
    pub fn check(&self, path: &str) -> Option<Protection>;
}
pub fn places::protection_of(path: &Path) -> Option<Protection>;     // пути берутся у системы, не угадываются
```

- [x] Тесты: `a_kept_folder_and_its_ancestors_stay`, `contents_of_a_kept_folder_can_go`, `a_kept_tree_stays_except_allowed_places`, `case_and_separator_do_not_matter_on_windows`, `the_mac_data_volume_is_the_same_place`, `a_longer_name_is_not_protected`.
- [x] `trash_target` отказывает с причиной; меню и инспектор показывают пункт недоступным, а не ошибку после нажатия.

### Задача 2. Клавиша удаления не поднимается по дереву

Без подтверждения повторный Shift+Delete удаляет родительскую папку: воспроизведено на стенде.

**Файлы:** `contextMenu.ts` (`deleteKeyIntent`), `store.ts` (`applyRemoval`, `applyBatchRemoval`), `fileActions.ts`, `hooks/useTreeModel.ts`.

- [x] Тесты: удерживаемая клавиша не действует; пока идёт перенос, новый запрос не принимается; после удаления выбран следующий сосед или ничего, но не родитель.

### Задача 3. В Корзину уходит именно то, что показано

**Файлы:** `commands.rs` (`TrashTarget`, `trash_plan`, `verify_trash_target`, `native_path`), `crates/bf-scan/src/dupes.rs` (`native_path_of`), `state.rs`.

```rust
struct TrashTarget { root: PathBuf, rel_parent: Vec<String>, path: PathBuf, expected: Expected }
struct Expected { is_dir: bool, content: Option<(u64, i64)> }        // размер и дата: для найденных копий
```

- [x] Тесты: файл заменён папкой; копия изменена после сверки; корень перенаправлен после сканирования; имя, которое Windows молча меняет, не принимается.

### Задача 4. Очередь очистки ведёт себя честно

**Файлы:** `trashing.rs` (`move_nodes_to_trash`), `state.rs`, `discardPile.ts`, `dupesModel.ts`, `CleanupQueue.tsx`.

```rust
#[tauri::command] pub fn cancel_trash(state)                          // останавливает между элементами
event "trash://progress" { scan_id: u64, done: usize, total: usize }   // имя как у scan://… и dupes://…
struct BatchTrashResult { /* … */ stopped: bool }                     // отчёт приходит всегда
struct DiscardSummary { /* … */ last_copies, last_copies_total }     // копий больше не останется
```

- [x] Тесты: убранное из списка не переносится; копия внутри папки из очереди считается удаляемой; пакет, прерванный новым сканированием, возвращает отчёт о сделанном.
- [x] Ход переноса и кнопка «Stop»; список очереди страницами по 100.
- [x] Если от найденного дубликата не останется ни одной копии, список называет файл, а подтверждение появляется всегда.

### Задача 5. Прерванное сканирование ничего не портит

После отмены сканирования прежний результат виден, но действия с ним отклоняются: воспроизведено.

**Файлы:** `commands.rs` (`with_live_scan`, `show_scan`), `duplicates.rs`, `relocate.rs`, `state.rs`, `autosnap.rs`, `bf-core/src/find.rs`; `discardMemory.ts`, `dupesSearch.ts`, `hooks/useDiscardSync.ts`, `hooks/useNotices.ts`, `discardPile.ts`, `store.ts`, `scanController.ts`, `DupesStatus.tsx`.

```rust
#[tauri::command] pub async fn find_nodes(scan_id: u64, entries: Vec<KnownEntry>) -> Result<Vec<Option<u32>>, String>
```

- [x] Тесты: действия с показанным результатом работают после отмены; очередь переживает отмену; после пересканирования того же места очередь восстанавливается по путям, пропавшее выпадает.
- [x] Поиск дубликатов переживает уход с экрана и всегда заканчивается: результатом, отменой или ошибкой.
- [x] Пересканирование того же места не выбрасывает из открытого раздела и из «Settings»; щелчок по показанному месту открывает карту, а не сканирует заново.

## Этап B. Сломанные основы

### Задача 6. Выбор папки на всех системах и перетаскивание

В Windows «Choose folder…» всегда возвращает ошибку: команда написана только для macOS.

**Файлы:** `dialogs.rs`, `dropped.rs`, `scanController.ts`, `folderDrop.ts`, `hooks/useFolderDrop.ts`, `components/DropOverlay.tsx`.

- [x] Одна реализация для всех систем; отмена — не ошибка; второй диалог не открывается.
- [x] Перетаскивание ровно одной папки запускает её сканирование; файлы, несколько объектов и сетевые пути отклоняются с объяснением.

### Задача 7. Случайная перезагрузка окна

**Файлы:** `tauri.conf.json` (`browserAcceleratorKeys: false`), `webviewGuard.ts`, `keys.ts`, `interlock.ts`, `components/CrashScreen.tsx`.

- [x] F5 и Ctrl/Cmd+R пересканируют; Ctrl/Cmd+P и меню браузера не появляются вне текстовых полей.
- [x] Клавиша больше не перезагружает окно, поэтому после сбоя интерфейса это делает кнопка.

### Задача 8. Настройки не теряются при ошибке чтения

**Файлы:** `settings.rs`, `useSettings.ts`.

- [x] Тесты: нечитаемый файл — ошибка, а не значения по умолчанию; повреждённый сохраняется рядом как `settings.json.bad`; запись поверх непрочитанного файла не происходит.

### Задача 9. Мелкие дефекты

- [x] Backspace действует только на карте.
- [x] `.git` не предлагается как мусор.
- [x] Свободное место обновляется после переноса и при возврате в окно.
- [x] CLI пишет пути с разделителем своей системы.
- [x] История показывает размер сканирования, а не файла снимка.
- [x] Сравнение показывает и то, что выросло, и то, что уменьшилось; его итог виден сразу.
- [x] Частые команды интерфейса не занимают главный поток.
- [x] Надёжнее чтение снимков и запись отчётов (разбор безопасности, подробности у пользователя).

## Этап C. Новые возможности

### Задача 10. Подсказки по очистке: ядро

**Файлы:** создать `crates/bf-core/src/suggest/` (`mod.rs`, `rules.rs`, `places.rs`), `crates/bf-core/tests/suggest.rs`.

```rust
pub enum CleanupLevel { Safe, Review, Manual }
pub enum CleanupRule { /* одна запись на строку таблицы ниже */ }     // serde: snake_case
impl CleanupRule { pub const ALL: &[Self]; pub fn level(self) -> CleanupLevel; }
pub struct SuggestOptions { pub as_of: i64 /* FILETIME, когда читали дерево */, pub min_bytes: u64 }
pub struct Suggestion { pub id: NodeId, pub bytes: u64, pub newest: i64 }
pub struct SuggestionGroup { pub rule: CleanupRule, pub bytes: u64, pub items: Vec<Suggestion> }
impl Tree { pub fn cleanup_suggestions(&self, options: &SuggestOptions) -> Vec<SuggestionGroup>; }
```

| Правило | Что находит | Доказательство | Уровень |
|---|---|---|---|
| `temp_files` | содержимое системной и личной Temp | внутри нет ничего новее 7 дней | Safe |
| `browser_cache` | `Cache`, `Code Cache`, `GPUCache`, `cache2` | профиль Chromium или Firefox | Safe |
| `app_cache` | кэши программ | `Library/Caches`, `~/.cache`, рядом `Local Storage`, кэши шейдеров | Safe |
| `package_cache` | npm, Yarn, pnpm, pip, uv, Cargo, Gradle, NuGet, Go, Homebrew | точное известное место | Safe |
| `build_output` | `target`, `build`, `.gradle`, `obj`, `.next`, `__pycache__`, `DerivedData` и похожие | файл проекта рядом | Safe |
| `crash_dumps` | дампы и отчёты о сбоях | точное известное место | Safe |
| `partial_downloads` | `.crdownload`, `.part`, `.partial`, `.opdownload` | в «Загрузках», старше 7 дней | Safe |
| `dependencies` | `node_modules`, `.venv`, `venv` | lock-файл или список зависимостей рядом | Review |
| `game_engine_cache` | Unity `Library`, Unreal `Intermediate`, `DerivedDataCache` | структура проекта | Review |
| `ai_models` | Hugging Face, Ollama, LM Studio | точное известное место | Review |
| `old_installers` | `.exe .msi .dmg .pkg .iso` и похожие | в «Загрузках», старше 30 дней | Review |
| `previous_windows`, `hibernation`, `recycle_bin`, `update_downloads`, `virtual_disks`, `device_backups` | то, что чистит сама система | точное место | Manual: только подсказка, чем освободить |

Никогда не предлагаются: корень, ссылки, удалённые и несуществующие узлы, `.git`, программы, данные профилей вне перечисленных мест, проектные папки внутри установленных программ и скрытых папок профиля.

- [x] Тесты: каждое правило срабатывает только при доказательстве; каждый байт попадает не больше чем в одну группу; установленные программы с `node_modules` не затронуты; неизвестная и будущая дата не «старая»; контекст определяется, если сканировали папку ниже профиля; глубина 100 000 и 200 000 соседей.
- [x] Замер: 2 000 000 узлов за 0,23 с.

### Задача 11. Подсказки: команда и CLI

**Файлы:** создать `app/src-tauri/src/cleanup.rs`, `crates/bf-cli/src/suggest.rs`; изменить `main.rs`, `state.rs`, `crates/bf-cli/src/{cli,commands,main}.rs`, `tests/cli.rs`.

```rust
#[tauri::command] pub async fn cleanup_suggestions(scan_id: u64) -> Result<Vec<CleanupGroup>, String>
CleanupGroup { rule, level, bytes, count, items: Vec<CleanupItem> /* до 1000 */, ids: Vec<u32> /* до 10 000, только Safe */ }
CleanupItem  { id, name, path, bytes, is_dir, newest }
byteforest suggest <папка|диск> [--min-size 1M] [--top 10] [--exclude <имя>]… [--json]    # только читает
```

Команда одна: тысяча самых крупных пунктов группы приходит сразу, и отдельная постраничная выдача не нужна.

- [x] Тесты: защищённые места не попадают в ответ; для снимка возраст считается до его создания; CLI печатает таблицу и JSON.

### Задача 12. Подсказки: экран «Cleanup»

**Файлы:** создать `components/CleanupView.tsx`, `CleanupGroupCard.tsx`, `CleanupQueue.tsx`, `hooks/useCleanupSuggestions.ts`, `cleanupModel.ts`; вынести экран из `Explorer.tsx`.

- [x] Группы по уровням, у каждой — почему это можно удалить и что произойдёт дальше; раскрываются до отдельных путей.
- [x] Выбор флажками, как в «Largest files»: всё сразу только у Safe, Review поштучно; Manual показывает, чем освободить место; из снимка выбрать нельзя. Выбранное с подсказками всегда спрашивает перед переносом.
- [x] Имена в диалогах изолированы по направлению текста; диалог предупреждает о содержимом, не попавшем в сканирование, и об облачных файлах.

### Задача 13. Большие и старые файлы

**Файлы:** поиск вынесен из `view.rs` в `crates/bf-core/src/search.rs`, возраст — в `age.rs`, команда — в `app/src-tauri/src/search.rs`. Экран: `components/FilesView.tsx`, `FileFilters.tsx`, `FileTable.tsx`, `FilterChips.tsx`; `fileSearch.ts` (хранилище), `searchModel.ts`, `selectionModel.ts`, `hooks/useSearchResults.ts`, `hooks/useRangePick.ts`.

```rust
pub enum SearchSort { SizeDesc, SizeAsc, ModifiedAsc, ModifiedDesc, NameAsc, NameDesc }  // serde: snake_case, по умолчанию SizeDesc
FileFilter    { /* … */ changed_before: Option<i64> /* не из запроса */, sort: SearchSort }
SearchRequest { /* FileFilter */ unchanged_days: Option<u32>, limit: Option<usize> /* 0: только итог */ }
FileMatch     { /* … */ modified: i64 /* FILETIME, 0: неизвестно */ }
```

Папка так же стара, как самое новое изменение внутри неё. Размер на диске (`alloc`) строкам не нужен: задача 14 берёт его из сводки очереди.

- [x] Тесты: сортировка идёт до обрезки списка; неизвестная дата не проходит фильтр возраста; старые запросы без новых полей работают.
- [x] Колонка Modified, сортировка по заголовкам, выбор диапазоном Shift и всего списка.
- [x] Одна остановка Tab на список; фильтры, порядок и место в списке сохраняются при уходе с экрана.

### Задача 14. Сколько станет свободно

**Файлы:** `trashing.rs` (`DiscardSummary.alloc`), `trash_folder.rs` (команда `open_trash`), `spaceForecast.ts`, `components/SpaceForecast.tsx`, `drives.ts`, `fileActions.ts` (`showTrash`).

- [x] Полоса «сейчас → после очистки» для диска, где лежит сканирование. Место освобождается после очистки Корзины, и текст говорит именно это; кнопка открывает Корзину.

Решения. Прогноз считает место на диске, а не размер файлов: сжатые файлы освобождают меньше, облачные ничего. Число со словом «about», потому что в Корзине может лежать и другое, а снимки системы держат место дольше. Когда обе суммы на экране одинаковы, показана разница («about 10 MB more»). Если диск неизвестен (сетевая папка), остаётся только разница, без полосы. Приложение никогда не очищает Корзину само. `alloc` для отдельных строк и в `shrink` не понадобился: интерфейс его нигде не показывает.

### Задача 15. История переходов и клавиатура

**Файлы:** создать `navHistory.ts`, `shortcuts.ts`, `hooks/useGlobalShortcuts.ts`, `components/ShortcutsDialog.tsx`; изменить `App.tsx`, `store.ts`, `Breadcrumbs.tsx`.

- [ ] Назад и вперёд: Alt+←/→, Cmd+[ и ], кнопки мыши 4 и 5; только в памяти, до 50 шагов, удалённое пропускается.
- [ ] Один реестр сочетаний для обработчика, подсказок и справки. Сочетания молчат при наборе текста, открытом диалоге, удержании клавиши и композиции IME.

### Задача 16. Палитра команд

**Файлы:** создать `components/CommandPalette.tsx`, `paletteModel.ts`, `hooks/usePaletteFiles.ts`.

- [ ] Ctrl/Cmd+K: разделы, места, действия и файлы текущего сканирования в одном поиске. Удаление только через обычное подтверждение; отключить защиту из палитры нельзя.

### Задача 17. Ход сканирования в процентах

**Файлы:** `crates/bf-scan/src/{progress,walk,mft}.rs`, `dto.rs`, `ScanProgressText.tsx`, `EmptyState.tsx`.

- [ ] Доля известна для дисков (по занятому месту) и не уменьшается; когда она неизвестна, процент не показывается.

### Задача 18. Карта по возрасту

**Файлы:** `treemap.rs`, `sunburst.rs`, `dto.rs`, `settings.rs` (`MapColorMode::Age`), `metals.ts`, `treemapPaint.ts`, `sunburstPaint.ts`, `TreemapLegend.tsx`.

- [ ] Пять ступеней светлоты одного металла; папки и неизвестная дата нейтральны; контраст закреплён тестами.

### Задача 19. Как меняется место

**Файлы:** создать `app/src-tauri/src/scan_log.rs`, `components/StorageTrend.tsx`, `trendModel.ts`; изменить `autosnap.rs` (`apply_retention`).

- [ ] Одна короткая запись на сканирование; график по месту; чистка снимков одного места не вытесняет историю другого.

## Этап D. Вид и движение

### Задача 20. Дефекты раскладки

- [ ] Инспектор не вылезает за край; число и единица не разрываются; папка подписана именем, а полный путь рядом сокращён слева.
- [ ] Строки, зашитые в компоненты, перенесены в `strings.ts`.
- [ ] Находки UI/UX-разбора по списку в `Handoff.md`.

### Задача 21. Движение

- [ ] Переход карты при входе в папку показывает, куда вошли, и прерывается без скачка; действия с клавиатуры не анимируются; при уменьшенном движении остаётся только смена прозрачности.

## Этап E. Завершение

### Задача 22. Документы

- [ ] `CHANGELOG.md`, `README.md` и шесть переводов; моки новых команд в `scripts/readme-capture/capture.mjs`.

### Задача 23. Итоговая проверка

- [ ] Весь набор из AGENTS.md, clippy для Windows, проверка безопасности всей ветки, независимое ревью, исправления, push ветки.

## Что нельзя проверить на Linux

Работу окна в Windows и macOS: системный выбор папки, перетаскивание, перехват F5 в WebView2, Корзину, быстрое чтение MFT. Код для Windows компилируется и проходит clippy, но не запускается. Скриншоты README снимает скрипт, которому нужен Windows. Всё это перечислено в `Handoff.md` как проверка перед релизом.
