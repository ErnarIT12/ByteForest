import { useEffect, useState } from 'react';
import { onFileDrag } from '../api';
import { acceptDrop, offerFor, type DropOffer } from '../folderDrop';

/** Scans folders that are dropped on the window. Returns what a drop would do while one hovers. */
export function useFolderDrop(): DropOffer | null {
  const [offer, setOffer] = useState<DropOffer | null>(null);
  useEffect(() => {
    let alive = true;
    // Counts the changes, so that a late answer about an earlier drag is ignored.
    let latest = 0;
    const ready = onFileDrag((event) => {
      if (!alive || event.type === 'over') return;
      const change = ++latest;
      if (event.type === 'enter') {
        void offerFor(event.paths).then((next) => {
          if (alive && change === latest) setOffer(next);
        });
        return;
      }
      setOffer(null);
      if (event.type === 'drop') void acceptDrop(event.paths);
    });
    // Without the events the button still works.
    ready.catch(() => {});
    return () => {
      alive = false;
      ready.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);
  return offer;
}
