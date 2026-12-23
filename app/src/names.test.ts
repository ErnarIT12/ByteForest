import { describe, expect, it } from 'vitest';
import { folderOf, shortenPath, spellControls, splitPath } from './names';

describe('spellControls', () => {
  it('leaves ordinary names of any script alone', () => {
    for (const name of ['report.pdf', 'отчёт (1).txt', 'תמונה.png', '👩‍💻.txt', 'می‌خواهم.doc', 'a b']) {
      expect(spellControls(name)).toBe(name);
    }
  });

  it('spells out what would turn the name around or hide in it', () => {
    expect(spellControls('photo\u202Egnp.exe')).toBe('photo[U+202E]gnp.exe');
    expect(spellControls('\u2067a\u2069')).toBe('[U+2067]a[U+2069]');
    expect(spellControls('a\nb\tc\u0000')).toBe('a[U+000A]b[U+0009]c[U+0000]');
    expect(spellControls('set\u200Bup\u2060.exe\uFEFF')).toBe('set[U+200B]up[U+2060].exe[U+FEFF]');
    expect(spellControls('a\u2028b')).toBe('a[U+2028]b');
  });
});

describe('folderOf', () => {
  it('names the folder of an entry without the separator, unless that is the root itself', () => {
    expect(folderOf('/home/me/a.txt')).toBe('/home/me');
    expect(folderOf('/home/a.txt')).toBe('/home');
    expect(folderOf('/a.txt')).toBe('/');
    expect(folderOf('C:\\Users\\me\\a.txt')).toBe('C:\\Users\\me');
    expect(folderOf('C:\\Data\\a.txt')).toBe('C:\\Data');
    expect(folderOf('C:\\a.txt')).toBe('C:\\');
  });
});

describe('shortenPath', () => {
  it('keeps a path that fits', () => {
    expect(shortenPath('/home/me/app', 12)).toBe('/home/me/app');
  });

  it('keeps the end of a longer one, cut between two folders', () => {
    expect(shortenPath('/home/me/projects/app/target', 20)).toBe('…/app/target');
    expect(shortenPath('/home/me/projects/app/target', 21)).toBe('…/projects/app/target');
    expect(shortenPath('C:\\Users\\me\\projects\\app\\target', 15)).toBe('…\\app\\target');
  });

  it('never cuts the name itself', () => {
    expect(shortenPath('/home/a-very-long-name.iso', 10)).toBe('…/a-very-long-name.iso');
    expect(shortenPath('a-very-long-name.iso', 10)).toBe('a-very-long-name.iso');
  });

  it('takes a backslash for a part of the name where folders are parted by slashes', () => {
    expect(shortenPath('/home/me/one\\two\\three', 12)).toBe('…/one\\two\\three');
  });
});

describe('splitPath', () => {
  it('parts the name and the folder it is in from what comes before them', () => {
    expect(splitPath('/home/me/projects/api/target'))
      .toEqual({ head: '/home/me/projects/', parent: 'api/', name: 'target' });
    expect(splitPath('C:\\Users\\me\\Downloads\\a.iso'))
      .toEqual({ head: 'C:\\Users\\me\\', parent: 'Downloads\\', name: 'a.iso' });
  });

  it('has no beginning in a short path', () => {
    expect(splitPath('/tmp/a')).toEqual({ head: '', parent: '/tmp/', name: 'a' });
    expect(splitPath('/tmp')).toEqual({ head: '', parent: '/', name: 'tmp' });
    expect(splitPath('C:\\hiberfil.sys')).toEqual({ head: '', parent: 'C:\\', name: 'hiberfil.sys' });
    expect(splitPath('name')).toEqual({ head: '', parent: '', name: 'name' });
    expect(splitPath('')).toEqual({ head: '', parent: '', name: '' });
  });
});
