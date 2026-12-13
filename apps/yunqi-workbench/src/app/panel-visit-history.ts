import { createContext, useContext, useLayoutEffect, useRef } from 'react';

type VisitIndex = Pick<Map<string, unknown>, 'delete'>;
export const PanelVisitIndexes = createContext<Set<VisitIndex> | undefined>(undefined);

// The router only knows which keys have expired. Each session owns its
// records, including when to discard the entire map after a data change.
export function usePanelVisits<T>() {
  const indexes = useContext(PanelVisitIndexes);
  const visits = useRef(new Map<string, T>());
  useLayoutEffect(() => {
    const index = visits.current;
    indexes?.add(index);
    return () => { indexes?.delete(index); };
  }, [indexes]);
  return visits;
}

export function trackPanelHistory(initialKey: string, indexes: Set<VisitIndex>) {
  function discard(key: string) {
    for (const index of indexes) index.delete(key);
  }

  // Observe the actual entry, not its UA slot key (reused by replaceState).
  // A POP can revisit the same object many times before its one disposal.
  const navigation = (window as Window & { navigation?: { currentEntry: NavigationHistoryEntry | null } }).navigation;
  if (navigation?.currentEntry?.addEventListener) {
    const listeners = new AbortController();
    const observed = new WeakSet<NavigationHistoryEntry>();
    function watch(key: string) {
      const entry = navigation?.currentEntry;
      if (!entry || observed.has(entry)) return;
      observed.add(entry);
      entry.addEventListener('dispose', () => discard(key), { once: true, signal: listeners.signal });
    }
    watch(initialKey);
    return { change: watch, stop: () => listeners.abort() };
  }

  // Older browsers expose no eviction event. Track only the contiguous
  // history we witnessed, retaining unknown entries rather than guessing.
  let keys = [initialKey];
  let cursor = 0;
  function change(key: string, action: 'POP' | 'PUSH' | 'REPLACE') {
    if (action === 'POP') {
      cursor = keys.indexOf(key);
      if (cursor < 0) { keys = [key]; cursor = 0; }
    } else if (action === 'REPLACE') {
      if (keys[cursor] !== key) discard(keys[cursor]);
      keys[cursor] = key;
    } else {
      for (const removed of keys.splice(cursor + 1)) discard(removed);
      keys.push(key);
      cursor++;
    }
  }
  return { change, stop: () => {} };
}
