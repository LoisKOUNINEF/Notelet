import { STALE, latestOnly } from '#root/dist/src/app/lib/latest-only.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe('latestOnly', () => {
  it('resolves the latest call to its result, earlier ones to STALE, whatever the order they settle in', async () => {
    const first = deferred();
    const second = deferred();
    const read = latestOnly((d) => d.promise);
    const a = read(first);
    const b = read(second);
    second.resolve('second');
    first.resolve('first');
    expect(await a).toBe(STALE);
    expect(await b).toBe('second');
  });

  it("rejects with the latest call's error, and turns an earlier call's error into STALE", async () => {
    const first = deferred();
    const second = deferred();
    const read = latestOnly((d) => d.promise);
    const a = read(first);
    const b = read(second);
    first.reject(new Error('old'));
    second.reject(new Error('new'));
    expect(await a).toBe(STALE);
    let error = null;
    try { await b; } catch (caught) { error = caught; }
    expect(error?.message).toBe('new');
  });

  it('cancel() makes the running calls stale', async () => {
    const read = latestOnly(async () => 'done');
    const a = read();
    read.cancel();
    expect(await a).toBe(STALE);
    expect(await read()).toBe('done');
  });
});
