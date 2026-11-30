import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isAllowedEmail,
  isAllowedMacUser,
  isAllowedWindowsUser,
  isBinaryBuffer,
  scanText,
} from './check-privacy.mjs';

// Construct synthetic sensitive fixtures dynamically so this test file never contains
// literal paths, emails, or PEM headers that scanners would flag.
const winPath = (...parts) => parts.join('\\');
const winEscapedPath = (...parts) => parts.join('\\\\');
const emailOf = (local, domain) => `${local}@${domain}`;
const keyHeader = (kind) => `-----${'BEGIN'} ${kind ? `${kind} ` : ''}${'PRIVATE KEY'}-----`;

describe('Windows profile path detection', () => {
  it('flags real-looking Windows user profile paths', () => {
    const samples = [
      winPath('C:', 'Users', 'alice', 'Documents'),
      winPath('D:', 'Users', 'JohnDoe', 'Desktop', 'file.txt'),
      winEscapedPath('C:', 'Users', 'bob', 'AppData', 'Roaming'),
      ['C:', 'Users', 'charlie', 'repo'].join('/'),
    ];
    for (const sample of samples) {
      const findings = scanText(`path = "${sample}"`, 'sample.txt');
      assert.equal(findings.length, 1, `expected finding for ${sample}`);
      assert.equal(findings[0].rule, 'windows-profile-path');
    }
  });

  it('allows documented placeholders and synthetic test fixtures', () => {
    const allowed = [
      winPath('C:', 'Users', '<you>', 'Desktop'),
      winPath('C:', 'Users', '%USERNAME%', 'AppData'),
      winPath('C:', 'Users', '%USERPROFILE%'),
      winPath('C:', 'Users', '...', 'project'),
      winPath('C:', 'Users', '..', 'Windows'),
      winPath('C:', 'Users', 'me', 'My Documents'),
      winPath('C:', 'Users', 'x', 'AppData', 'Roaming'),
      winPath('C:', 'Users', 'Public', 'Documents'),
      winPath('C:', 'Users', 'b.txt'),
      '%USERPROFILE%\\AppData',
    ];
    for (const sample of allowed) {
      const findings = scanText(`example: ${sample}`, 'doc.md');
      assert.equal(findings.length, 0, `unexpected finding for ${sample}`);
    }
  });

  it('validates helper allowlist directly', () => {
    assert.equal(isAllowedWindowsUser('<you>'), true);
    assert.equal(isAllowedWindowsUser('...'), true);
    assert.equal(isAllowedWindowsUser('alice'), false);
  });
});

describe('macOS profile path detection', () => {
  it('flags real-looking macOS home paths', () => {
    const samples = [
      ['/Users', 'alice', 'Documents'].join('/'),
      `path = "${['/Users', 'bob', 'Library', 'Logs'].join('/')}"`,
      `(${['/Users', 'jdoe'].join('/')})`,
    ];
    for (const sample of samples) {
      const findings = scanText(sample, 'sample.txt');
      assert.equal(findings.length, 1, `expected finding for ${sample}`);
      assert.equal(findings[0].rule, 'macos-profile-path');
    }
  });

  it('allows placeholders, Shared, and repo demo name me', () => {
    const allowed = [
      '/Users/<you>/Library/Caches',
      '/Users/.../Documents',
      '/Users/me/Library/Caches',
      '/Users/me',
      '/Users/Shared/App',
      'https://example.invalid/Users/alice/docs',
    ];
    for (const sample of allowed) {
      const findings = scanText(sample, 'doc.md');
      assert.equal(findings.length, 0, `unexpected finding for ${sample}`);
    }
  });

  it('validates helper allowlist directly', () => {
    assert.equal(isAllowedMacUser('me'), true);
    assert.equal(isAllowedMacUser('<you>'), true);
    assert.equal(isAllowedMacUser('alice'), false);
  });
});

describe('Email address detection', () => {
  it('flags personal and non-allowlisted emails', () => {
    const samples = [
      emailOf('alice', 'example.com'),
      emailOf('dev.user+tag', 'corp.org'),
      `Contact: ${emailOf('someone', 'mail.net')}`,
    ];
    for (const sample of samples) {
      const findings = scanText(sample, 'sample.md');
      assert.equal(findings.length, 1, `expected finding for ${sample}`);
      assert.equal(findings[0].rule, 'email');
    }
  });

  it('allows GitHub noreply emails, Retina asset names, and versioned packages', () => {
    const allowed = [
      emailOf('12345+octocat', 'users.noreply.github.com'),
      emailOf('dependabot[bot]', 'users.noreply.github.com'),
      emailOf('noreply', 'github.com'),
      '"icons/128x128@2x.png"',
      'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
      '@fontsource-variable/geist',
      'pkg@1.2.3',
    ];
    for (const sample of allowed) {
      const findings = scanText(sample, 'sample.txt');
      assert.equal(findings.length, 0, `unexpected finding for ${sample}`);
    }
  });

  it('validates helper allowlist directly', () => {
    assert.equal(isAllowedEmail(emailOf('noreply', 'github.com')), true);
    assert.equal(isAllowedEmail(emailOf('user', 'users.noreply.github.com')), true);
    assert.equal(isAllowedEmail(emailOf('alice', 'example.com')), false);
  });
});

describe('Private-key header detection', () => {
  it('flags PEM private key headers', () => {
    const samples = [
      keyHeader(''),
      keyHeader('RSA'),
      keyHeader('EC'),
      keyHeader('OPENSSH'),
      keyHeader('ENCRYPTED'),
      `-----${'BEGIN'} PGP ${'PRIVATE KEY'} BLOCK-----`,
    ];
    for (const sample of samples) {
      const findings = scanText(sample, 'key.txt');
      assert.equal(findings.length, 1, `expected finding for header`);
      assert.equal(findings[0].rule, 'private-key');
    }
  });

  it('ignores normal public certificates and prose', () => {
    const allowed = [
      '-----BEGIN CERTIFICATE-----',
      'Never commit private keys to the repository.',
    ];
    for (const sample of allowed) {
      const findings = scanText(sample, 'doc.md');
      assert.equal(findings.length, 0);
    }
  });
});

describe('Binary detection', () => {
  it('detects NUL bytes as binary', () => {
    assert.equal(isBinaryBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00])), true);
    assert.equal(isBinaryBuffer(Buffer.from('plain utf-8 text\n', 'utf8')), false);
  });
});
