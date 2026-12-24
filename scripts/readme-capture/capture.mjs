// Regenerates the README screenshots of ByteForest using deterministic demo data,
// a temporary isolated profile, and mocked machine-specific IPC commands.
//
// Usage: node scripts/readme-capture/capture.mjs <path-to-byteforest-exe> [--extra <dir>]
//        node scripts/readme-capture/capture.mjs --attach <port> [--extra <dir>]
//
// The first form starts the app. The second one drives a page that shows ByteForest already,
// in a WebView2 or Chromium with a DevTools port.
import { execFile, execFileSync, spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  truncateSync,
  utimesSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const DEMO_ROOT = process.env.BF_CAPTURE_DEMO_ROOT || 'E:\\Studio';

const VIEWPORT = { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false };
const KB = 1024;
const MB = 1024 ** 2;
const GB = 1024 ** 3;

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { attach: { type: 'string' }, extra: { type: 'string' } },
});
if (positionals.length !== (options.attach ? 0 : 1)) {
  console.error('Usage: node scripts/readme-capture/capture.mjs <path-to-exe> | --attach <port> [--extra <dir>]');
  process.exit(1);
}
const extraDir = options.extra ? path.resolve(options.extra) : null;
if (extraDir) {
  const relative = path.relative(path.join(REPO_ROOT, 'docs'), extraDir);
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) {
    throw new Error('--extra must point outside docs/');
  }
}
const exePath = options.attach ? null : path.resolve(positionals[0]);
if (exePath && !existsSync(exePath)) {
  console.error(`Executable not found: ${exePath}`);
  process.exit(1);
}

if (existsSync(DEMO_ROOT)) {
  console.error(
    `Refusing to overwrite existing demo folder "${DEMO_ROOT}". Remove it manually if it is safe to delete.`,
  );
  process.exit(1);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Deterministic xorshift32 PRNG for reproducible sizes and non-zero duplicate payloads. */
function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
}

/** Deterministic pseudo-random buffer of `size` bytes (non-zero, fast). */
function seededBuffer(seed, size) {
  const buf = Buffer.allocUnsafe(size);
  const next = makeRng(seed);
  // Fill a 64 KB tile and tile it with per-block variation so BLAKE3 hashes real non-trivial data.
  const tile = Buffer.allocUnsafe(64 * KB);
  for (let i = 0; i < tile.length; i += 4) {
    tile.writeUInt32LE(next(), i);
  }
  for (let offset = 0; offset < size; offset += tile.length) {
    const chunkLen = Math.min(tile.length, size - offset);
    tile.copy(buf, offset, 0, chunkLen);
    // Mix the chunk offset into the first 4 bytes so every 64 KB block is unique.
    if (chunkLen >= 4) {
      buf.writeUInt32LE((buf.readUInt32LE(offset) ^ (offset >>> 0) ^ seed) >>> 0, offset);
    }
  }
  return buf;
}

const DAY = 24 * 60 * 60 * 1000;
/** The day the dates of the demo files are written for. It becomes the day of the run. */
const DEMO_TODAY = Date.parse('2026-01-26T12:00:00Z');
/** How many days longer the files of a folder rest; the first folder that fits counts. */
const RESTING_DAYS = [
  ['Projects/Motion Study', 260],
  ['Projects/Arcade', 480],
  ['Media/Short Film', 400],
  ['Media/Recordings', 900],
  ['Media/Clips', 120],
  ['Archives/Personal', 2100],
  ['Archives', 1200],
  ['Downloads/Installers', 230],
  ['Audio', 640],
  ['Photos/RAW Library', 1000],
  ['Photos', 420],
  ['Documents/Contracts', 2200],
  ['Documents', 45],
];

/** Dates a demo file, so that its age is the same on whatever day the pictures are taken. */
function setMtime(root, relPath, isoDate) {
  const resting = RESTING_DAYS.find(([folder]) => relPath.startsWith(`${folder}/`))?.[1] ?? 0;
  const date = new Date(Date.now() - (DEMO_TODAY - Date.parse(isoDate)) - resting * DAY);
  utimesSync(path.join(root, relPath), date, date);
}

/** Runs async tasks with bounded concurrency. */
async function runPool(items, concurrency, worker) {
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

/**
 * Builds the deterministic demo folder tree at `DEMO_ROOT`.
 * - Top-level folders: Projects, Media, Archives, Downloads, Photos, Documents, Audio
 * - 209 files totaling ~187 GB (mostly NTFS sparse files using ~0 bytes on disk)
 * - 5 real non-zero duplicate groups (~396 MB written on disk) for BLAKE3 verification
 * - Every sparse file has a unique byte size so zero sparse files collide as false duplicates
 */
async function createDemoTree(root) {
  mkdirSync(root, { recursive: true });
  const rng = makeRng(20260115);
  const sparseSpecs = [];

  let uniqueOffset = 137;
  const addSparse = (relPath, approxBytes, isoDate) => {
    // Give every sparse file a strictly unique size so none ever share size with another file.
    uniqueOffset += 4099;
    const size = Math.max(4096, Math.round(approxBytes) + uniqueOffset);
    sparseSpecs.push({ relPath, size, isoDate });
  };

  // --- Projects (~74 GB) ---
  addSparse('Projects/Motion Study/scene-cache.bin', 21.8 * GB, '2026-01-22T14:20:00Z');
  addSparse('Projects/Motion Study/textures-4k.bundle', 11.4 * GB, '2026-01-21T16:10:00Z');
  addSparse('Projects/Motion Study/render-passes.exr', 2.4 * GB, '2026-01-20T11:30:00Z');
  addSparse('Projects/Motion Study/camera-rig.blend', 580 * MB, '2026-01-19T09:15:00Z');
  for (let i = 1; i <= 8; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Projects/Motion Study/passes/frame_${pad}.exr`,
      (45 + (rng() % 110)) * MB,
      `2026-01-${String(10 + i).padStart(2, '0')}T12:00:00Z`,
    );
  }

  // What the tools of a project make can be suggested for cleanup only beside its own files.
  addSparse('Projects/Web App/package.json', 4 * KB, '2026-01-22T15:05:00Z');
  addSparse('Projects/Web App/package-lock.json', 640 * KB, '2026-01-22T15:05:00Z');
  addSparse('Projects/Web App/.next/cache/webpack.pack', 1.4 * GB, '2026-01-22T15:12:00Z');
  addSparse('Projects/Web App/source-assets.zip', 4.6 * GB, '2026-01-18T18:45:00Z');
  addSparse('Projects/Web App/node_modules/chromium-bundle/chrome-shell.bin', 4.4 * GB, '2026-01-17T10:00:00Z');
  addSparse('Projects/Web App/node_modules/esbuild-win64/esbuild.exe', 740 * MB, '2026-01-16T10:00:00Z');
  addSparse('Projects/Web App/node_modules/.cache/webpack-bundle.bin', 1.6 * GB, '2026-01-22T08:30:00Z');
  for (let i = 1; i <= 18; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Projects/Web App/node_modules/pkg-${pad}/dist/index.js`,
      (12 + (rng() % 65)) * MB,
      '2026-01-15T09:00:00Z',
    );
  }
  for (let i = 1; i <= 12; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Projects/Web App/src/module_${pad}.tsx`,
      (80 + (rng() % 420)) * KB,
      '2026-01-22T15:10:00Z',
    );
  }

  addSparse('Projects/Engine/Cargo.toml', 4 * KB, '2026-01-21T14:00:00Z');
  addSparse('Projects/Engine/target/debug/debug-symbols.rlib', 5.1 * GB, '2026-01-22T13:15:00Z');
  addSparse('Projects/Engine/target/release/engine-core.rlib', 2.2 * GB, '2026-01-21T17:40:00Z');
  addSparse('Projects/Engine/target/incremental/session-01.bin', 920 * MB, '2026-01-22T13:20:00Z');
  addSparse('Projects/Engine/.git/objects/pack/pack-8c4f1a20.pack', 2.7 * GB, '2026-01-20T19:00:00Z');
  addSparse('Projects/Engine/.git/objects/pack/pack-2e91b7c3.pack', 780 * MB, '2026-01-14T19:00:00Z');
  for (let i = 1; i <= 10; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Projects/Engine/crates/core/src/pass_${pad}.rs`,
      (40 + (rng() % 240)) * KB,
      '2026-01-21T14:00:00Z',
    );
  }

  addSparse('Projects/ML Lab/requirements.txt', 4 * KB, '2026-01-19T12:00:00Z');
  addSparse('Projects/ML Lab/.venv/pyvenv.cfg', 4 * KB, '2026-01-19T12:05:00Z');
  addSparse('Projects/ML Lab/.venv/Lib/site-packages/torch/torch-wheels.bin', 3.4 * GB, '2026-01-19T12:10:00Z');
  addSparse('Projects/ML Lab/.venv/Lib/site-packages/scipy/linalg.pyd', 540 * MB, '2026-01-19T12:12:00Z');
  addSparse('Projects/ML Lab/.cache/huggingface/tokenizer-index.bin', 1.9 * GB, '2026-01-21T08:00:00Z');
  addSparse('Projects/ML Lab/.cache/pip/wheels-bundle.whl', 1.2 * GB, '2026-01-18T08:00:00Z');
  for (let i = 1; i <= 6; i++) {
    addSparse(
      `Projects/ML Lab/notebooks/experiment_0${i}.ipynb`,
      (2 + (rng() % 18)) * MB,
      '2026-01-20T16:30:00Z',
    );
  }

  addSparse('Projects/Arcade/ProjectSettings/ProjectVersion.txt', 4 * KB, '2026-01-12T10:00:00Z');
  addSparse('Projects/Arcade/Assets/levels.unity', 860 * MB, '2026-01-13T10:00:00Z');
  addSparse('Projects/Arcade/Library/Artifacts/imported-assets.bin', 3.7 * GB, '2026-01-13T10:20:00Z');

  // --- Media (~41 GB) ---
  addSparse('Media/Short Film/master-reel-4k.mov', 18.2 * GB, '2026-01-21T20:15:00Z');
  addSparse('Media/Short Film/b-roll-graded.mkv', 9.2 * GB, '2026-01-20T18:30:00Z');
  addSparse('Media/Short Film/rough-cut-v3.mov', 3.6 * GB, '2026-01-17T14:00:00Z');
  addSparse('Media/Recordings/keynote-capture.mp4', 4.9 * GB, '2026-01-19T15:20:00Z');
  addSparse('Media/Recordings/product-walkthrough.mp4', 3.1 * GB, '2026-01-16T11:45:00Z');
  for (let i = 1; i <= 10; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Media/Clips/clip_${pad}.mp4`,
      (140 + (rng() % 260)) * MB,
      `2026-01-${String(5 + i).padStart(2, '0')}T10:30:00Z`,
    );
  }

  // --- Archives (~31 GB) ---
  addSparse('Archives/Work Backups/work-backup.zip', 12.2 * GB, '2026-01-22T07:00:00Z');
  addSparse('Archives/Work Backups/design-system-v4.tar.gz', 5.8 * GB, '2026-01-18T12:00:00Z');
  addSparse('Archives/Work Backups/client-handoff.zip', 3.9 * GB, '2026-01-15T16:00:00Z');
  addSparse('Archives/Personal/photos-archive.7z', 9.1 * GB, '2026-01-11T09:30:00Z');

  // --- Downloads (~16 GB) ---
  addSparse('Downloads/Installers/workstation-dev-vm.vhdx', 6.4 * GB, '2026-01-19T21:00:00Z');
  addSparse('Downloads/Installers/ubuntu-24.04.2-desktop-amd64.iso', 5.2 * GB, '2026-01-14T13:20:00Z');
  addSparse('Downloads/Installers/studio-sdk-16.2.msi', 2.1 * GB, '2026-01-13T11:00:00Z');
  addSparse('Downloads/.cache/shader-pipeline.cache', 1.7 * GB, '2026-01-22T09:40:00Z');
  for (let i = 1; i <= 8; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Downloads/Exports/release-notes-${pad}.zip`,
      (35 + (rng() % 120)) * MB,
      `2026-01-${String(10 + i).padStart(2, '0')}T17:15:00Z`,
    );
  }

  // --- Audio (~11 GB) ---
  addSparse('Audio/Soundtrack/orchestral-stems.wav', 4.3 * GB, '2026-01-20T22:10:00Z');
  addSparse('Audio/Soundtrack/podcast-season-2.wav', 3.1 * GB, '2026-01-18T19:00:00Z');
  addSparse('Audio/Soundtrack/ambient-library.flac', 2.0 * GB, '2026-01-15T14:30:00Z');
  for (let i = 1; i <= 10; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Audio/Sessions/take_${pad}.wav`,
      (90 + (rng() % 180)) * MB,
      `2026-01-${String(8 + i).padStart(2, '0')}T15:00:00Z`,
    );
  }

  // --- Photos (~9 GB) ---
  addSparse('Photos/RAW Library/kyoto-autumn-collection.dng', 2.6 * GB, '2026-01-19T10:25:00Z');
  addSparse('Photos/RAW Library/alpine-ridge-pano.tif', 1.8 * GB, '2026-01-17T08:40:00Z');
  addSparse('Photos/RAW Library/contact-sheets.psd', 1.4 * GB, '2026-01-16T13:15:00Z');
  for (let i = 1; i <= 24; i++) {
    const pad = String(i).padStart(4, '0');
    addSparse(
      `Photos/RAW Library/DSC_${pad}.arw`,
      (55 + (rng() % 85)) * MB,
      `2026-01-${String(1 + (i % 20)).padStart(2, '0')}T11:20:00Z`,
    );
  }
  for (let i = 1; i <= 16; i++) {
    const pad = String(i).padStart(4, '0');
    addSparse(
      `Photos/Exports/IMG_${pad}.jpg`,
      (8 + (rng() % 18)) * MB,
      `2026-01-${String(2 + (i % 19)).padStart(2, '0')}T14:50:00Z`,
    );
  }

  // --- Documents (~4.5 GB) ---
  addSparse('Documents/Reports/annual-deck.key', 2.6 * GB, '2026-01-22T10:05:00Z');
  addSparse('Documents/Reports/brand-guidelines-v5.pdf', 1.2 * GB, '2026-01-18T11:30:00Z');
  for (let i = 1; i <= 18; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Documents/Reports/q${(i % 4) + 1}-summary-${pad}.pdf`,
      (4 + (rng() % 32)) * MB,
      `2026-01-${String(3 + (i % 18)).padStart(2, '0')}T09:45:00Z`,
    );
  }
  for (let i = 1; i <= 10; i++) {
    const pad = String(i).padStart(2, '0');
    addSparse(
      `Documents/Contracts/vendor-agreement-${pad}.pdf`,
      (2 + (rng() % 12)) * MB,
      `2026-01-${String(5 + i).padStart(2, '0')}T16:10:00Z`,
    );
  }

  // Create directories first.
  const dirs = new Set();
  for (const spec of sparseSpecs) {
    dirs.add(path.dirname(path.join(root, spec.relPath)));
  }
  for (const d of dirs) {
    mkdirSync(d, { recursive: true });
  }

  // Materialize sparse files (using `fsutil sparse setflag` on Windows NTFS so no disk space is allocated).
  await runPool(sparseSpecs, 16, async (spec) => {
    const full = path.join(root, spec.relPath);
    const fd = openSync(full, 'w');
    closeSync(fd);
    if (process.platform === 'win32') {
      await execFileAsync('fsutil', ['sparse', 'setflag', full], { windowsHide: true });
    }
    truncateSync(full, spec.size);
    setMtime(root, spec.relPath, spec.isoDate);
  });

  // --- Real non-zero duplicate groups (5 groups, 12 files, ~396 MB written on disk) ---
  const duplicateGroups = [
    {
      seed: 0x11a2b3c4,
      size: 56 * MB,
      copies: [
        { relPath: 'Media/Short Film/teaser-cut-1080p.mp4', isoDate: '2026-01-14T10:15:00Z' },
        { relPath: 'Archives/Work Backups/teaser-cut-1080p-backup.mp4', isoDate: '2026-01-19T14:30:00Z' },
        { relPath: 'Downloads/Exports/teaser-cut-1080p.mp4', isoDate: '2026-01-24T09:05:00Z' },
      ],
    },
    {
      seed: 0x22d4e5f6,
      size: 42 * MB,
      copies: [
        { relPath: 'Audio/Sessions/intro-theme-master.wav', isoDate: '2026-01-10T16:20:00Z' },
        { relPath: 'Downloads/Exports/intro-theme-master.wav', isoDate: '2026-01-22T11:40:00Z' },
      ],
    },
    {
      seed: 0x33f6a7b8,
      size: 28 * MB,
      copies: [
        { relPath: 'Photos/Exports/IMG_2041.jpg', isoDate: '2026-01-08T08:50:00Z' },
        { relPath: 'Downloads/IMG_2041 (1).jpg', isoDate: '2026-01-16T12:15:00Z' },
        { relPath: 'Archives/Personal/IMG_2041.jpg', isoDate: '2026-01-25T17:45:00Z' },
      ],
    },
    {
      seed: 0x44b8c9da,
      size: 19 * MB,
      copies: [
        { relPath: 'Projects/Web App/ui-kit-icons.zip', isoDate: '2026-01-05T13:10:00Z' },
        { relPath: 'Downloads/ui-kit-icons-copy.zip', isoDate: '2026-01-18T19:00:00Z' },
      ],
    },
    {
      seed: 0x55d0e1f2,
      size: 11 * MB,
      copies: [
        { relPath: 'Documents/Reports/quarterly-brief.pdf', isoDate: '2026-01-12T15:00:00Z' },
        { relPath: 'Downloads/quarterly-brief.pdf', isoDate: '2026-01-20T10:30:00Z' },
      ],
    },
  ];

  let realDupBytes = 0;
  let dupFiles = 0;
  for (const group of duplicateGroups) {
    const payload = seededBuffer(group.seed, group.size);
    for (const copy of group.copies) {
      const full = path.join(root, copy.relPath);
      mkdirSync(path.dirname(full), { recursive: true });
      const fd = openSync(full, 'w');
      try {
        writeSync(fd, payload, 0, payload.length, 0);
      } finally {
        closeSync(fd);
      }
      setMtime(root, copy.relPath, copy.isoDate);
      realDupBytes += group.size;
      dupFiles += 1;
    }
  }

  // A folder is as old as the newest file in it. Writing the files gave it the date of the run.
  const newest = new Map();
  for (const { relPath } of [...sparseSpecs, ...duplicateGroups.flatMap((group) => group.copies)]) {
    const { mtimeMs } = statSync(path.join(root, relPath));
    for (let dir = path.posix.dirname(relPath); dir !== '.'; dir = path.posix.dirname(dir)) {
      newest.set(dir, Math.max(newest.get(dir) ?? 0, mtimeMs));
    }
  }
  for (const [dir, time] of newest) utimesSync(path.join(root, dir), time / 1000, time / 1000);

  const totalLogicalBytes =
    sparseSpecs.reduce((sum, s) => sum + s.size, 0) + realDupBytes;
  console.log(
    `Created demo tree at ${root}: ${sparseSpecs.length + dupFiles} files ` +
      `(${(totalLogicalBytes / GB).toFixed(1)} GB logical, ${(realDupBytes / MB).toFixed(0)} MB real duplicate bytes)`,
  );
}

/**
 * Generates the JS source injected via `Page.addScriptToEvaluateOnNewDocument`.
 * Wraps `window.__TAURI_INTERNALS__.invoke` to return privacy-safe workstation fixtures
 * for machine-specific commands while forwarding all scan/treemap/search/duplicate
 * commands to the real Rust backend.
 */
function buildIpcMockScript(demoRoot) {
  return `(() => {
    const DEMO_ROOT = ${JSON.stringify(demoRoot)};
    const GB = ${GB};
    const MB = ${MB};
    const TB = ${1024 ** 4};
    const DAY = ${DAY};
    const NOW = Date.now();
    const DEMO_DRIVE = DEMO_ROOT.slice(0, 2);

    const MOCK_DRIVES = [
      {
        letter: 'C',
        label: 'System',
        fs: 'NTFS',
        total: TB,
        free: Math.round(0.38 * TB),
      },
      {
        letter: DEMO_DRIVE[0],
        label: 'Studio SSD',
        fs: 'NTFS',
        total: 2 * TB,
        free: Math.round(1.20 * TB),
      },
    ];

    const MOCK_USER_FOLDERS = [
      { kind: 'desktop', name: 'Desktop', path: DEMO_DRIVE + '\\\\Desktop' },
      { kind: 'downloads', name: 'Downloads', path: DEMO_ROOT + '\\\\Downloads' },
      { kind: 'documents', name: 'Documents', path: DEMO_ROOT + '\\\\Documents' },
    ];

    /** Earlier scans of one location, the newest first: how many days ago and the size in GB. */
    const pastScans = (target, method, scans) =>
      scans.map(([days, size]) => ({
        target,
        finished_unix_ms: new Date(NOW - days * DAY).setHours(18, (days * 13) % 60),
        bytes: Math.round(size * GB),
        method,
        snapshot: target + ' ' + days,
      }));
    const MOCK_PAST_SCANS = [
      ...pastScans(DEMO_ROOT, 'Walk', [
        [7, 181.4], [14, 174.9], [21, 179.6], [28, 166.3], [35, 158.8], [42, 160.1], [49, 151.7], [56, 147.4],
      ]),
      ...pastScans('C:', 'Mft', [[1, 634.9], [8, 628.2], [15, 641.7], [30, 612.4]]),
      ...pastScans(DEMO_DRIVE, 'Mft', [[1, 819.2], [15, 806.5]]),
    ];

    const BASE_APPS = [
      {
        key: 'visual studio code',
        name: 'Visual Studio Code',
        member_count: 9,
        members: [
          { pid: 4128, memory_bytes: Math.round(1180 * MB), cpu_pct: 2.3 },
          { pid: 4512, memory_bytes: Math.round(690 * MB), cpu_pct: 1.5 },
          { pid: 4896, memory_bytes: Math.round(480 * MB), cpu_pct: 1.1 },
          { pid: 5204, memory_bytes: Math.round(370 * MB), cpu_pct: 0.7 },
          { pid: 5518, memory_bytes: Math.round(290 * MB), cpu_pct: 0.5 },
          { pid: 5832, memory_bytes: Math.round(215 * MB), cpu_pct: 0.3 },
          { pid: 6140, memory_bytes: Math.round(165 * MB), cpu_pct: 0.2 },
          { pid: 6412, memory_bytes: Math.round(125 * MB), cpu_pct: 0.1 },
          { pid: 6784, memory_bytes: Math.round(95 * MB), cpu_pct: 0.1 },
        ],
      },
      {
        key: 'google chrome',
        name: 'Google Chrome',
        member_count: 14,
        extra_mem: Math.round(260 * MB),
        extra_cpu: 0.4,
        members: [
          { pid: 7210, memory_bytes: Math.round(740 * MB), cpu_pct: 1.4 },
          { pid: 7488, memory_bytes: Math.round(520 * MB), cpu_pct: 1.0 },
          { pid: 7716, memory_bytes: Math.round(410 * MB), cpu_pct: 0.8 },
          { pid: 8042, memory_bytes: Math.round(335 * MB), cpu_pct: 0.6 },
          { pid: 8390, memory_bytes: Math.round(255 * MB), cpu_pct: 0.4 },
          { pid: 8612, memory_bytes: Math.round(190 * MB), cpu_pct: 0.3 },
          { pid: 8944, memory_bytes: Math.round(145 * MB), cpu_pct: 0.2 },
          { pid: 9120, memory_bytes: Math.round(110 * MB), cpu_pct: 0.1 },
          { pid: 9416, memory_bytes: Math.round(85 * MB), cpu_pct: 0.1 },
          { pid: 9680, memory_bytes: Math.round(70 * MB), cpu_pct: 0.0 },
        ],
      },
      {
        key: 'rust-analyzer',
        name: 'rust-analyzer',
        member_count: 1,
        members: [
          { pid: 10844, memory_bytes: Math.round(2340 * MB), cpu_pct: 14.6 },
        ],
      },
      {
        key: 'docker desktop',
        name: 'Docker Desktop',
        member_count: 4,
        members: [
          { pid: 3180, memory_bytes: Math.round(1090 * MB), cpu_pct: 4.8 },
          { pid: 3424, memory_bytes: Math.round(410 * MB), cpu_pct: 2.4 },
          { pid: 3692, memory_bytes: Math.round(215 * MB), cpu_pct: 1.1 },
          { pid: 3916, memory_bytes: Math.round(115 * MB), cpu_pct: 0.4 },
        ],
      },
      {
        key: 'figma',
        name: 'Figma',
        member_count: 5,
        members: [
          { pid: 11420, memory_bytes: Math.round(540 * MB), cpu_pct: 1.5 },
          { pid: 11784, memory_bytes: Math.round(320 * MB), cpu_pct: 0.9 },
          { pid: 12016, memory_bytes: Math.round(215 * MB), cpu_pct: 0.5 },
          { pid: 12308, memory_bytes: Math.round(145 * MB), cpu_pct: 0.3 },
          { pid: 12640, memory_bytes: Math.round(95 * MB), cpu_pct: 0.1 },
        ],
      },
      {
        key: 'slack',
        name: 'Slack',
        member_count: 4,
        members: [
          { pid: 13112, memory_bytes: Math.round(420 * MB), cpu_pct: 0.6 },
          { pid: 13468, memory_bytes: Math.round(230 * MB), cpu_pct: 0.3 },
          { pid: 13804, memory_bytes: Math.round(145 * MB), cpu_pct: 0.2 },
          { pid: 14120, memory_bytes: Math.round(85 * MB), cpu_pct: 0.1 },
        ],
      },
      {
        key: 'byteforest',
        name: 'ByteForest',
        member_count: 2,
        members: [
          { pid: 15240, memory_bytes: Math.round(295 * MB), cpu_pct: 1.5 },
          { pid: 15388, memory_bytes: Math.round(115 * MB), cpu_pct: 0.6 },
        ],
      },
      {
        key: 'spotify',
        name: 'Spotify',
        member_count: 3,
        members: [
          { pid: 16420, memory_bytes: Math.round(165 * MB), cpu_pct: 0.5 },
          { pid: 16704, memory_bytes: Math.round(85 * MB), cpu_pct: 0.2 },
          { pid: 16988, memory_bytes: Math.round(50 * MB), cpu_pct: 0.1 },
        ],
      },
    ];

    let overviewTick = 0;

    function buildOverview(sort) {
      const t = overviewTick++;
      const activeSort = sort === 'cpu' ? 'cpu' : 'memory';
      const cpuWave =
        29.0 +
        7.8 * Math.sin(t * 0.28) +
        3.6 * Math.cos(t * 0.67) +
        1.4 * Math.sin(t * 1.19);
      const cpuUsage = Math.round(Math.max(18, Math.min(42, cpuWave)) * 10) / 10;

      const memTotal = 32 * GB;
      const memUsedGb = 19.1 + 0.45 * Math.sin(t * 0.19) + 0.18 * Math.cos(t * 0.53);
      const memUsed = Math.round(memUsedGb * GB);

      const groups = BASE_APPS.map((app, idx) => {
        const cpuFactor = 1 + 0.08 * Math.sin(t * 0.41 + idx * 1.1);
        const members = app.members.map((m, mIdx) => {
          const jitter = 1 + 0.05 * Math.cos(t * 0.37 + idx + mIdx);
          const cpu = Math.round(m.cpu_pct * cpuFactor * jitter * 10) / 10;
          return {
            name: app.name,
            pid: m.pid,
            memory_bytes: m.memory_bytes,
            cpu_pct: cpu,
          };
        });
        members.sort((a, b) =>
          activeSort === 'cpu'
            ? b.cpu_pct - a.cpu_pct || b.memory_bytes - a.memory_bytes || a.pid - b.pid
            : b.memory_bytes - a.memory_bytes || b.cpu_pct - a.cpu_pct || a.pid - b.pid,
        );
        const memSum = members.reduce((s, m) => s + m.memory_bytes, 0) + (app.extra_mem || 0);
        const cpuSum =
          Math.round((members.reduce((s, m) => s + m.cpu_pct, 0) + (app.extra_cpu || 0)) * 10) / 10;
        return {
          key: app.key,
          name: app.name,
          member_count: app.member_count,
          memory_bytes: memSum,
          cpu_pct: cpuSum,
          members: members.slice(0, 10),
        };
      });

      groups.sort((a, b) =>
        activeSort === 'cpu'
          ? b.cpu_pct - a.cpu_pct || b.memory_bytes - a.memory_bytes || a.name.localeCompare(b.name)
          : b.memory_bytes - a.memory_bytes || b.cpu_pct - a.cpu_pct || a.name.localeCompare(b.name),
      );

      return {
        cpu_usage_pct: cpuUsage,
        cpu_brand: 'Workstation 16-Core Processor',
        cpu_cores: 16,
        mem_used_bytes: memUsed,
        mem_total_bytes: memTotal,
        top_groups: groups,
      };
    }

    const mockLog = [];
    window.__bfCaptureMockLog = mockLog;

    let mockSettings = {
      theme: 'dark',
      accent: 'silver',
      background: 'graphite',
      map_palette: 'metals',
      map_color_mode: 'depth',
      density: 'comfortable',
      ui_scale: 100,
      reduce_motion: 'system',
      always_elevated: false,
      exclusions: [],
      include_hidden_by_default: false,
      auto_snapshot_keep: 0,
      overview_refresh_secs: 2,
      overview_pause_hidden: true,
      confirm_before_trash: true,
    };

    function handleMockCommand(cmd, args) {
      if (cmd === 'list_drives') return MOCK_DRIVES.map((d) => ({ ...d }));
      if (cmd === 'is_elevated') return true;
      if (cmd === 'user_folders') return MOCK_USER_FOLDERS.map((f) => ({ ...f }));
      if (cmd === 'list_past_scans') return MOCK_PAST_SCANS;
      if (cmd === 'get_settings') {
        return { settings: { ...mockSettings, exclusions: [...mockSettings.exclusions] }, damaged: false };
      }
      if (cmd === 'set_settings') {
        if (args && args.settings) {
          mockSettings = {
            ...mockSettings,
            ...args.settings,
            exclusions: Array.isArray(args.settings.exclusions)
              ? [...args.settings.exclusions]
              : mockSettings.exclusions,
          };
        }
        return null;
      }
      if (cmd === 'pick_folder') return DEMO_ROOT;
      if (cmd === 'get_system_overview') return buildOverview(args && args.sort);
      return undefined;
    }

    // Tauri 2 freezes window.__TAURI_INTERNALS__ and its .invoke property before page scripts
    // run, but its custom-protocol IPC transport calls window.fetch('http://ipc.localhost/<cmd>').
    // Wrapping window.fetch intercepts only the fixture commands and forwards everything else.
    const origFetch = window.fetch.bind(window);
    const wrappedFetch = function (input, init) {
      const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
      let parsedUrl = null;
      try {
        parsedUrl = new URL(urlStr);
      } catch {
        // Ignore relative/non-URL inputs.
      }
      if (parsedUrl && parsedUrl.hostname.toLowerCase() === 'ipc.localhost') {
        const cmd = decodeURIComponent(parsedUrl.pathname.replace(/^\\/+/, ''));
        let args = {};
        if (init && typeof init.body === 'string' && init.body) {
          try {
            args = JSON.parse(init.body);
          } catch {
            // Non-JSON payload.
          }
        }
        const mocked = handleMockCommand(cmd, args);
        if (mocked !== undefined) {
          mockLog.push(cmd);
          return Promise.resolve(
            new Response(JSON.stringify(mocked), {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                'Tauri-Response': 'ok',
              },
            }),
          );
        }
      }
      return origFetch(input, init);
    };
    wrappedFetch.__bfCaptureWrapped = true;
    window.fetch = wrappedFetch;
  })();`;
}

/** Minimal Chrome DevTools Protocol client over Node 24's built-in WebSocket. */
class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.eventWaiters = new Map();
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const list = this.eventWaiters.get(msg.method);
        if (list && list.length > 0) {
          this.eventWaiters.delete(msg.method);
          for (const resolve of list) resolve(msg.params);
        }
      }
    };
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  once(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for CDP event ${method}`)), timeoutMs);
      const wrapped = (params) => {
        clearTimeout(timer);
        resolve(params);
      };
      const list = this.eventWaiters.get(method) ?? [];
      list.push(wrapped);
      this.eventWaiters.set(method, list);
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          'Runtime.evaluate exception',
      );
    }
    return res.result?.value;
  }

  async waitFor(expression, { timeoutMs = 30000, intervalMs = 150, label = expression } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.evaluate(`Boolean(${expression})`)) return;
      await pause(intervalMs);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  }

  async settle(ms = 800) {
    await pause(ms);
    await this.evaluate(
      'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))',
    );
  }

  async clearHoverAndFocus({ blur = true } = {}) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: -10,
      y: -10,
      button: 'none',
    });
    if (blur) {
      await this.evaluate('document.activeElement?.blur?.()');
    }
    await this.evaluate(
      'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))',
    );
  }

  async screenshot(filePath, { blur = true } = {}) {
    await this.clearHoverAndFocus({ blur });
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    writeFileSync(filePath, buf);
    const sizeKb = (buf.length / 1024).toFixed(1);
    console.log(`Captured ${path.relative(REPO_ROOT, filePath)} (${sizeKb} KB)`);
  }

  close() {
    this.ws.close();
  }
}

async function pickFreePort() {
  const srv = net.createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

function killProcessTree(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  if (process.platform === 'win32' && proc.pid) {
    try {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      return;
    } catch {
      // Fall back to Node kill below.
    }
  }
  try {
    proc.kill('SIGKILL');
  } catch {
    // Ignore if already exited.
  }
}

/** Waits until the DevTools port knows the page of ByteForest. */
async function findPage(port) {
  for (let i = 0; i < 150; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = targets.find((t) => t.type === 'page' && (!exePath || /tauri\.localhost/i.test(t.url)));
      if (page) return page;
    } catch {
      // The DevTools server is not ready yet.
    }
    await pause(200);
  }
  throw new Error('Timed out waiting for the page of ByteForest');
}

async function openSettingsPage(cdp) {
  await cdp.waitFor(`document.querySelector('button[aria-label="Settings"]')`, {
    label: 'Settings button',
  });
  await cdp.evaluate(`document.querySelector('button[aria-label="Settings"]').click()`);
  await cdp.waitFor(`document.querySelector('.settings-page [aria-label="Theme"]')`, {
    label: 'Settings page mounted',
  });
}

async function clickSettingsSegment(cdp, groupLabel, value) {
  const sel = `.settings-page [aria-label=${JSON.stringify(groupLabel)}] button[data-value=${JSON.stringify(String(value))}]`;
  await cdp.waitFor(`document.querySelector(${JSON.stringify(sel)})`, {
    label: `Settings ${groupLabel}=${value}`,
  });
  await cdp.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
}

async function setThemeViaSettings(cdp, targetTheme) {
  const current = await cdp.evaluate('document.documentElement.dataset.theme');
  if (current === targetTheme) return;

  const previousView = await cdp.evaluate(
    `document.querySelector('.sidebar-body .sidebar-item[aria-current="page"]')?.getAttribute('title') || null`,
  );

  await openSettingsPage(cdp);
  await clickSettingsSegment(cdp, 'Theme', targetTheme);
  await cdp.waitFor(`document.documentElement.dataset.theme === ${JSON.stringify(targetTheme)}`, {
    label: `theme=${targetTheme}`,
  });

  if (previousView) {
    await clickSidebarView(cdp, previousView);
  }
  await cdp.evaluate('document.activeElement?.blur?.()');
}

async function clickSidebarView(cdp, title) {
  // The tooltip goes on with the shortcut.
  const sel = `button.sidebar-item[title^=${JSON.stringify(title)}]`;
  await cdp.waitFor(`document.querySelector(${JSON.stringify(sel)})`, { label: `sidebar "${title}"` });
  await cdp.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
}

/** Largest files can be opened as soon as there is a result. */
const SCANNED = `document.querySelector('button.sidebar-item[title^="Largest files"]:not([disabled])')`;

async function selectTreeRow(cdp, name) {
  await cdp.waitFor(
    `[...document.querySelectorAll('.tree-row .name-text')].some((el) => el.textContent.trim() === ${JSON.stringify(name)})`,
    { label: `tree row "${name}"` },
  );
  await cdp.evaluate(`(() => {
    const span = [...document.querySelectorAll('.tree-row .name-text')]
      .find((el) => el.textContent.trim() === ${JSON.stringify(name)});
    span.closest('.tree-row').click();
  })()`);
  await cdp.waitFor(
    `(() => {
      const panel = document.querySelector('.inspector');
      if (!panel || panel.getAttribute('aria-busy') === 'true') return false;
      return panel.querySelector('h2')?.textContent === ${JSON.stringify(name)} && !panel.textContent.includes('Loading file types');
    })()`,
    { label: `inspector showing "${name}"` },
  );
}

/** Presses the button called `name` in a group of the map's toolbar. */
async function pressMapButton(cdp, group, name) {
  await cdp.evaluate(`[...document.querySelectorAll('.map-toolbar [aria-label=${JSON.stringify(group)}] button')]
    .find((button) => button.textContent.trim() === ${JSON.stringify(name)}).click()`);
}

async function captureViewport(cdp, dir, view, width, height, { expectDialog = false } = {}) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, width, height });
  try {
    await cdp.waitFor(`innerWidth === ${width} && innerHeight === ${height}`);
    await cdp.settle(500);
    const assertFits = async () => {
      const problems = await cdp.evaluate(`(() => {
        const issues = [];
        const root = document.documentElement;
        const expectDialog = ${JSON.stringify(expectDialog)};
        const mark = document.querySelector('.sidebar-head .bf-logo')?.getBoundingClientRect();
        const wordmark = document.querySelector('.sidebar-head .caption-name');
        const rail = document.querySelector('.sidebar[data-rail]');
        if (rail ? mark : mark?.width !== 16 || mark.height !== 16) issues.push('sidebar glyph');
        if (wordmark && Math.abs(parseFloat(getComputedStyle(wordmark).fontSize) - 13 * Number(root.dataset.scale) / 100) > 0.1) issues.push('wordmark size');
        if (document.querySelector('.sidebar[data-rail] .caption-name')) issues.push('rail wordmark');
        if (root.scrollWidth > innerWidth) issues.push('horizontal page overflow');
        if (rail) {
          const headToggle = rail.querySelector('.sidebar-head .sidebar-toggle')?.getBoundingClientRect();
          const settingsIcon = rail.querySelector('.settings .sidebar-item svg')?.getBoundingClientRect();
          const bodyIcons = [...rail.querySelectorAll('.sidebar-body .sidebar-item svg')]
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width > 0 && r.height > 0);
          const refCenter = headToggle ? headToggle.x + headToggle.width / 2 : null;
          if (refCenter !== null) {
            for (const r of [...bodyIcons, ...(settingsIcon ? [settingsIcon] : [])]) {
              if (Math.abs(r.x + r.width / 2 - refCenter) > 1.5) {
                issues.push('rail icon misaligned');
                break;
              }
            }
          }
        }
        for (const el of document.querySelectorAll('.caption-buttons button')) {
          const rect = el.getBoundingClientRect();
          if (rect.right > innerWidth || rect.left < 0 || rect.width < 32) {
            issues.push(el.title);
          } else if (
            !expectDialog &&
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') !== el
          ) {
            issues.push(el.title);
          }
        }
        if (expectDialog) {
          const dlg = document.querySelector('dialog[open]');
          if (!dlg) {
            issues.push('missing open dialog');
          } else {
            const r = dlg.getBoundingClientRect();
            if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) {
              issues.push('dialog clipped');
            }
            if (dlg.scrollWidth > dlg.clientWidth + 1) issues.push('dialog horizontal scroll');
          }
        }
        for (const el of document.querySelectorAll(
          '.map-toolbar, .file-toolbar, .category-strip, .overview-grid, .tree-scroll, .matches-scroll, .dupes-panel, .cleanup-content, .suggestions, .queue-scroll, .details-scroll, .settings-page, .settings-content, .files-table .col-size, .copy-date'
        )) {
          if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) issues.push(el.className);
        }
        return issues;
      })()`);
      if (problems.length) throw new Error(`${view} ${width}×${height}: ${problems.join(', ')}`);
    };
    await assertFits();
    await cdp.screenshot(path.join(dir, `${view}-${width}x${height}.png`));
    if (view === 'disk-map' && width === 960) {
      await cdp.waitFor("document.querySelector('.sidebar[data-rail] .sidebar-toggle')");
      await cdp.evaluate("document.querySelector('.sidebar-toggle').click()");
      await cdp.waitFor("document.querySelector('.sidebar:not([data-rail])')");
      await assertFits();
      await cdp.evaluate("document.querySelector('.sidebar-toggle').click()");
    }
  } finally {
    await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);
    await cdp.settle(300);
  }
}

async function checkSettingsKeyboard(cdp) {
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const press = async (key, code, virtualKey) => {
    const args = { key, code, windowsVirtualKeyCode: virtualKey };
    const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined;
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...args, text });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...args });
  };
  const nav = '.settings-nav-item';
  for (const section of ['appearance', 'scanning', 'snapshots', 'overview', 'cleanup', 'about']) {
    await cdp.evaluate(`[...document.querySelectorAll('${nav}')].find(b => b.textContent.toLowerCase() === '${section}').focus()`);
    await press('Enter', 'Enter', 13);
    await cdp.waitFor(`document.activeElement.id === 'settings-heading-${section}'`);
    await press('Tab', 'Tab', 9);
    await cdp.waitFor(`document.activeElement.closest('section')?.id === 'settings-${section}'`);
  }
  const refresh = '#settings-overview [role=radio]';
  await cdp.evaluate(`document.querySelector('${refresh}[aria-checked=true]').focus()`);
  await press('End', 'End', 35);
  await cdp.waitFor(`document.activeElement.dataset.value === '5' && document.activeElement.getAttribute('aria-checked') === 'true'`);
  const reset = '#settings-overview .settings-reset';
  await cdp.evaluate(`document.querySelector('${reset}').focus()`);
  await cdp.waitFor("document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle === 'solid'");
  await press('Enter', 'Enter', 13);
  await cdp.waitFor(`document.querySelector('${refresh}[aria-checked=true]').dataset.value === '2'`);

  const selector = '#settings-scanning [aria-labelledby$="-hidden-label"]';
  await cdp.evaluate(`document.querySelector('${selector}').focus()`);
  await press(' ', 'Space', 32);
  await cdp.waitFor(`document.querySelector('${selector}').getAttribute('aria-checked') === 'true'`);
  await clickSidebarView(cdp, 'Duplicates');
  await cdp.waitFor("document.querySelector('.dupes-panel input[type=checkbox]')?.checked");
  await openSettingsPage(cdp);
  await cdp.evaluate("document.querySelector('#settings-scanning .settings-reset').click()");

  await clickSettingsSegment(cdp, 'Automatic snapshots', 'keep');
  const count = '#settings-snapshots input[type=number]';
  await cdp.evaluate(`document.querySelector('${count}').select()`);
  await cdp.send('Input.insertText', { text: '78' });
  await press('Enter', 'Enter', 13);
  await cdp.waitFor(`document.querySelector('${count}').value === '50'`);
  await clickSettingsSegment(cdp, 'Automatic snapshots', 'off');
  await cdp.evaluate("document.querySelector('.settings-page').scrollTo(0, 0)");
}

async function captureReviewViews(cdp, dir) {
  const capture = async (filename, ready, opts = {}) => {
    await cdp.waitFor(ready, { label: filename });
    await cdp.settle();
    await cdp.screenshot(path.join(dir, filename), opts);
  };
  await setThemeViaSettings(cdp, 'dark');
  await clickSidebarView(cdp, 'Scan history');
  await capture('scan-history.png', "document.querySelector('.past-scans')");
  await captureViewport(cdp, dir, 'scan-history', 960, 640);
  await captureViewport(cdp, dir, 'scan-history', 1366, 768);

  await clickSidebarView(cdp, 'Largest files');
  const checks = '.files-table tbody input[type=checkbox]';
  for (let index = 0; index < 2; index++) {
    const checkbox = `document.querySelectorAll(${JSON.stringify(checks)})[${index}]`;
    await cdp.waitFor(`${checkbox} && !${checkbox}.disabled`);
    await cdp.evaluate(`${checkbox}.click()`);
    await cdp.waitFor(`${checkbox}.checked`);
  }
  await clickSidebarView(cdp, 'Cleanup');
  await capture('cleanup-selected.png', "document.querySelectorAll('.queue-row').length === 2");
  await captureViewport(cdp, dir, 'cleanup', 960, 640);
  await captureViewport(cdp, dir, 'cleanup', 1366, 768);

  await openSettingsPage(cdp);
  await cdp.evaluate(`document.querySelector('.settings-page')?.scrollTo(0, 0)`);
  await capture(
    'settings-appearance-graphite.png',
    "document.querySelector('.settings-page .settings-preview') && document.documentElement.dataset.theme === 'dark'",
  );
  await captureViewport(cdp, dir, 'settings', 960, 640);
  await captureViewport(cdp, dir, 'settings', 1366, 768);

  await clickSettingsSegment(cdp, 'Interface size', 125);
  await cdp.waitFor("document.documentElement.dataset.scale === '125'");
  for (const [name, view] of [
    ['Settings', 'settings'], ['Disk map', 'disk-map'], ['Largest files', 'largest-files'],
    ['Duplicates', 'duplicates'], ['Scan history', 'scan-history'], ['Cleanup', 'cleanup'],
    ['Overview', 'overview'],
  ]) {
    if (name !== 'Settings') await clickSidebarView(cdp, name);
    await captureViewport(cdp, dir, view + '-scale-125', 960, 640);
    await captureViewport(cdp, dir, view + '-scale-125', 1366, 768);
  }
  await openSettingsPage(cdp);
  await clickSettingsSegment(cdp, 'Interface size', 100);
  await cdp.waitFor(`document.documentElement.dataset.scale === '100'`, { label: 'scale=100' });

  // Settings — Appearance in Silver (light theme)
  await clickSettingsSegment(cdp, 'Theme', 'light');
  await cdp.waitFor(`document.documentElement.dataset.theme === 'light'`, { label: 'theme=light' });
  await cdp.evaluate(`document.querySelector('.settings-page')?.scrollTo(0, 0)`);
  await capture(
    'settings-appearance-silver.png',
    "document.documentElement.dataset.theme === 'light' && document.querySelector('.settings-preview')",
  );

  // Settings — Appearance with Copper accent + Carbon background (dark theme)
  await clickSettingsSegment(cdp, 'Theme', 'dark');
  await cdp.waitFor(`document.documentElement.dataset.theme === 'dark'`, { label: 'theme=dark' });
  await clickSettingsSegment(cdp, 'Accent', 'copper');
  await clickSettingsSegment(cdp, 'Background', 'carbon');
  await cdp.waitFor(
    `document.documentElement.dataset.accent === 'copper' && document.documentElement.dataset.bg === 'carbon'`,
    { label: 'accent=copper & bg=carbon' },
  );
  await cdp.evaluate(`document.querySelector('.settings-page')?.scrollTo(0, 0)`);
  await capture(
    'settings-appearance-copper-carbon.png',
    "document.documentElement.dataset.accent === 'copper' && document.documentElement.dataset.bg === 'carbon'",
  );

  // Reset Appearance back to defaults before capturing the context menu shot.
  await cdp.evaluate(`document.querySelector('#settings-appearance .settings-reset')?.click()`);
  await cdp.waitFor(
    `document.documentElement.dataset.accent === 'silver' && document.documentElement.dataset.bg === 'graphite'`,
    { label: 'Appearance reset to defaults' },
  );

  await clickSidebarView(cdp, 'Disk map');
  await selectTreeRow(cdp, 'Projects');
  await cdp.evaluate(`(() => {
    const row = document.querySelector('.tree-row.selected');
    const { left, bottom } = row.getBoundingClientRect();
    row.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: left + 64, clientY: bottom,
    }));
  })()`);
  await capture('context-menu.png', "document.querySelector('.context-menu')");
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  let createdDemo = false;
  let profileDir = null;
  let proc = null;
  let cdp = null;

  try {
    await createDemoTree(DEMO_ROOT);
    createdDemo = true;

    let port = options.attach;
    if (exePath) {
      profileDir = mkdtempSync(path.join(os.tmpdir(), 'bf-capture-'));
      const appDataDir = path.join(profileDir, 'appdata');
      const localAppDataDir = path.join(profileDir, 'localappdata');
      const webviewDir = path.join(profileDir, 'webview');
      mkdirSync(path.join(appDataDir, 'ByteForest'), { recursive: true });
      mkdirSync(localAppDataDir, { recursive: true });
      mkdirSync(webviewDir, { recursive: true });

      // Disable automatic snapshots and auto-elevation inside the temp profile so the
      // app never touches real user app data even through Windows Known Folder APIs.
      writeFileSync(
        path.join(appDataDir, 'ByteForest', 'settings.json'),
        JSON.stringify({ always_elevated: false, exclusions: [], auto_snapshot_keep: 0 }, null, 2),
      );

      port = await pickFreePort();
      console.log(`Launching ${exePath} on CDP port ${port}...`);
      const launchArgs = extraDir ? ['--elevated-attempt'] : ['--elevated-attempt', '--scan', DEMO_ROOT];
      proc = spawn(exePath, launchArgs, {
        windowsHide: false,
        stdio: 'ignore',
        env: {
          ...process.env,
          APPDATA: appDataDir,
          LOCALAPPDATA: localAppDataDir,
          WEBVIEW2_USER_DATA_FOLDER: webviewDir,
          WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
        },
      });
    }

    const page = await findPage(port);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    cdp = new CdpClient(ws);

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    // Inject the IPC fixture wrapper before a clean reload so zero machine data ever enters React state.
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: buildIpcMockScript(DEMO_ROOT),
    });
    await cdp.evaluate('try { localStorage.clear(); } catch {}');

    const loaded = cdp.once('Page.loadEventFired', 20000);
    // The initially hidden WebView can still be displaying about:blank at attachment.
    // Navigate to its advertised app URL explicitly so the fixture script runs there.
    await cdp.send('Page.navigate', { url: page.url });
    await loaded;

    await cdp.waitFor('Boolean(window.fetch && window.fetch.__bfCaptureWrapped)', {
      timeoutMs: 10000,
      label: 'IPC fetch mock active',
    });
    await cdp.waitFor(`document.querySelector('.sidebar')`, { label: 'sidebar mounted' });

    const placement = await cdp.evaluate(`({
      window: [screenX, screenY, outerWidth, outerHeight],
      workArea: [screen.availLeft, screen.availTop, screen.availWidth, screen.availHeight],
      scale: devicePixelRatio,
    })`);
    console.log('Initial window placement:', JSON.stringify(placement));
    await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);

    await cdp.evaluate('document.fonts.ready.then(() => true)');
    if (extraDir) {
      mkdirSync(extraDir, { recursive: true });
      await clickSidebarView(cdp, 'Disk map');
      await cdp.waitFor("document.querySelector('.volume-summary .platter-ring')");
      await cdp.settle();
      await cdp.screenshot(path.join(extraDir, 'welcome.png'));
    }

    // Check whether --scan started automatically after reload; if consumed before reload, use Choose folder… (pick_folder mock).
    let scanStartMethod = '--scan';
    let hasResult = false;
    for (let i = 0; i < 20; i++) {
      hasResult = await cdp.evaluate(`Boolean(${SCANNED})`);
      if (hasResult) break;
      await pause(150);
    }
    if (!hasResult) {
      scanStartMethod = 'pick_folder mock via Choose folder…';
      await cdp.waitFor(`document.querySelector('button[title^="Choose folder…"]')`, {
        label: 'Choose folder button',
      });
      await cdp.evaluate(`document.querySelector('button[title^="Choose folder…"]').click()`);
    }
    console.log(`Scan started via: ${scanStartMethod}`);

    // Wait for scan completion and treemap render.
    try {
      await cdp.waitFor(
        `${SCANNED} && !document.querySelector('button[aria-label="Cancel the running scan"]')`,
        { timeoutMs: 15000, label: 'scan finished' },
      );
    } catch (err) {
      const diag = await cdp.evaluate(`({
        mockLog: window.__bfCaptureMockLog,
        bodyText: document.body.innerText.slice(0, 1000),
        toast: document.querySelector('[role="alert"]')?.textContent || null,
        status: document.querySelector('.statusbar')?.textContent || null,
      })`);
      console.error('Scan wait diagnostics:', JSON.stringify(diag, null, 2));
      throw err;
    }

    if (extraDir) {
      await openSettingsPage(cdp);
      await checkSettingsKeyboard(cdp);
    }

    // 1. Disk map — Treemap (Graphite, Folders color mode, Projects selected)
    await clickSidebarView(cdp, 'Disk map');
    await cdp.waitFor(`document.querySelector('.treemap[data-ready] canvas.treemap-layer')`, {
      label: 'treemap ready',
    });
    await pressMapButton(cdp, 'Map colors', 'Folders');
    await pressMapButton(cdp, 'Disk map', 'Treemap');
    await cdp.waitFor(
      `document.querySelector('.treemap[aria-label="Treemap of the focused folder"][data-ready]')`,
      { label: 'treemap canvas ready' },
    );
    await selectTreeRow(cdp, 'Projects');
    await cdp.evaluate('document.activeElement?.blur?.()');
    await cdp.settle(900);
    await cdp.screenshot(path.join(OUT_DIR, 'disk-map-treemap-graphite.png'));
    if (extraDir) {
      await captureViewport(cdp, extraDir, 'disk-map', 960, 640);
      await captureViewport(cdp, extraDir, 'disk-map', 1280, 800);
      await captureViewport(cdp, extraDir, 'disk-map', 1366, 768);
    }

    // 2. Disk map — Treemap by age (Graphite, Archives selected)
    await pressMapButton(cdp, 'Map colors', 'Age');
    await cdp.waitFor(`document.querySelector('.color-legend ol')`, { label: 'legend of the ages' });
    await selectTreeRow(cdp, 'Archives');
    await cdp.settle(900);
    await cdp.screenshot(path.join(OUT_DIR, 'disk-map-age-graphite.png'));
    await pressMapButton(cdp, 'Map colors', 'Folders');

    // 3. Disk map — Sunburst (Silver, Media selected)
    await setThemeViaSettings(cdp, 'light');
    await pressMapButton(cdp, 'Disk map', 'Sunburst');
    await cdp.waitFor(
      `document.querySelector('.treemap[aria-label="Sunburst chart of the focused folder"][data-ready]')`,
      { label: 'sunburst canvas ready' },
    );
    await selectTreeRow(cdp, 'Media');
    await cdp.evaluate('document.activeElement?.blur?.()');
    await cdp.settle(900);
    await cdp.screenshot(path.join(OUT_DIR, 'disk-map-sunburst-silver.png'));

    // 4. Largest files (Graphite)
    await setThemeViaSettings(cdp, 'dark');
    await clickSidebarView(cdp, 'Largest files');
    await cdp.waitFor(
      `(() => {
        const summary = document.querySelector('.file-status')?.textContent || '';
        const rows = document.querySelectorAll('.files-table tbody tr').length;
        const types = document.querySelectorAll('.category-strip .chip small').length;
        return rows >= 5 && types >= 5 && !summary.includes('Searching');
      })()`,
      { timeoutMs: 15000, label: 'largest files loaded' },
    );
    await cdp.evaluate('document.activeElement?.blur?.()');
    await cdp.settle(800);
    await cdp.screenshot(path.join(OUT_DIR, 'largest-files-graphite.png'));
    if (extraDir) {
      await captureViewport(cdp, extraDir, 'largest-files', 960, 640);
      await captureViewport(cdp, extraDir, 'largest-files', 1366, 768);
    }

    // 5. Duplicates (Graphite, verified BLAKE3 groups, the oldest copy of each is kept)
    await clickSidebarView(cdp, 'Duplicates');
    await cdp.waitFor(
      `(() => {
        const btn = document.querySelector('.dupes-action-buttons button.btn.primary');
        const est = document.querySelector('.dupes-estimate')?.textContent || '';
        return Boolean(btn) && !btn.disabled && !est.includes('Checking candidates');
      })()`,
      { timeoutMs: 15000, label: 'duplicate candidates ready' },
    );
    await cdp.evaluate(`document.querySelector('.dupes-action-buttons button.btn.primary').click()`);
    await cdp.waitFor(
      `(() => {
        const running = Boolean(document.querySelector('.dupes-progress'));
        const groups = document.querySelectorAll('.dupes-groups > li').length;
        return !running && groups >= 4;
      })()`,
      { timeoutMs: 60000, label: 'BLAKE3 duplicate verification complete' },
    );
    await cdp.evaluate(`document.querySelector('.dupes-action-buttons .keep-button').click()`);
    await cdp.waitFor(`document.querySelector('.context-menu')`, { label: 'menu of the copies to keep' });
    await cdp.evaluate(`[...document.querySelectorAll('.context-menu [role=menuitem]')]
      .find((item) => item.textContent.trim() === 'Keep oldest').click()`);
    await cdp.waitFor(`document.querySelector('.selection-bar')`, { label: 'copies selected' });
    await cdp.evaluate('document.activeElement?.blur?.()');
    await cdp.settle(800);
    await cdp.screenshot(path.join(OUT_DIR, 'duplicates-graphite.png'));
    if (extraDir) {
      await captureViewport(cdp, extraDir, 'duplicates', 960, 640);
      await captureViewport(cdp, extraDir, 'duplicates', 1366, 768);
    }

    // 6. Cleanup (Graphite, everything that is safe selected beside the duplicates)
    await clickSidebarView(cdp, 'Cleanup');
    const allSafe = '.suggestion-level > header input[type=checkbox]';
    const queued = "document.querySelectorAll('.queue-row').length";
    await cdp.waitFor(`document.querySelector('${allSafe}')`, { label: 'suggestions' });
    const duplicatesQueued = await cdp.evaluate(queued);
    await cdp.evaluate(`document.querySelector('${allSafe}').click()`);
    await cdp.waitFor(`document.querySelector('${allSafe}').checked && ${queued} > ${duplicatesQueued}`, {
      label: 'suggestions selected',
    });
    await cdp.evaluate(`document.querySelectorAll('.suggestion-level [aria-expanded=false]')
      .forEach((group) => group.click())`);
    await cdp.waitFor(`document.querySelector('.suggestion-row')`, { label: 'suggested items' });
    await cdp.evaluate('document.activeElement?.blur?.()');
    await cdp.settle(800);
    await cdp.screenshot(path.join(OUT_DIR, 'cleanup-graphite.png'));
    // Nothing is selected in the pictures that follow.
    await cdp.evaluate(`document.querySelector('.queue > header button').click()`);
    await cdp.waitFor(`${queued} === 0`, { label: 'selection cleared' });

    // 7. Overview (Graphite, Memory sort, groups collapsed, >= 52s of Load chart history)
    await clickSidebarView(cdp, 'Overview');
    await cdp.waitFor(`document.querySelector('.overview-processes .process-group')`, {
      label: 'Overview processes mounted',
    });
    const vis = await cdp.evaluate('document.visibilityState');
    console.log(`Overview document.visibilityState = ${vis}`);
    if (vis !== 'visible') {
      throw new Error(`Overview page is not visible (visibilityState=${vis}); polling will pause.`);
    }

    // Ensure Memory sort and collapsed groups.
    await cdp.evaluate(`(() => {
      const memBtn = [...document.querySelectorAll('[aria-label="Sort apps by"] button')]
        .find((b) => b.textContent.trim() === 'Memory');
      if (memBtn && memBtn.getAttribute('aria-pressed') !== 'true') memBtn.click();
      for (const btn of document.querySelectorAll('button.process-toggle[aria-expanded="true"]')) {
        btn.click();
      }
    })()`);

    console.log('Waiting ~56s for Overview Load chart to span most of its 60s window...');
    const chartDeadline = Date.now() + 75000;
    let lastLoggedSpan = -1;
    while (Date.now() < chartDeadline) {
      const span = await cdp.evaluate(`(() => {
        const pathEl = document.querySelector('path.load-line.series-cpu');
        if (!pathEl) return 0;
        const d = pathEl.getAttribute('d') || '';
        const xs = [...d.matchAll(/[ML]\\s*([0-9.]+)/g)].map((m) => Number(m[1]));
        if (xs.length < 2) return 0;
        return Math.round(xs[xs.length - 1] - xs[0]);
      })()`);
      if (span >= lastLoggedSpan + 100) {
        console.log(`  Load chart CPU span: ${span}/600 px`);
        lastLoggedSpan = span;
      }
      if (span >= 520) break; // >= 52 seconds of the 60s window
      await pause(1000);
    }
    const finalSpan = await cdp.evaluate(`(() => {
      const d = document.querySelector('path.load-line.series-cpu')?.getAttribute('d') || '';
      const xs = [...d.matchAll(/[ML]\\s*([0-9.]+)/g)].map((m) => Number(m[1]));
      return xs.length >= 2 ? Math.round(xs[xs.length - 1] - xs[0]) : 0;
    })()`);
    console.log(`  Final Load chart CPU span: ${finalSpan}/600 px`);
    if (finalSpan < 500) {
      throw new Error(`Load chart span too narrow (${finalSpan}/600 px)`);
    }

    await cdp.evaluate(`document.querySelector('.overview-scroll')?.scrollTo(0, 0)`);
    await cdp.evaluate('document.activeElement?.blur?.()');
    await cdp.settle(800);
    await cdp.screenshot(path.join(OUT_DIR, 'overview-graphite.png'));
    if (extraDir) {
      await captureViewport(cdp, extraDir, 'overview', 960, 640);
      await captureViewport(cdp, extraDir, 'overview', 1366, 768);
    }

    // 8. Overview CPU (Silver, CPU sort, Docker Desktop ×4 expanded, scrolled so Top apps card is fully visible)
    await setThemeViaSettings(cdp, 'light');
    await cdp.evaluate(`(() => {
      const cpuBtn = [...document.querySelectorAll('[aria-label="Sort apps by"] button')]
        .find((b) => b.textContent.trim() === 'CPU');
      cpuBtn.click();
    })()`);
    await cdp.waitFor(
      `(() => {
        const first = document.querySelector('.overview-processes .process-label')?.textContent?.trim();
        return first === 'rust-analyzer';
      })()`,
      { timeoutMs: 10000, label: 'CPU sort applied' },
    );
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button.process-toggle')]
        .find((b) => b.querySelector('.process-label')?.textContent?.trim() === 'Docker Desktop');
      if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
    })()`);
    await cdp.waitFor(`document.querySelectorAll('.process-members .process-member').length === 4`, {
      label: 'Docker Desktop 4 member rows expanded',
    });

    // Scroll Overview minimally if Top apps card overflows the bottom of the scroll container.
    await cdp.evaluate(`(() => {
      const scrollEl = document.querySelector('.overview-scroll');
      const card = document.querySelector('.overview-processes');
      if (!scrollEl || !card) return;
      const sRect = scrollEl.getBoundingClientRect();
      const cRect = card.getBoundingClientRect();
      if (cRect.bottom > sRect.bottom) {
        scrollEl.scrollTop += Math.ceil(cRect.bottom - sRect.bottom);
      }
    })()`);
    await cdp.evaluate('document.activeElement?.blur?.()');
    await cdp.settle(900);
    await cdp.screenshot(path.join(OUT_DIR, 'overview-cpu-silver.png'));

    // 9. Scan history (Silver)
    await clickSidebarView(cdp, 'Scan history');
    await cdp.waitFor(`document.querySelector('.past-scans .trend-line')`, { label: 'chart of the scans' });
    await cdp.settle(800);
    await cdp.screenshot(path.join(OUT_DIR, 'scan-history-silver.png'));

    if (extraDir) await captureReviewViews(cdp, extraDir);

    const mockSummary = await cdp.evaluate(`(() => {
      const counts = {};
      for (const cmd of (window.__bfCaptureMockLog || [])) {
        counts[cmd] = (counts[cmd] || 0) + 1;
      }
      return counts;
    })()`);
    console.log('Mocked IPC call counts:', mockSummary);

    // Quick sanity report on captured PNG sizes.
    for (const file of [
      'disk-map-treemap-graphite.png',
      'disk-map-age-graphite.png',
      'disk-map-sunburst-silver.png',
      'overview-graphite.png',
      'overview-cpu-silver.png',
      'largest-files-graphite.png',
      'duplicates-graphite.png',
      'cleanup-graphite.png',
      'scan-history-silver.png',
    ]) {
      const full = path.join(OUT_DIR, file);
      const bytes = statSync(full).size;
      console.log(`  ${file}: ${bytes} bytes (${(bytes / 1024).toFixed(1)} KB)`);
    }
    if (extraDir && proc) {
      await openSettingsPage(cdp);
      await cdp.waitFor("document.querySelector('.settings-page .quit-row')");
      // Let evaluate return before the WebView goes away.
      await cdp.evaluate("setTimeout(() => document.querySelector('.settings-page .quit-row').click(), 50)");
      for (let i = 0; i < 50 && proc.exitCode === null; i++) await pause(100);
      if (proc.exitCode !== 0) throw new Error('Quit ByteForest did not exit the demo app cleanly');
      console.log('Settings quit the packaged app with exit code 0');
    }
  } finally {
    if (cdp) {
      try {
        cdp.close();
      } catch {
        // Ignore close errors.
      }
    }
    killProcessTree(proc);
    await pause(500);
    if (profileDir && existsSync(profileDir)) {
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 15, retryDelay: 250 });
      console.log(`Removed temp profile: ${profileDir}`);
    }
    if (createdDemo && existsSync(DEMO_ROOT)) {
      rmSync(DEMO_ROOT, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
      console.log(`Removed demo folder: ${DEMO_ROOT}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
