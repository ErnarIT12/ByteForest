import { expect, it } from 'vitest';
import { File, FileImage, FileMusic, FileVideo, Folder } from 'lucide-react';
import { fileGlyph } from './FileKindIcon';

it('recognizes mixed-case extensions and respects directories and extensionless files', () => {
  expect(fileGlyph('clip.Mp4', false)).toBe(FileVideo);
  expect(fileGlyph('clip.mp4', true)).toBe(Folder);
  expect(fileGlyph('mp4', false)).toBe(File);
});

it('knows the pictures and recordings of cameras', () => {
  for (const name of ['DSC0042.ARW', 'IMG_0001.CR3', 'photo.dng', 'photo.heic', 'poster.psd']) {
    expect(fileGlyph(name, false), name).toBe(FileImage);
  }
  expect(fileGlyph('clip.mxf', false)).toBe(FileVideo);
  expect(fileGlyph('voice.m4a', false)).toBe(FileMusic);
});
