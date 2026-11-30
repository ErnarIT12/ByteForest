// Scans tracked text files for accidental personal data and private-key headers.
// Zero dependencies; intended for both local pre-commit checks and CI.
//
// Usage:
//   node scripts/check-privacy.mjs              # scan all git-tracked text files
//   node scripts/check-privacy.mjs <file> ...   # scan specific files
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BINARY_EXTENSIONS = new Set([
  '.7z', '.bfsnap', '.bmp', '.dll', '.dmg', '.eot', '.exe', '.gif', '.gz',
  '.icns', '.ico', '.jpeg', '.jpg', '.msi', '.otf', '.pdf', '.png', '.tar',
  '.ttf', '.webp', '.woff', '.woff2', '.zip',
]);

// Fictional demo/test usernames already used in docs and unit tests, plus
// non-personal OS-built-in profile directories.
const ALLOWED_WINDOWS_USERS = new Set(['me', 'public', 'default', 'b.txt']);
const ALLOWED_MAC_USERS = new Set(['me', 'shared']);

// Project contact emails explicitly allowed (SECURITY.md and CODE_OF_CONDUCT.md
// currently use GitHub private advisories and profiles with no email addresses).
const ALLOWLISTED_EMAILS = new Set();

const PLACEHOLDER_RE = /^(?:<[^<>]+>|%[^%\s]+%|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|\.{2,3})$/;
const SINGLE_LETTER_RE = /^[a-z]$/i;
const RETINA_ASSET_RE = /^\d+x\.(?:png|jpe?g|webp|gif|svg|ico)$/i;

const WINDOWS_USER_PATH_RE =
  /(?<![A-Za-z0-9_])[A-Za-z]:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/)(<[^<>]+>|%[^%\s]+%|[^\s"'`<>|;:,()[\]{}\/\\]+)/gi;

const MAC_USER_PATH_RE =
  /(?:^|[\s"'`(,=:\[])(?<!(?:^|[^A-Za-z0-9_])[A-Za-z]:)\/Users\/(<[^<>]+>|[^\s"'`<>|;:,()[\]{}\/\\]+)/g;

const EMAIL_RE =
  /(?<![A-Za-z0-9._%+-/])([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})(?![A-Za-z0-9._%+-])/g;

const PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/;

export function isAllowedWindowsUser(name) {
  if (!name) return true;
  if (PLACEHOLDER_RE.test(name)) return true;
  if (SINGLE_LETTER_RE.test(name)) return true;
  return ALLOWED_WINDOWS_USERS.has(name.toLowerCase());
}

export function isAllowedMacUser(name) {
  if (!name) return true;
  if (PLACEHOLDER_RE.test(name)) return true;
  return ALLOWED_MAC_USERS.has(name.toLowerCase());
}

export function isAllowedEmail(email) {
  const lower = email.toLowerCase();
  const at = lower.lastIndexOf('@');
  if (at <= 0) return true;
  const domain = lower.slice(at + 1);
  if (RETINA_ASSET_RE.test(domain)) return true;
  if (lower === 'noreply@github.com') return true;
  if (domain === 'users.noreply.github.com') return true;
  return ALLOWLISTED_EMAILS.has(lower);
}

export function isBinaryBuffer(buf) {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

/**
 * Scans text content and returns a list of privacy findings.
 * Messages avoid echoing raw sensitive values so CI logs do not amplify leaks.
 */
export function scanText(text, filePath = '<input>') {
  const findings = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    WINDOWS_USER_PATH_RE.lastIndex = 0;
    for (const match of line.matchAll(WINDOWS_USER_PATH_RE)) {
      const user = match[1];
      if (!isAllowedWindowsUser(user)) {
        findings.push({
          file: filePath,
          line: lineNo,
          rule: 'windows-profile-path',
          message: 'Windows user profile path with non-placeholder username (use <you> or %USERPROFILE%)',
        });
      }
    }

    MAC_USER_PATH_RE.lastIndex = 0;
    for (const match of line.matchAll(MAC_USER_PATH_RE)) {
      const user = match[1];
      if (!isAllowedMacUser(user)) {
        findings.push({
          file: filePath,
          line: lineNo,
          rule: 'macos-profile-path',
          message: 'macOS /Users/<name> path with non-placeholder username (use <you> or ~)',
        });
      }
    }

    EMAIL_RE.lastIndex = 0;
    for (const match of line.matchAll(EMAIL_RE)) {
      const email = match[1];
      if (!isAllowedEmail(email)) {
        findings.push({
          file: filePath,
          line: lineNo,
          rule: 'email',
          message: 'non-noreply email address detected (use a GitHub noreply address)',
        });
      }
    }

    if (PRIVATE_KEY_RE.test(line)) {
      findings.push({
        file: filePath,
        line: lineNo,
        rule: 'private-key',
        message: 'private-key PEM header detected',
      });
    }
  }

  return findings;
}

function getTrackedFiles(repoRoot) {
  const out = execFileSync('git', ['ls-files', '-z'], {
    cwd: repoRoot,
    encoding: 'buffer',
  });
  return out
    .toString('utf8')
    .split('\0')
    .filter((entry) => entry.length > 0);
}

export function scanFiles(repoRoot, relPaths) {
  const findings = [];
  let scannedCount = 0;

  for (const relPath of relPaths) {
    const ext = path.extname(relPath).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) continue;

    const absPath = path.resolve(repoRoot, relPath);
    if (!existsSync(absPath)) continue;

    const st = statSync(absPath);
    if (!st.isFile()) continue;

    const buf = readFileSync(absPath);
    if (isBinaryBuffer(buf)) continue;

    scannedCount += 1;
    findings.push(...scanText(buf.toString('utf8'), relPath.replace(/\\/g, '/')));
  }

  return { findings, scannedCount };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const cliArgs = process.argv.slice(2);
  const targets = cliArgs.length > 0 ? cliArgs : getTrackedFiles(repoRoot);
  const { findings, scannedCount } = scanFiles(repoRoot, targets);

  if (findings.length > 0) {
    for (const f of findings) {
      console.error(`${f.file}:${f.line}: [${f.rule}] ${f.message}`);
    }
    console.error(
      `\nPrivacy check failed with ${findings.length} finding(s) across ${scannedCount} text file(s).`,
    );
    process.exit(1);
  }

  console.log(`Privacy check passed (${scannedCount} tracked text files scanned).`);
}
