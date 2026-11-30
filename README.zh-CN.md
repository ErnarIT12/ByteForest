<p align="center">
  <img src="assets/logo.png" alt="ByteForest 标志" width="112">
</p>

<h1 align="center">ByteForest</h1>

<p align="center">适用于 Windows 和 macOS 的离线磁盘空间分析器，使用 Rust 构建，提供桌面界面与命令行工具。</p>

<p align="center">
  <a href="https://github.com/ErnarIT12/ByteForest/actions/workflows/ci.yml"><img alt="CI 状态" src="https://img.shields.io/github/actions/workflow/status/ErnarIT12/ByteForest/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="最新版本" src="https://img.shields.io/github/v/release/ErnarIT12/ByteForest?include_prereleases&style=flat-square&label=release"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="总下载量" src="https://img.shields.io/github/downloads/ErnarIT12/ByteForest/total?style=flat-square&label=downloads"></a>
  <a href="#许可证"><img alt="许可证：MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square"></a>
  <img alt="支持平台：Windows 与 macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555555?style=flat-square">
</p>

<p align="center">
  <a href="#下载">下载</a> ·
  <a href="#功能">功能</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#从源码构建">从源码构建</a> ·
  <a href="#参与贡献">参与贡献</a>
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

![Graphite 主题下的 ByteForest 磁盘图，显示 treemap、文件夹树和详情面板](docs/screenshots/disk-map-treemap-graphite.png)

*截图使用虚构的演示数据拍摄。*

## 为什么选择 ByteForest

当磁盘分析器逐个文件夹遍历数十万个文件时，查找空间占用会非常慢。在具备管理员权限的 Windows NTFS 卷上，ByteForest 直接读取主文件表（MFT），并在需要时回退到逐条 MFT 读取或并行目录遍历。

交互式 treemap 与 sunburst 视图与文件夹树保持同步，分步 Cleanup 队列仅在确认后才将项目移至回收站或废纸篓。自动 `.bfsnap` 快照可跨时间对比变化，一切都在本机离线运行。

### 性能参考

| 扫描 | 模式 | 条目数 | 耗时 |
| --- | --- | --- | --- |
| Windows 11 电脑上的 `C:` | MFT（逐条记录），管理员权限 | 约 125 万 | 约 2.2 秒 |
| GitHub Actions runner | MFT | 约 120 万个文件 | 11.6 秒 |
| GitHub Actions runner | 目录遍历 | 约 120 万个文件 | 541 秒 |

以上为单机实测数据，并非正式基准测试。请使用 `byteforest bench C: --runs 3` 测量你自己的磁盘卷。

## 功能

### 扫描

- **NTFS MFT 扫描（Windows）**：管理员权限下按块直接读取 MFT；若原始卷读取受阻，则回退为逐条记录读取。
- **并行目录遍历**：在无管理员权限、非 NTFS 卷以及 macOS 上自动启用。
- **权限提升控制（Windows）**：**Fast scan (admin)** 以管理员权限重启并继续扫描；设置中提供 **Always run as administrator**。
- **扫描排除规则**：排除任意文件夹中的名称或通配符（`*`、`?`，如 `node_modules`、`*.tmp`）或指定绝对路径，状态栏会显示已排除总量。

### 可视化

- **Treemap 与 Sunburst**：在矩形树图和 6 环旭日图间切换，支持双击缩放、面包屑导航、悬停提示与键盘导航。
- **同步的文件夹树与检查器**：树、磁盘图和详情面板保持选中同步，展示大小、分配估算、占比、文件数、修改日期与文件类型分布。
- **着色模式与报告**：按 **Folders** 或 **File types** 着色并附带图例，通过 **Export report…** 将任意文件夹导出为 CSV 或 JSON。

![Silver 主题下的 ByteForest sunburst 图、文件夹树与详情面板](docs/screenshots/disk-map-sunburst-silver.png)

### 查找与清理

- **大文件与预设**：按名称、扩展名、类型或大小筛选扫描结果，或点击单行预设（`Cache folders`、`node_modules`、`target`、`.venv`、`.git`、`Disk images`、`Over 1 GB`）查看可释放总量。
- **精确重复文件查找**：在 **Duplicates** 或任意文件夹的 **Find duplicates here** 中使用 BLAKE3 哈希验证精确重复项，支持筛选与 **Keep oldest**、**Keep newest**、**Keep shortest path** 预设。
- **分步清理（Cleanup）**：从任意视图将项目加入队列（`Delete` 或右键），在 **Cleanup** 中核对路径与总大小后统一移至回收站或废纸篓，默认会在移动前要求确认。

| 大文件与缓存预设 | 经 BLAKE3 验证的重复文件 |
| --- | --- |
| ![Graphite 主题下的大文件列表与预设](docs/screenshots/largest-files-graphite.png) | ![Graphite 主题下的 BLAKE3 重复文件查找](docs/screenshots/duplicates-graphite.png) |

### 跨时间对比

- **快照与 Changes**：将扫描保存为 `.bfsnap` 文件并与后续扫描对比，查看净变化、最大增幅（**Changes**）和已移除项目。
- **地图差异高亮**：treemap 与 sunburst 分别以实线、点线和虚线标出增大、新增和缩小的项目并标注变化量。
- **自动快照**：已完成的实时扫描会在后台保存（默认保留最近 10 个；可在设置中设为 0–50 或 **Off**），并可从 **Scan history** 以只读方式直接重新打开。

### 系统概览

- **实时资源**：**Overview** 并排展示 CPU 占用、内存以及每个驱动器的容量环。点击容量环即可扫描对应卷；已用弧段在达到 90% 容量时变为琥珀色。
- **Load 曲线图**：查看过去 60 秒的实线 CPU 与虚线内存走势，图例同步显示两者的当前读数。
- **分组 Top apps**：将同一可执行文件的进程合并为一行并显示进程数（如 `×24`）、合计内存与 CPU %；点击可展开最多 10 个进程，支持 **Memory** / **CPU** 排序切换。
- **仅在可见时采样**：仅当 **Overview** 挂载且窗口可见时，每 2 秒轮询一次 Rust 中可复用的 `sysinfo` 采样器。

| Graphite 主题下的 Overview（按内存排序） | Silver 主题下的 Overview（按 CPU 排序，展开进程组） |
| --- | --- |
| ![Graphite 主题下的 ByteForest Overview 面板，显示 Load 曲线图与分组 Top apps](docs/screenshots/overview-graphite.png) | ![Silver 主题下的 ByteForest Overview 面板，按 CPU 排序并展开进程组](docs/screenshots/overview-cpu-silver.png) |

### 命令行界面

- **适合脚本与自动化**：列出驱动器、带排除规则扫描、导出 CSV/JSON 报告、保存与对比 `.bfsnap` 快照、查找 BLAKE3 重复文件，以及使用 `byteforest bench` 计时。参见 [CLI](#cli)。

### 主题与离线隐私

- **Graphite 与 Silver 主题**：内置 **Graphite**（深色，默认）、**Silver**（浅色）及跟随系统主题，满足 WCAG AA 对比度，支持等宽数字与减少动态效果。
- 在**设置**页面可统一调整外观、默认扫描选项、快照保留数量、概览刷新频率以及清理前的确认提示。
- **完全离线**：无遥测、无账号、无更新检查；应用窗口的 Content Security Policy 仅允许本地 Rust IPC 通信。
- **本地存储路径**：
  - 设置：`%APPDATA%\ByteForest\settings.json`（Windows）· `~/Library/Application Support/ByteForest/settings.json`（macOS）
  - 日志：`%LOCALAPPDATA%\ByteForest\logs`（Windows）· `~/Library/Logs/ByteForest/logs`（macOS）
  - 自动快照：`%LOCALAPPDATA%\dev.byteforest.app\snapshots\auto`（Windows）· `~/Library/Application Support/dev.byteforest.app/snapshots/auto`（macOS）

## 下载

从 [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) 下载最新发布文件。

| 平台 | 架构 | 文件 | 类型 |
| --- | --- | --- | --- |
| Windows 10/11 | x64 | `ByteForest_<version>_x64-setup.exe` | NSIS 安装程序（Program Files，所有用户） |
| Windows 10/11 | x64 | `ByteForest_<version>_x64_en-US.msi` | MSI 安装程序（Program Files，所有用户） |
| Windows 10/11 | x64 | `byteforest-cli-v<version>-x64.zip` | 便携版 `byteforest.exe` CLI |
| macOS 15+（测试版） | Apple Silicon 与 Intel | `ByteForest_<version>_universal.dmg` | 通用磁盘映像（`ByteForest.app`） |

每次发布均附带 `SHA256SUMS.txt` 用于校验下载文件：

```powershell
# Windows (PowerShell)
Get-FileHash <file> -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 <file>
```

### Windows 说明

- 需要 Windows 10/11 x64 与 WebView2（Windows 11 已预装；Windows 10 缺失时安装程序会自动下载）。
- 构建尚未进行代码签名，因此 Windows SmartScreen 可能会弹出提示。核对校验和后，可点击 **更多信息**，再点击 **仍要运行**。
- 安装程序按机器安装在 Program Files 目录下。
- 直接 NTFS MFT 扫描需要管理员权限；非管理员会话与非 NTFS 卷会自动回退到目录遍历。

### macOS 说明（测试版）

- 需要运行 macOS 15 或更高版本的 Apple Silicon 或 Intel Mac。打开 DMG 并将 `ByteForest.app` 拖入 **应用程序**。
- 构建采用 ad hoc 签名且未经 Apple 公证，首次启动时 Gatekeeper 可能会要求你在 **隐私与安全性** 中允许运行（[Apple 官方说明](https://support.apple.com/en-us/102445)）。
- ByteForest 以当前用户权限通过目录遍历扫描个人文件夹、Mac 数据卷、本地挂载磁盘及系统对话框所选文件夹。被跳过的条目会显示在状态栏中，APFS 克隆、共享块和快照可能导致扫描合计与卷占用存在差异。

## 快速开始

1. 从 [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) 安装并启动 ByteForest。
2. 在 **Overview** 中查看实时 CPU、内存和磁盘占用，然后点击任意磁盘环或在侧边栏选择位置（**Choose folder…**）。
3. 在 Windows NTFS 驱动器上，如需使用直接 MFT 扫描，可点击 **Fast scan (admin)** 以管理员权限重启并扫描。
4. 在 **Treemap** 或 **Sunburst** 中查看结果（双击进入文件夹，通过面包屑或鼠标滚轮返回上级），在 **Largest files** 或 **Duplicates** 中筛选文件，并在 **Cleanup** 中核对队列后再移至回收站或废纸篓。

## CLI

在 Windows 上请从管理员权限终端运行 `byteforest` 以启用 NTFS MFT 扫描器。

```text
byteforest drives                                                     # 列出已挂载驱动器（支持 --json）
byteforest scan C: --top 20                                           # 扫描并输出最大的 20 项
byteforest scan C: --top 20 --json                                    # 以 JSON 格式输出相同内容
byteforest scan C: --save-snapshot before.bfsnap                      # 保存 .bfsnap 快照
byteforest scan C: --diff before.bfsnap                               # 与快照对比变化（支持 --json）
byteforest scan C: --exclude node_modules --exclude "C:\Windows\WinSxS"
byteforest scan D:\Projects --export report.csv --export-depth 3 --export-rows 10000
byteforest dupes D:\Photos --min-size 10M --top 20                    # 精确 BLAKE3 重复文件（--include-hidden、--exclude、--json）
byteforest bench C: --runs 3                                          # 运行多次扫描并报告耗时与内存占用
```

当输出路径以 `.json` 结尾时 `--export` 输出 JSON，否则输出 CSV（`--export-depth` 取值 `0..=16`，默认 `2`；`--export-rows` 取值 `1..=1000000`，默认 `10000`）。

## 从源码构建

前置条件：

- Rust 稳定版工具链（固定在 `rust-toolchain.toml`）
- Node.js 24 或更高版本
- Windows：Visual Studio Build Tools（MSVC x64 工具链与 Windows SDK）
- macOS：Xcode Command Line Tools（构建通用版还需 `aarch64-apple-darwin` 与 `x86_64-apple-darwin` 两个 Rust 目标）

```powershell
git clone https://github.com/ErnarIT12/ByteForest.git
cd byteforest
npm --prefix app ci
npm --prefix app run build         # 运行全 workspace Cargo 命令前先构建前端
cargo test --workspace             # 运行 Rust 测试
npm --prefix app test              # 运行前端测试
npm --prefix app run tauri build   # 构建桌面安装程序
```

以开发模式运行桌面应用：

```powershell
npm --prefix app run tauri dev
```

在 macOS 上构建通用 DMG：

```bash
npm --prefix app run tauri build -- --target universal-apple-darwin --bundles dmg
```

代码风格检查（`cargo fmt`、`cargo clippy`、`cargo deny check`、`typecheck`、`lint`）以及需要管理员权限的 Windows MFT 集成测试（`BF_ADMIN_TESTS=1`）请参见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 项目结构

```text
ByteForest/
├── crates/
│   ├── bf-ntfs/        # 纯 NTFS 卷与 MFT 记录解析器（不使用 Windows API）
│   ├── bf-core/        # 文件树、大小聚合、treemap/sunburst 布局、快照与报告（不使用 Windows API）
│   ├── bf-scan/        # NTFS MFT 扫描器（原始块 + 逐记录回退）、并行目录遍历、BLAKE3 重复校验
│   └── bf-cli/         # `byteforest` 命令行程序（drives、scan、dupes、bench）
└── app/
    ├── src/            # React 19 + TypeScript 界面、Zustand 状态管理、Vitest 测试
    └── src-tauri/      # Tauri 2 桌面外壳、IPC 命令、Overview 的 sysinfo 采样器、回收站集成
```

扫描得到的文件树保留在 Rust 内存中，界面只按需请求有限切片（每个视图最多 1,000 个文件夹子节点或 20,000 个 treemap/sunburst 元素）。

## 参与贡献

欢迎提交 issue 和 pull request。发起 pull request 前请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和[行为准则](CODE_OF_CONDUCT.md)。

## 安全

请按照 [SECURITY.md](SECURITY.md) 中的说明，通过 GitHub Security Advisories 私下报告漏洞，不要在公开 issue 中披露安全问题。

## 许可证

本仓库采用双重许可，你可任选其一：

- Apache License, Version 2.0（[LICENSE-APACHE](LICENSE-APACHE)）
- MIT License（[LICENSE-MIT](LICENSE-MIT)）

除非另有明确说明，你有意提交以纳入本仓库的任何贡献均按上述方式双重许可，不附带额外条款或条件。

## 致谢

基于 [Tauri](https://v2.tauri.app)、[React](https://react.dev)、[Zustand](https://zustand-demo.pmnd.rs)、[TanStack Virtual](https://tanstack.com/virtual)、[sysinfo](https://github.com/GuillaumeGomez/sysinfo)、[BLAKE3](https://github.com/BLAKE3-team/BLAKE3)、[Rayon](https://github.com/rayon-rs/rayon)、[clap](https://github.com/clap-rs/clap) 与 [trash](https://github.com/Byron/trash-rs) 构建。图标来自 [Lucide](https://lucide.dev)（ISC）。灵感源自 WinDirStat 与 WizTree；极简界面的交互设计受 [Radix](https://github.com/colinvkim/Radix)（MIT）启发，未使用任何 Radix 代码。

界面内置由 Geist Project Authors 制作的 [Geist 与 Geist Mono](https://github.com/vercel/geist-font) 字体，遵循 [SIL Open Font License 1.1](app/public/Geist-OFL.txt) 许可协议。
