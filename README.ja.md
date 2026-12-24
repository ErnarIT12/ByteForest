<p align="center">
  <img src="assets/logo.png" alt="ByteForest ロゴ" width="112">
</p>

<h1 align="center">ByteForest</h1>

<p align="center">Windows と macOS 向けのオフライン・ディスク使用量アナライザー。Rust で構築されたデスクトップ UI と CLI を提供します。</p>

<p align="center">
  <a href="https://github.com/ErnarIT12/ByteForest/actions/workflows/ci.yml"><img alt="CI ステータス" src="https://img.shields.io/github/actions/workflow/status/ErnarIT12/ByteForest/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="最新リリース" src="https://img.shields.io/github/v/release/ErnarIT12/ByteForest?include_prereleases&style=flat-square&label=release"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="累計ダウンロード数" src="https://img.shields.io/github/downloads/ErnarIT12/ByteForest/total?style=flat-square&label=downloads"></a>
  <a href="#ライセンス"><img alt="ライセンス: MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square"></a>
  <img alt="対応プラットフォーム: Windows および macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555555?style=flat-square">
</p>

<p align="center">
  <a href="#ダウンロード">ダウンロード</a> ·
  <a href="#機能">機能</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#ソースからビルド">ソースからビルド</a> ·
  <a href="#コントリビュート">コントリビュート</a>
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

![Graphite テーマでの ByteForest ディスクマップ（treemap、フォルダーツリー、選択項目の詳細）](docs/screenshots/disk-map-treemap-graphite.png)

*スクリーンショットには架空のデモデータを使用しています。*

## ByteForest を選ぶ理由

何十万ものファイルを含むドライブをフォルダーごとに走査すると、容量の圧迫要因を突き止めるのに時間がかかります。管理者権限のある Windows の NTFS ボリュームでは、ByteForest はマスターファイルテーブル（MFT）を直接読み取り、必要に応じてレコード単位の MFT 読み取りや並列ディレクトリ走査へフォールバックします。

インタラクティブな treemap と sunburst はフォルダーツリーと同期し、**Cleanup** はキャッシュやビルド成果物など、削除できるものを提案します。選んだ項目は確認後にのみごみ箱へ移動します。自動保存の `.bfsnap` スナップショットで時間経過の変化を追跡でき、処理はすべてオフラインで完結します。

### パフォーマンス

| スキャン | モード | エントリ数 | 時間 |
| --- | --- | --- | --- |
| Windows 11 PC の `C:` | MFT（レコード単位）、管理者権限 | 約 125 万 | 約 2.2 秒 |
| GitHub Actions ランナー | MFT | 約 120 万ファイル | 11.6 秒 |
| GitHub Actions ランナー | ディレクトリ走査 | 約 120 万ファイル | 541 秒 |

単一マシンでの計測値であり、正式なベンチマークではありません。ご自身のボリュームは `byteforest bench C: --runs 3` で計測できます。

## 機能

### スキャン

- **ドライブとフォルダー**：**Overview** またはサイドバーからドライブをスキャンするほか、**Choose folder…** でフォルダーを選んだり、ウィンドウにドロップしたりできます（ドロップは、Windows では ByteForest を管理者として実行していない場合のみ）。スキャン中は進み具合が表示され、読み取れない場所には理由が示されます。
- **NTFS MFT スキャン（Windows）**：管理者権限時に MFT を生ブロックで直接読み取り、生ボリュームアクセスが制限されている場合はレコード単位へ切り替えます。
- **並列ディレクトリ走査**：管理者権限がない場合、NTFS 以外のドライブ、および macOS で自動的に使用されます。
- **昇格操作（Windows）**：**Fast scan (admin)** で管理者権限として再起動しスキャンを再開でき、設定に **Always run as administrator** があります。
- **スキャン除外**：名前、ワイルドカード（`*`、`?`、例：`node_modules`、`*.tmp`）、または特定の絶対パスを除外し、除外合計をステータスバーに表示します。

### 可視化

- **Treemap と Sunburst**：squarified treemap と 6 リングの sunburst を切り替えられます。マウスホイールで拡大・縮小し、ダブルクリックでフォルダーを開き、**Back** と **Forward** で行き来できます。パンくずリスト、ツールチップ、キーボード操作にも対応します。
- **同期されたツリーとインスペクター**：ツリー、マップ、詳細パネルの選択が同期し、サイズ、割り当て推定値、割合、ファイル数とフォルダー数、更新日時、ファイルタイプ内訳を表示します。
- **カラーモードとレポート**：両方のマップを **Folders**、**File types**、**Age**（変更されていない期間）で色分けでき、凡例の項目をクリックするとその種類や期間だけを強調します。**Export report…** から任意のフォルダーを CSV または JSON に出力できます。

| Graphite テーマでの期間別の色分け | Silver テーマの Sunburst |
| --- | --- |
| ![Graphite テーマで、変更されていない期間ごとに色分けした ByteForest の treemap と凡例](docs/screenshots/disk-map-age-graphite.png) | ![Silver テーマでの ByteForest sunburst チャート、フォルダーツリー、選択項目の詳細](docs/screenshots/disk-map-sunburst-silver.png) |

### 検索と整理

- **検索**：`Ctrl+K`（Mac では `⌘K`）を押すと、1 つの入力欄からビュー、操作、場所、スキャンしたファイルやフォルダーを見つけられます。`F1` ですべてのキーボードショートカットを表示します。
- **大きなファイルとフォルダー**：名前、拡張子、種類、サイズ、変更されていない期間（6 か月から 5 年）で絞り込み、一致したすべてを名前、日付、サイズで並べ替えられます。**Folders** では `Cache folders`、`node_modules`、`target`、`.venv` も見つかります。
- **完全一致の重複ファイル検索**：**Duplicates** または任意のフォルダーの **Find duplicates here** で BLAKE3 により重複を検証します。検索は他のビューを使っている間も続きます。**Keep oldest**、**Keep newest**、**Keep shortest path** をグループごと、またはすべてのグループに適用でき、残るコピーには **Kept** と表示されます。
- **クリーンアップの提案**：**Cleanup** はキャッシュ、ビルド成果物、未完了のダウンロード、古いインストーラー、AI モデルなどを、安全なものから検討が必要なものの順に一覧表示します。あらかじめ選択されているものはありません。
- **段階的な Cleanup**：任意のビューから項目をキューに追加し（`Delete` または右クリック）、**Cleanup** でパス、合計サイズ、空く容量を確認してまとめてごみ箱へ移動します。既定では移動前に確認を求めます。移動の直前には、各パスがスキャンした項目を指したままかどうかも確かめます。

![Graphite テーマの ByteForest Cleanup。提案、選択した項目、空く容量を表示](docs/screenshots/cleanup-graphite.png)

| フィルター付きの大きなファイル一覧 | BLAKE3 で検証済みの重複ファイル |
| --- | --- |
| ![Graphite テーマの、フィルターと種類付きの大きなファイル一覧](docs/screenshots/largest-files-graphite.png) | ![Graphite テーマの BLAKE3 重複ファイル検索](docs/screenshots/duplicates-graphite.png) |

### 時間経過での比較

- **スナップショットと Changes**：スキャンを `.bfsnap` に保存して後のスキャンと比較し、純増減に加え、増えたもの、減ったもの、新しいもの、なくなったものを変化の大きい順に確認できます（**Changes**）。
- **マップの差分ハイライト**：treemap と sunburst で増加（実線）、新規（点線）、減少（破線）をサイズ変化ラベルつきで枠線表示します。
- **スキャン履歴**：**Scan history** は場所ごとに、各スキャンのサイズ、前回からの変化、推移のグラフを表示します。
- **自動スナップショット**：完了したスキャンをバックグラウンド保存し（既定で場所ごとに直近 10 件、設定で 0〜50 または **Off**）、**Scan history** から再スキャンなしで読み取り専用表示できます。

![Silver テーマの ByteForest Scan history。フォルダーサイズの推移グラフとスキャンの一覧を表示](docs/screenshots/scan-history-silver.png)

### システム概要

- **ライブ・リソース**：**Overview** に CPU 使用率とメモリ使用量、そして各ドライブの容量リングと **Scan** ボタンを並べて表示します。使用率が 90% 以上になると使用量の弧がアンバー色に変わります。
- **Load チャート**：直近 60 秒間の CPU（実線）とメモリ（破線）の推移を確認でき、凡例に両方の現在値を表示します。
- **アプリ単位の Top apps**：同じ実行ファイルのプロセスをプロセス数（`×24`）、合計メモリ、CPU % で集約し、クリックで最大 10 件展開・**Memory** / **CPU** 並べ替えができます。
- **表示中のみサンプリング**：Rust 側の再利用可能な `sysinfo` サンプラーを、**Overview** が表示されウィンドウが可視のときだけ 2 秒ごとにポーリングします。

| Graphite テーマの Overview（メモリ順） | Silver テーマの Overview（CPU 順、グループ展開） |
| --- | --- |
| ![Load チャートとグループ化された Top apps を表示する Graphite テーマの ByteForest Overview ダッシュボード](docs/screenshots/overview-graphite.png) | ![CPU 順でプロセスグループを展開した Silver テーマの ByteForest Overview ダッシュボード](docs/screenshots/overview-cpu-silver.png) |

### コマンドラインインターフェース

- **スクリプトから利用可能**：ドライブ一覧、除外付きスキャン、CSV/JSON 出力、`.bfsnap` 保存と差分比較、BLAKE3 重複検索、`byteforest suggest` による削除候補の一覧、`byteforest bench` 計測を実行できます。[CLI](#cli) を参照してください。

### テーマとオフラインプライバシー

- **Graphite と Silver テーマ**：**Graphite**（ダーク、既定）、**Silver**（ライト）、システム追従に対応し、WCAG AA コントラスト、Windows のコントラスト テーマ、等幅数字、視差効果の軽減をサポートします。
- **設定**ページでは、外観、スキャンの既定値、スナップショットの保存数、概要の更新間隔、クリーンアップ時の確認をまとめて変更できます。
- **完全オフライン**：テレメトリー、アカウント、更新確認はなく、Content Security Policy はローカルの Rust IPC のみを許可します。
- **ローカル保存先**：
  - 設定：`%APPDATA%\ByteForest\settings.json`（Windows）· `~/Library/Application Support/ByteForest/settings.json`（macOS）
  - ログ：`%LOCALAPPDATA%\ByteForest\logs`（Windows）· `~/Library/Logs/ByteForest/logs`（macOS）
  - 自動スナップショットとスキャン履歴：`%LOCALAPPDATA%\dev.byteforest.app\snapshots`（Windows）· `~/Library/Application Support/dev.byteforest.app/snapshots`（macOS）

## ダウンロード

最新リリースのアセットは [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) からダウンロードできます。

| プラットフォーム | アーキテクチャ | ファイル | パッケージ |
| --- | --- | --- | --- |
| Windows 10/11 | x64 | `ByteForest_<version>_x64-setup.exe` | NSIS インストーラー（Program Files、全ユーザー向け） |
| Windows 10/11 | x64 | `ByteForest_<version>_x64_en-US.msi` | MSI インストーラー（Program Files、全ユーザー向け） |
| Windows 10/11 | x64 | `byteforest-cli-v<version>-x64.zip` | ポータブル `byteforest.exe` CLI |
| macOS 15+（ベータ） | Apple Silicon & Intel | `ByteForest_<version>_universal.dmg` | ユニバーサルディスクイメージ（`ByteForest.app`） |

すべてのリリースにはダウンロード検証用の `SHA256SUMS.txt` が含まれます。

```powershell
# Windows (PowerShell)
Get-FileHash <file> -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 <file>
```

### Windows の注意点

- Windows 10/11 x64 と WebView2 が必要です（Windows 11 には標準搭載、Windows 10 で未導入の場合はインストーラーがダウンロードします）。
- ビルドはまだコード署名されていないため、Windows SmartScreen の警告が表示される場合があります。チェックサムを確認したうえで **詳細情報**、**実行** を選択してください。
- インストーラーはマシン単位で Program Files にインストールされます。
- 直接 NTFS MFT スキャンには管理者権限が必要です。非管理者セッションおよび NTFS 以外のボリュームではディレクトリ走査にフォールバックします。

### macOS の注意点（ベータ）

- Apple Silicon または Intel の macOS 15 以降が必要です。DMG を開き、`ByteForest.app` を **アプリケーション** へドラッグしてください。
- ビルドは ad hoc 署名で Apple の公証を受けていないため、初回起動時に Gatekeeper から **プライバシーとセキュリティ** での許可を求められる場合があります（[Apple の案内](https://support.apple.com/en-us/102445)）。
- ByteForest はホームフォルダー、Mac のデータボリューム、ローカルにマウントされたディスク、システムダイアログで選んだフォルダーを現在のユーザー権限のディレクトリ走査でスキャンします。スキップされた項目はステータスバーに表示され、APFS クローン、共有ブロック、スナップショットの影響でスキャン合計とボリューム使用量が一致しない場合があります。

## クイックスタート

1. [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) から ByteForest をインストールして起動します。
2. **Overview** で CPU、メモリ、ドライブ使用状況を確認し、ドライブの **Scan** をクリックするか、サイドバーから場所を選ぶか（その他のフォルダーは **Choose folder…**）、フォルダーをウィンドウにドロップします。
3. Windows の NTFS ドライブで直接 MFT スキャンを使う場合は、**Fast scan (admin)** をクリックして管理者権限で再起動します。
4. **Treemap** または **Sunburst** で結果を探索し（マウスホイールを上に回すかダブルクリックで拡大、下に回すかパンくずリストで縮小）、**Largest files** や **Duplicates** を確認して、**Cleanup** の提案を見ます。選んだ項目もそこで見直してからごみ箱へ移動します。

## CLI

Windows で NTFS MFT スキャナーを使う場合は、管理者権限のターミナルから `byteforest` を実行してください。

```text
byteforest drives                                                     # マウント済みドライブ一覧（--json 対応）
byteforest scan C: --top 20                                           # スキャンして上位 20 件を表示
byteforest scan C: --top 20 --json                                    # 同じ結果を JSON で出力
byteforest scan C: --save-snapshot before.bfsnap                      # .bfsnap スナップショットを保存
byteforest scan C: --diff before.bfsnap                               # スナップショットと差分比較（--json 対応）
byteforest scan C: --exclude node_modules --exclude "C:\Windows\WinSxS"
byteforest scan D:\Projects --export report.csv --export-depth 3 --export-rows 10000
byteforest dupes D:\Photos --min-size 10M --top 20                    # BLAKE3 完全一致重複（--include-hidden、--exclude、--json）
byteforest suggest C: --top 5                                         # 削除できるキャッシュ、ビルド成果物、古いインストーラーを一覧表示（読み取りのみ。--min-size、--exclude、--json）
byteforest bench C: --runs 3                                          # 複数回スキャンして時間とメモリ使用量を計測
```

`--export` は出力パスが `.json` で終わる場合は JSON、それ以外は CSV を書き出します（`--export-depth` は `0..=16`、既定 `2`、`--export-rows` は `1..=1000000`、既定 `10000`）。

## ソースからビルド

前提条件：

- Rust 安定版ツールチェーン（`rust-toolchain.toml` に固定）
- Node.js 24 以降
- Windows：Visual Studio Build Tools（MSVC x64 ツールチェーンおよび Windows SDK）
- macOS：Xcode Command Line Tools（ユニバーサルビルドには `aarch64-apple-darwin` と `x86_64-apple-darwin` の Rust ターゲットも必要）

```powershell
git clone https://github.com/ErnarIT12/ByteForest.git
cd ByteForest
npm --prefix app ci
npm --prefix app run build         # ワークスペース全体の Cargo コマンド前にフロントエンドをビルド
cargo test --workspace             # Rust のテストを実行
npm --prefix app test              # フロントエンドのテストを実行
npm --prefix app run tauri build   # デスクトップ用インストーラーをビルド
```

デスクトップアプリを開発モードで起動する場合：

```powershell
npm --prefix app run tauri dev
```

macOS 向けユニバーサル DMG をビルドする場合：

```bash
npm --prefix app run tauri build -- --target universal-apple-darwin --bundles dmg
```

コードスタイルチェック（`cargo fmt`、`cargo clippy`、`cargo deny check`、`typecheck`、`lint`）や管理者権限の Windows MFT 結合テスト（`BF_ADMIN_TESTS=1`）については [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

## プロジェクト構成

```text
ByteForest/
├── crates/
│   ├── bf-ntfs/        # 純粋な NTFS ボリューム・MFT レコードパーサー（Windows API 非依存）
│   ├── bf-core/        # ファイルツリー、集計、treemap/sunburst レイアウト、スナップショット、クリーンアップの提案、レポート（Windows API 非依存）
│   ├── bf-scan/        # NTFS MFT スキャナー（生ブロック + レコード単位）、並列ディレクトリ走査、BLAKE3 重複検証
│   └── bf-cli/         # `byteforest` コマンドラインバイナリ（drives、scan、dupes、suggest、bench）
└── app/
    ├── src/            # React 19 + TypeScript UI、Zustand ストア、Vitest テスト
    └── src-tauri/      # Tauri 2 デスクトップシェル、IPC コマンド、Overview 用 sysinfo サンプラー、ごみ箱連携
```

スキャンしたツリーは Rust メモリ内に保持され、UI は 1 ビューあたり制限されたスライス（フォルダーの子は最大 1,000 件、treemap/sunburst 要素は最大 20,000 件）のみを取得します。

## コントリビュート

issue と pull request を歓迎します。pull request を作成する前に [CONTRIBUTING.md](CONTRIBUTING.md) と[行動規範](CODE_OF_CONDUCT.md)をお読みください。

## セキュリティ

脆弱性は [SECURITY.md](SECURITY.md) の手順に従って GitHub Security Advisories から非公開で報告してください。セキュリティ問題について公開 issue を作成しないでください。

## ライセンス

次のいずれかのライセンスを選択できます。

- Apache License, Version 2.0（[LICENSE-APACHE](LICENSE-APACHE)）
- MIT License（[LICENSE-MIT](LICENSE-MIT)）

明示的に別段の表明をしない限り、本リポジトリへの取り込みを目的として提出された貢献は、追加の条件なしに上記のデュアルライセンスとなります。

## 謝辞

[Tauri](https://v2.tauri.app)、[React](https://react.dev)、[Zustand](https://zustand-demo.pmnd.rs)、[TanStack Virtual](https://tanstack.com/virtual)、[sysinfo](https://github.com/GuillaumeGomez/sysinfo)、[BLAKE3](https://github.com/BLAKE3-team/BLAKE3)、[Rayon](https://github.com/rayon-rs/rayon)、[clap](https://github.com/clap-rs/clap)、[trash](https://github.com/Byron/trash-rs) を使って構築されています。アイコンは [Lucide](https://lucide.dev)（ISC）によるものです。WinDirStat と WizTree に着想を得ており、ミニマルな UI は [Radix](https://github.com/colinvkim/Radix)（MIT）の UX に着想を得ています（Radix のコードは使用していません）。

UI には The Geist Project Authors による [Geist および Geist Mono](https://github.com/vercel/geist-font) フォントを [SIL Open Font License 1.1](app/public/Geist-OFL.txt) のもとで同梱しています。
