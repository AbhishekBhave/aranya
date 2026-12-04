import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runWithConcurrency } from './concurrency.ts';

describe('runWithConcurrency', () => {
  it('returns empty array for empty input', async () => {
    const res = await runWithConcurrency([], 4, async (x) => x);
    assert.deepEqual(res, []);
  });

  it('bounds active concurrency and preserves result order', async () => {
    let active = 0;
    let maxActive = 0;
    const progressCalls: [number, number][] = [];

    const items = [10, 20, 30, 40, 50, 60, 70];
    const results = await runWithConcurrency(
      items,
      3,
      async (val, idx) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, idx % 2 === 0 ? 15 : 5));
        active -= 1;
        return val * 2;
      },
      (done, total) => progressCalls.push([done, total])
    );

    assert.ok(maxActive <= 3, `Expected maxActive <= 3, got ${maxActive}`);
    assert.equal(results.length, items.length);
    assert.deepEqual(
      results.map((r) => (r.status === 'fulfilled' ? r.value : null)),
      [20, 40, 60, 80, 100, 120, 140]
    );
    assert.equal(progressCalls.length, items.length);
    assert.deepEqual(progressCalls[progressCalls.length - 1], [items.length, items.length]);
  });

  it('captures per-item rejections without aborting other items', async () => {
    const items = ['ok-1', 'bad', 'ok-2'];
    const results = await runWithConcurrency(items, 2, async (item) => {
      if (item === 'bad') throw new Error('boom');
      return item.toUpperCase();
    });

    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[0].status === 'fulfilled' && results[0].value, 'OK-1');
    assert.equal(results[1].status, 'rejected');
    assert.equal(results[2].status, 'fulfilled');
    assert.equal(results[2].status === 'fulfilled' && results[2].value, 'OK-2');
  });
});
