# Contributing to ByteForest

Thanks for your interest in ByteForest. Bug reports, ideas, and pull requests are welcome. By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

Project map, code rules, design system guardrails, Git workflow, and the full verification command list live in [AGENTS.md](AGENTS.md). Read it before opening a pull request.

## Development setup

Requirements:

- Windows 10/11 x64 (Visual Studio Build Tools with MSVC x64 and a Windows SDK) or macOS 15+ (Xcode Command Line Tools)
- Rust stable toolchain (pinned in `rust-toolchain.toml`)
- Node 24 or newer

Get the code and install frontend dependencies:

```powershell
git clone https://github.com/ErnarIT12/byteforest.git
cd byteforest
npm --prefix app ci
```

Run the app in development mode (use an elevated terminal on Windows to exercise the MFT scanner):

```powershell
npm --prefix app run tauri dev
```

Because `app/src-tauri` embeds `app/dist/`, run `npm --prefix app run build` before running workspace-wide Cargo commands.

### Admin tests

Some integration tests compare the MFT scanner with the directory walker on a real volume. They need administrator rights and are ignored by default. Run them from an elevated Windows shell:

```powershell
$env:BF_ADMIN_TESTS = "1"
cargo test -p bf-scan --release --test mft_vs_walk -- --include-ignored --nocapture
```

The drive defaults to the system drive; set `BF_TEST_DRIVE` (a letter such as `E`) to use another one. CI runs the same command on a Windows runner.

## Privacy

ByteForest is a public repository and CI enforces privacy checks on every pull request and push to `main`:

1. **Use a GitHub noreply commit email**: open **GitHub Settings → Emails**, enable **Keep my email addresses private** (and optionally **Block command line pushes that expose my email**), and configure Git:

   ```sh
   git config user.email "<id>+<username>@users.noreply.github.com"
   ```

   Pull requests containing commits with non-noreply author or committer emails fail CI.

2. **Keep personal data out of commits**: never commit personal profile paths (`C:\Users\<you>`, `/Users/<you>`), usernames, real process lists, drive labels, `.env` files, private keys, or local AI tool configs. Run `node scripts/check-privacy.mjs` and inspect `git diff --cached` before committing.

3. **Use only the capture script for screenshots**: images in `docs/screenshots/` must be generated with `scripts/readme-capture/capture.mjs`, which uses fictional demo data and an isolated temporary profile. Never commit local QA captures.

## Refreshing README screenshots

Build the frontend and the desktop binary with the `custom-protocol` feature, then run the capture script from the repository root:

```powershell
npm --prefix app ci
npm --prefix app run build
cargo build -p byteforest-app --features tauri/custom-protocol
node scripts/readme-capture/capture.mjs target\debug\byteforest-app.exe
```

The script creates a temporary demo tree at `E:\Studio` (override with `BF_CAPTURE_DEMO_ROOT`; it refuses to run if the folder already exists), launches ByteForest with temporary `APPDATA`, `LOCALAPPDATA`, and WebView2 profile directories, mocks machine-specific IPC commands (`list_drives`, `get_system_overview`, `is_elevated`, `user_folders`, `list_past_scans`, `get_settings`, `pick_folder`), captures all README screenshots at 1600×1000, and removes the demo folder and temporary profile when finished.

Add `--extra <dir>` with a directory outside `docs/` to check the layout of every view in small windows and with larger text as well; those pictures are for you only. With `--attach <port>` in place of the executable, the script drives a page of ByteForest that is open already, in a WebView2 or Chromium with that DevTools port. Such a page must belong to a profile made for it.

## Pull requests and CI

CI runs the `privacy` job (PR commit email check, `scripts/check-privacy.mjs`, and range-scoped `gitleaks` secret scan) on every pull request and push to `main`, and checks changed paths for the remaining jobs. README, changelog, contributor guide, and screenshot-only PRs skip the Rust/UI/packaging jobs. Scanner changes also exercise the Windows admin test, and packaging, workflow, or dependency changes run the macOS universal DMG build and launch tests. Use **Actions → CI → Run workflow** for a full run on any branch.

Before opening a pull request, follow the commit conventions, coding guardrails, and full verification suite in [AGENTS.md](AGENTS.md):

- Add or update tests for behavior you change (for logic in `bf-core` and `bf-ntfs`, write the test first).
- Update `CHANGELOG.md` under `[Unreleased]` for user-visible changes.
- Keep pull requests focused: one change per pull request.

## Reporting bugs and security issues

Use the issue templates for bugs and feature requests. For security problems, follow [SECURITY.md](SECURITY.md) and do not open a public issue.

## License

By contributing you agree that your contribution is dual licensed under MIT OR Apache-2.0, the same as the project, without any additional terms or conditions.
