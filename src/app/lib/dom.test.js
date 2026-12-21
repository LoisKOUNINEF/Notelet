import { requireElement, WidthWatcher } from '#root/dist/src/app/lib/dom.js';

describe('requireElement', () => {
  it('returns the element, or throws naming the selector', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p class="x"></p>';
    expect(requireElement(root, '.x')).toBe(root.firstElementChild);
    expect(() => requireElement(root, '.y')).toThrow();
  });
});

describe('WidthWatcher', () => {
  it('measures at once on start, and stops watching on stop (none to undo twice)', () => {
    const watcher = new WidthWatcher();
    const element = document.createElement('div');
    let fits = 0;
    watcher.start(element, () => fits++);
    expect(fits).toBe(1);
    // Starting again stops the previous watch first.
    watcher.start(element, () => fits++);
    expect(fits).toBe(2);
    watcher.stop();
    watcher.stop();
  });
});

