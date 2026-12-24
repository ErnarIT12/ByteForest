import { describe, expect, it, vi } from 'vitest';
import { AGE_LIMITS } from '../age';
import { strings } from '../strings';
import { sizesIn } from './useLegendSizes';

const api = vi.hoisted(() => ({ folderAges: vi.fn(), folderBreakdown: vi.fn() }));
vi.mock('../api', () => api);

describe('sizesIn', () => {
  it('has the bytes of every type', async () => {
    api.folderBreakdown.mockResolvedValue({ categories: [{ category: 'video', bytes: 7, files: 1 }, { category: 'other', bytes: 0, files: 0 }] });
    expect(await sizesIn('category', 3, 9)).toEqual({ video: 7, other: 0 });
    expect(api.folderBreakdown).toHaveBeenCalledExactlyOnceWith(3, 9, 1);
  });

  it('has the bytes of every age, by the same limits as the colors', async () => {
    const steps = strings.ageSteps.map((_, step) => step * 10);
    api.folderAges.mockResolvedValue({ steps, unknown: 4 });
    expect(await sizesIn('age', 3, 9)).toEqual({ 0: 0, 1: 10, 2: 20, 3: 30, 4: 40, unknown: 4 });
    expect(api.folderAges).toHaveBeenCalledExactlyOnceWith(3, 9, AGE_LIMITS);
  });

  it('asks for nothing when there is no legend', async () => {
    vi.clearAllMocks();
    expect(await sizesIn('depth', 3, 9)).toEqual({});
    expect(await sizesIn('diff', 3, 9)).toEqual({});
    expect(api.folderAges).not.toHaveBeenCalled();
    expect(api.folderBreakdown).not.toHaveBeenCalled();
  });
});
