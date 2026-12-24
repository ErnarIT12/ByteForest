import { describe, expect, it } from 'vitest';
import type { UserFolder, VolumeSummary } from './api';
import { FolderOpen, HardDrive, House } from './components/Icon';
import { locationScanned, locationsOf } from './locations';

const GB = 1024 ** 3;
const drives: VolumeSummary[] = [
  { path: '/Users/me', label: 'Home folder', fs: '', total: 0, free: 0 },
  { letter: 'C', label: 'System', fs: 'NTFS', total: 100 * GB, free: 25 * GB },
];
const folders: UserFolder[] = [{ kind: 'downloads', name: 'Downloads', path: 'C:\\Users\\me\\Downloads' }];

describe('locationsOf', () => {
  it('names drives and folders and tells how full a drive is', () => {
    const [home, system, downloads] = locationsOf(drives, folders, 'C');
    expect(home).toMatchObject({ value: '/Users/me', name: 'Home folder', detail: '', used: null, icon: House });
    expect(system).toMatchObject({ value: 'C', name: 'C: System', detail: '25.0 GB free', used: 0.75 });
    expect(downloads).toMatchObject({ value: 'C:\\Users\\me\\Downloads', name: 'Downloads', used: null });
  });

  it('has a letter for every drive, which tells them apart where only the icon fits', () => {
    const volumes: VolumeSummary[] = [
      ...drives,
      { path: '/Volumes/backup', label: 'backup', fs: 'apfs', total: 100 * GB, free: 1 },
      { path: '/', label: '', fs: 'ext4', total: 100 * GB, free: 1 },
    ];
    expect(locationsOf(volumes, folders, 'D:\\Data\\old').map(({ name, mark }) => [name, mark])).toEqual([
      ['Home folder', ''], ['C: System', 'C'], ['backup', 'B'], ['/', '/'], ['Downloads', ''], ['old', ''],
    ]);
  });

  it('adds a folder that was chosen, once', () => {
    expect(locationsOf(drives, folders, 'D:\\Data\\old').at(-1))
      .toMatchObject({ value: 'D:\\Data\\old', name: 'old', title: 'D:\\Data\\old' });
    expect(locationsOf(drives, folders, 'C:\\Users\\me\\Downloads')).toHaveLength(3);
    expect(locationsOf([], [], null)).toEqual([]);
  });
});

describe('locationScanned', () => {
  const named = (target: string) => locationScanned(target, drives, folders);

  it('finds the drive or folder that was scanned', () => {
    expect(named('C:')).toMatchObject({ name: 'C: System', icon: HardDrive, isFolder: false });
    expect(named('/users/me')).toMatchObject({ name: 'Home folder', icon: House, isFolder: true });
    expect(named('c:\\users\\me\\downloads')).toMatchObject({ name: 'Downloads', isFolder: true });
  });

  it('has a name for a place that is not there now', () => {
    expect(named('F:')).toMatchObject({ name: 'F:', icon: HardDrive, isFolder: false });
    expect(named('D:\\Data\\old')).toMatchObject({ name: 'old', icon: FolderOpen, isFolder: true });
  });
});
