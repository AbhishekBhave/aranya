/**
 * Executes an async worker over a list of items with bounded concurrency,
 * preserving result order and capturing per-item failures without aborting
 * the rest of the batch.
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  onProgress?: (completed: number, total: number) => void
): Promise<PromiseSettledResult<R>[]> {
  if (items.length === 0) return [];

  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let nextIndex = 0;
  let completed = 0;
  const workerCount = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length));

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      try {
        const value = await worker(items[current], current);
        results[current] = { status: 'fulfilled', value };
      } catch (reason) {
        results[current] = { status: 'rejected', reason };
      } finally {
        completed += 1;
        onProgress?.(completed, items.length);
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}
