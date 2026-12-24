# ByteForest Repository Guidelines

Single source of rules for human contributors and AI agents. `CLAUDE.md` imports this file via `@AGENTS.md`.

## 1. Project map

- `crates/bf-ntfs/` — pure NTFS volume and MFT record parser (no Windows APIs); integration tests in `tests/`.
- `crates/bf-core/` — file tree, aggregates, treemap/sunburst layout, snapshots, diff, duplicates model, cleanup suggestions, and reports (no Windows APIs); integration tests in `tests/`.
- `crates/bf-scan/` — Windows NTFS MFT scanner (raw blocks + record fallback), parallel directory walker, and BLAKE3 duplicate verification.
- `crates/bf-cli/` — `byteforest` command-line binary (`drives`, `scan`, `dupes`, `suggest`, `bench`).
- `app/src/` — React 19 + TypeScript UI, Zustand store, hooks (`hooks/`), CSS tokens, and colocated Vitest tests (`*.test.ts`).
- `app/src-tauri/` — Tauri 2 desktop shell, IPC commands, `sysinfo` overview sampler, Trash integration, and app icons (`icons/`).
- `scripts/` — `readme-capture/capture.mjs` (fictional-data README screenshots) and `check-privacy.mjs` (tracked-file personal-data check).
- `docs/` & `assets/` — README screenshots (`docs/screenshots/`) and the silver project mark (`assets/logo.png`).

## 2. Commands

Run commands from the repository root. Requires Node 24+, the Rust toolchain in `rust-toolchain.toml`, MSVC + Windows SDK on Windows, and Xcode Command Line Tools on macOS.

```sh
# Install, develop, and package
npm --prefix app ci
npm --prefix app run tauri dev
npm --prefix app run tauri build
```

Run the full verification suite in order before pushing. `npm --prefix app run build` must run before workspace Cargo checks because `app/src-tauri` embeds `app/dist/`:

```sh
node scripts/check-privacy.mjs
node --test scripts/check-privacy.test.mjs
npm --prefix app run typecheck
npm --prefix app run lint
npm --prefix app test
npm --prefix app run build
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo deny check
```

For scanner changes on Windows, also run the elevated administrator integration tests documented in [CONTRIBUTING.md](CONTRIBUTING.md#admin-tests).

## 3. Code rules

- **Formatting & naming**: UTF-8, LF, spaces (4 for Rust, 2 for TypeScript/JSON/YAML). Use `snake_case` for Rust functions, `PascalCase` for React components, and `camelCase` for TypeScript functions.
- **Crate boundaries**: keep `bf-core` and `bf-ntfs` completely independent of Windows APIs.
- **Untrusted input**: treat all disk, NTFS, and snapshot bytes as untrusted and handle malformed data without panics.
- **Tests & strings**: name Rust tests after the behavior they verify; colocate frontend tests as `*.test.ts`. Add or update tests for changed behavior. Keep user-visible UI strings in `app/src/strings.ts`.
- **Component size & structure**: keep React components concise (~300 lines max). Extract state, effects, and IPC subscriptions into `app/src/hooks/` and pure logic into `*.ts` model modules.
- **React state hygiene**: never call `setState` synchronously during render; reset state via React `key`, derived values, event handlers, or effects.
- **Zustand selectors**: subscribe with granular selectors (primitives or minimal slices); isolate fast-changing subscriptions (`selectedId`, `focusId`, `idSet`) in leaf components rather than top-level shells.
- **Large lists**: paginate or virtualize lists that can exceed 100 rows (for example via `@tanstack/react-virtual` or incremental "Show more" batches).

## 4. Design system

Theme tokens live in `app/src/styles.css`, data-visualization colors in `app/src/metals.ts`, and automated WCAG AA contrast tests in `app/src/theme.test.ts`. Keep UI work inside these guardrails:

- **Surfaces**: cool graphite neutrals (`--sidebar`, `--bg`, `--surface`, `--surface-raised`, `--border`, `--border-strong`) across dark Graphite (`:root[data-theme="dark"]`) and light Silver (`:root`).
- **Accent**: Silver (`--accent`: `#e6e8ec`, `--on-accent`: `#121316`) in dark theme or graphite-ink (`--accent`: `#1d2026`, `--on-accent`: `#ffffff`) in light theme by default, and no blue. Other options are allowed only through the curated Settings presets (alternate accents, backgrounds, or map palettes), each with contrast tests in `app/src/theme.test.ts`.
- **Status tokens**: use `--positive`, `--warning`, `--danger`, `--danger-text`, `--delta-grow`, and `--delta-shrink` only for semantic states and snapshot diffs.
- **Metals palette** (`app/src/metals.ts`): treemap, sunburst, and file-type colors come exclusively from `FOLDER_METALS` (`steel`, `copper`, `brass`, `bronze`, `pewter`, `slate`, `gunmetal`, `titanium`). Each metal has a fixed meaning in `CATEGORY_METALS`:
  - `steel` → `diskimage`
  - `copper` → `video`
  - `brass` → `archive`
  - `bronze` → `media`
  - `pewter` → `codebuild`
  - `slate` → `system`
  - `gunmetal` → `other`
- **Age of files**: the map colored by age uses five steps of copper (`AGE_COPPER`, for every map palette and theme), the older the further from the background. Folders and files without a date stay neutral.
- **Typography**: locally bundled Geist (`--font`: `'Geist Variable'`) and Geist Mono (`--mono`: `'Geist Mono Variable'`) with `font-variant-numeric: tabular-nums`. Use `--mono` for figures, sizes, percentages, timestamps, and paths.
- **Scale & geometry**: font weights `400` and `500` only; sentence case for labels and headings; 4px spacing grid; radii `--radius` (`8px`), `--radius-lg` (`12px`), and `--radius-panel` (`14px`) (plus `--radius-sm` `4px` for small badges/bars).
- **Icons**: Lucide icons inherit the text-role color (`--text`, `--text-2`, `--text-3`).
- **Platter ring**: the dashed `.platter-ring` (`app/src/components/PlatterRing.tsx`) is used ONLY for drive capacity (switching to `--warning` at `>= 90%`).
- **Motion & restraint**: use the single easing curve `--ease-curve: cubic-bezier(0.22, 1, 0.36, 1)`, and never add glows or hue gradients. `app/src/motion.test.ts` checks the tokens and keyframes in all styles.
  - `--ease-ui` is for what moves or changes color, `--ease-fade` for opacity alone, `--press` for a pressed button. With reduced motion only opacity changes, and what the keyboard asks for is there at once (`:root[data-keyboard]`, set in `app/src/motion.ts`).
  - Views, lists, rows and charts do not animate; the way into a folder on the map does (250 ms, the longest there is). A menu or dialog comes in by a transition from `@starting-style`, so it can turn around half way, and goes with `leaveFading`. Keyframes are for the spinner only.

## 5. Privacy and data-leak rules

- **Noreply commit emails**: configure Git to commit only with your GitHub noreply address (`<id>+<user>@users.noreply.github.com`). CI rejects PR commits that use personal email addresses.
- **No personal data in the repo**: never commit personal paths (`C:\Users\<you>`, `/Users/<you>`), usernames, real process lists, drive labels, `.env` files, private keys, tokens, or AI tool configs. Use placeholders such as `<you>` or `%USERPROFILE%`.
- **Screenshots**: generate `docs/screenshots/` only with `scripts/readme-capture/capture.mjs` (fictional demo tree and isolated temporary profile). Never commit local QA captures.
- **Pre-commit check**: inspect `git diff --cached` for personal data and run `node scripts/check-privacy.mjs` before committing.
- **Security issues**: report vulnerabilities privately via [SECURITY.md](SECURITY.md); never open public issues for security problems.

## 6. Git workflow

- **Clean `main`, one worktree per task**: never commit directly to `main`. Create a dedicated `git worktree` and topic branch (`feat/...`, `fix/...`, `docs/...`, etc.) from up-to-date `main`.
- **Conventional Commits**: use `type(scope): summary` in the imperative mood (for example `fix(scan): handle unreadable folders`).
- **No AI attribution**: do not add `Co-Authored-By` trailers or AI tool attribution lines to commit messages or pull requests.
- **Pull requests**: keep PRs focused, explain what changed and why, link relevant issues (`Closes #123`), report the checks run, and wait for all CI checks to pass before merging.
- **Changelog & visuals**: update `CHANGELOG.md` under `[Unreleased]` for user-visible changes. When noticeable UI changes land, update `README.md` (and translations) and refresh `docs/screenshots/` via `scripts/readme-capture/capture.mjs`.
- **Post-merge cleanup**: self-review the diff, merge into `main`, verify `main` is clean and green, and remove the temporary worktree and merged branch.
