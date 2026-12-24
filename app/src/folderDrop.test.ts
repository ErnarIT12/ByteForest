import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ isLocalFolder: vi.fn(), startScan: vi.fn() }));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import type { DiscardSummary, NodeDetails } from './api';
import { useDiscardPile } from './discardPile';
import { useFileActions } from './fileActions';
import { acceptDrop, offerFor } from './folderDrop';
import { useAppStore } from './store';
import { strings } from './strings';

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.getState().reset();
  useDiscardPile.setState({ busy: false, confirming: null });
  useFileActions.setState({ confirm: null, notice: '' });
  api.isLocalFolder.mockResolvedValue(true);
  api.startScan.mockResolvedValue(1);
});

describe('offerFor', () => {
  it('takes a single folder', async () => {
    expect(await offerFor(['C:\\Demo'])).toEqual({ path: 'C:\\Demo', refusal: null });
    expect(api.isLocalFolder).toHaveBeenCalledExactlyOnceWith('C:\\Demo');
  });

  it('offers nothing for things that are no files', async () => {
    expect(await offerFor([])).toBeNull();
  });

  it('says why something else cannot be scanned', async () => {
    expect(await offerFor(['C:\\a', 'C:\\b'])).toEqual({ path: null, refusal: strings.dropOnlyOne });
    expect(api.isLocalFolder).not.toHaveBeenCalled();
    api.isLocalFolder.mockResolvedValue(false);
    expect(await offerFor(['C:\\a.txt'])).toEqual({ path: null, refusal: strings.dropNoFolder });
    api.isLocalFolder.mockRejectedValue('gone');
    expect(await offerFor(['C:\\a'])).toEqual({ path: null, refusal: strings.dropNoFolder });
  });

  it('waits for a running cleanup and for an open question', async () => {
    useDiscardPile.setState({ busy: true });
    expect((await offerFor(['C:\\a']))?.refusal).toBe(strings.dropWhileMoving);
    useDiscardPile.setState({ busy: false, confirming: { count: 1 } as DiscardSummary });
    expect((await offerFor(['C:\\a']))?.refusal).toBe(strings.dropWhileAsking);
    useDiscardPile.setState({ confirming: null });
    useFileActions.setState({ confirm: { scanId: 1, details: {} as NodeDetails, busy: false } });
    expect((await offerFor(['C:\\a']))?.refusal).toBe(strings.dropWhileAsking);
  });
});

describe('acceptDrop', () => {
  it('scans the folder', async () => {
    await acceptDrop(['C:\\Demo']);
    expect(api.startScan).toHaveBeenCalledExactlyOnceWith('C:\\Demo');
    expect(useAppStore.getState()).toMatchObject({ target: 'C:\\Demo', scanning: true });
  });

  it('checks again and explains instead of scanning', async () => {
    api.isLocalFolder.mockResolvedValue(false);
    await acceptDrop(['C:\\a.txt']);
    expect(api.startScan).not.toHaveBeenCalled();
    expect(useFileActions.getState().notice).toBe(strings.dropNoFolder);
  });
});
