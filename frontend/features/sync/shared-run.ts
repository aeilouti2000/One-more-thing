/**
 * One job per key at a time, shared by everyone who asks for it. Kept free of
 * app imports so it can be tested on its own.
 *
 * Whether a caller who arrives while the job is running needs another round
 * depends on when the job's request left:
 * - before it left: the answer will include everything up to then, so the
 *   caller simply shares it (several screens reacting to the same event);
 * - after it left: something may have changed since, so one more round runs
 *   once this one ends (however many callers asked meanwhile).
 *
 * `work` calls `depart()` right before it sends its request.
 */
export function createSharedRuns<R>(work: (key: string, depart: () => void) => Promise<R>) {
  type Run = { promise: Promise<R>; departed: boolean };
  const runs = new Map<string, Run>();
  const again = new Set<string>();

  return function run(key: string): Promise<R> {
    const current = runs.get(key);
    if (current) {
      if (current.departed) again.add(key);
      return current.promise;
    }
    const entry: Run = { promise: Promise.resolve() as Promise<R>, departed: false };
    entry.promise = (async () => {
      // Callers of this same moment (one event, several listeners) join first.
      await Promise.resolve();
      let result: R;
      do {
        again.delete(key);
        entry.departed = false;
        result = await work(key, () => {
          entry.departed = true;
        });
      } while (again.has(key));
      return result;
    })().finally(() => {
      if (runs.get(key) === entry) runs.delete(key);
    });
    runs.set(key, entry);
    return entry.promise;
  };
}
