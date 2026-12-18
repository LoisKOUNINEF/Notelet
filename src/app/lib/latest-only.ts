// What a call of a latestOnly() function resolves to when a later call started before it settled.
export const STALE: unique symbol = Symbol('stale');

export interface ILatestOnly<A extends unknown[], R> {
  (...args: A): Promise<R | typeof STALE>;
  // Makes every call still running stale, e.g. when what they read is no longer wanted.
  cancel(): void;
}

/**
 * "Latest request wins": `fn` wrapped so that only the latest call's outcome counts, however the
 * calls settle. An earlier call resolves to STALE, whether it succeeded or failed; the latest one
 * resolves to `fn`'s result, or rejects with its error.
 */
export function latestOnly<A extends unknown[], R>(fn: (...args: A) => Promise<R>): ILatestOnly<A, R> {
  let latest = 0;
  const run = async (...args: A): Promise<R | typeof STALE> => {
    const id = ++latest;
    try {
      const result = await fn(...args);
      return id === latest ? result : STALE;
    } catch (error) {
      if (id !== latest) return STALE;
      throw error;
    }
  };
  return Object.assign(run, { cancel: () => void ++latest });
}
