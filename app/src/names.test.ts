import { describe, expect, it } from 'vitest';
import { folderOf, joinPath, sharedFolders, shortName, spellControls, splitPath } from './names';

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

describe('shortName', () => {
  it('leaves out the middle of a long name, so that a sentence with it keeps to a line', () => {
    expect(shortName('holiday.mp4')).toBe('holiday.mp4');
    const long = `Quarterly report ${'very '.repeat(20)}final (2).docx`;
    expect(shortName(long)).toBe('Quarterly report very ve… final (2).docx');
    expect(shortName(long)).toHaveLength(40);
    // Cutting this one would not make it any shorter.
    expect(shortName('a'.repeat(40))).toBe('a'.repeat(40));
    expect([...shortName('🌲'.repeat(60))]).toEqual([...'🌲'.repeat(24), '…', ...'🌲'.repeat(15)]);
  });

  it('spells out what is invisible', () => {
    expect(shortName('photo\u202Egnp.exe')).toBe('photo[U+202E]gnp.exe');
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

describe('joinPath', () => {
  it('writes a path the way the scanned system does', () => {
    expect(joinPath(['C:', 'Users', 'me'])).toBe('C:\\Users\\me');
    expect(joinPath(['C:\\', 'Users'])).toBe('C:\\Users');
    expect(joinPath(['/', 'home', 'me'])).toBe('/home/me');
    expect(joinPath(['/home/me', 'a\\b'])).toBe('/home/me/a\\b');
    expect(joinPath(['C:'])).toBe('C:');
  });
});

describe('sharedFolders', () => {
  const shared = (...paths: string[]) => paths[0]?.slice(0, sharedFolders(paths));

  it('is the beginning that all paths have in common, in whole folders', () => {
    expect(shared('/home/me/lib1/target', '/home/me/lib2/target')).toBe('/home/me/');
    expect(shared('C:\\Data\\old\\a.zip', 'C:\\Data\\old copy\\a.zip', 'C:\\Data\\a.zip')).toBe('C:\\Data\\');
    expect(shared('/a/x', '/b/x')).toBe('/');
    expect(shared('C:\\', 'C:\\a')).toBe('C:\\');
  });

  it('leaves the last name out, so that something is left to tell', () => {
    expect(shared('/home/me/a', '/home/me/a')).toBe('/home/me/');
    expect(shared('/home/me/a', '/home/me/a/b')).toBe('/home/me/');
    expect(sharedFolders([])).toBe(0);
  });
});
