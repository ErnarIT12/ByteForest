import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CleanupGroup } from './api';

const api = vi.hoisted(() => ({ cleanupSuggestions: vi.fn() }));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import { useSuggestions } from './cleanupSuggestions';

const groups = (bytes: number): CleanupGroup[] => [
  { rule: 'temp_files', level: 'safe', bytes, count: 1, items: [], ids: [1] },
];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const shown = () => useSuggestions.getState();

beforeEach(() => {
  vi.resetAllMocks();
  useSuggestions.setState(useSuggestions.getInitialState(), true);
});

describe('suggestions for the shown result', () => {
  it('are asked for once per state of the tree', async () => {
    api.cleanupSuggestions.mockResolvedValue(groups(1));
    shown().load(1, 5);
    shown().load(1, 5);
    expect(shown().groups).toBeNull();
    await settle();
    expect(api.cleanupSuggestions).toHaveBeenCalledExactlyOnceWith(1);
    expect(shown().groups).toEqual(groups(1));
  });

  it('stay on screen while they are read again after something was removed', async () => {
    api.cleanupSuggestions.mockResolvedValueOnce(groups(9)).mockResolvedValueOnce(groups(4));
    shown().load(1, 5);
    await settle();
    shown().load(1, 6);
    expect(shown().groups).toEqual(groups(9));
    await settle();
    expect(shown().groups).toEqual(groups(4));
  });

  it('never show those of another result', async () => {
    let first: (value: CleanupGroup[]) => void = () => {};
    api.cleanupSuggestions
      .mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }))
      .mockResolvedValueOnce(groups(2));
    shown().load(1, 5);
    shown().load(2, 6);
    await settle();
    first(groups(1));
    await settle();
    expect(shown().groups).toEqual(groups(2));
    api.cleanupSuggestions.mockResolvedValueOnce(groups(3));
    shown().load(3, 7);
    expect(shown().groups).toBeNull();
  });

  it('say why they cannot be shown, and are asked for again on request', async () => {
    api.cleanupSuggestions.mockRejectedValueOnce(new Error('scan results have changed')).mockResolvedValueOnce(groups(1));
    shown().load(1, 5);
    await settle();
    expect(shown()).toMatchObject({ groups: null, error: 'scan results have changed' });
    shown().retry();
    expect(shown().error).toBeNull();
    await settle();
    expect(shown().groups).toEqual(groups(1));
  });

  it('remember which groups are open, also after a removal, but not for another result', async () => {
    api.cleanupSuggestions.mockResolvedValue(groups(1));
    shown().load(1, 5);
    shown().toggle('temp_files');
    shown().toggle('ai_models');
    shown().toggle('ai_models');
    expect([...shown().open]).toEqual(['temp_files']);
    shown().load(1, 6);
    expect([...shown().open]).toEqual(['temp_files']);
    shown().load(2, 7);
    expect(shown().open.size).toBe(0);
  });
});
