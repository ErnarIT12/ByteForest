import { useSyncExternalStore } from 'react';
import type { ProcessSort } from '../api';
import { DEFAULT_PROCESS_SORT, parseProcessSort } from '../processGroupsModel';

const key = 'byteforest.processSort';
const event = 'byteforest:processSort';
let sort: ProcessSort = DEFAULT_PROCESS_SORT;

try {
  sort = parseProcessSort(localStorage.getItem(key));
} catch {
  /* Storage can be unavailable; the choice then lasts for this session only. */
}

export function setProcessSort(value: ProcessSort): void {
  sort = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Apply for this session. */
  }
  window.dispatchEvent(new Event(event));
}

function subscribe(callback: () => void) {
  window.addEventListener(event, callback);
  return () => window.removeEventListener(event, callback);
}

/** The remembered Memory/CPU ranking of the Overview app list. */
export function useProcessSort(): ProcessSort {
  return useSyncExternalStore(subscribe, () => sort, () => DEFAULT_PROCESS_SORT);
}
