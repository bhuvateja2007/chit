export function computeStateDelta<T extends Record<string, any>>(
  prev: T | null,
  next: T,
): Partial<T> & {_full?: boolean} {
  if (!prev) {
    return {...next, _full: true};
  }
  const delta: Partial<T> = {};
  let changedCount = 0;
  for (const key of Object.keys(next) as Array<keyof T>) {
    if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) {
      delta[key] = next[key];
      changedCount++;
    }
  }
  if (changedCount === 0) return {};
  return delta;
}

export function applyStateDelta<T extends Record<string, any>>(
  base: T,
  incoming: Partial<T> & {_full?: boolean},
): T {
  if (incoming._full) {
    const copy = {...incoming};
    delete copy._full;
    return copy as T;
  }
  return {...base, ...incoming};
}
