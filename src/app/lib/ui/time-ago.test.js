import { html } from '#root/dist/src/core/index.js';
import { editedAgo, timeAgo } from '#root/dist/src/app/lib/ui/time-ago.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

describe('time-ago', () => {
  afterEach(() => uninstallFakeChrome());

  const render = (template) => {
    const div = document.createElement('div');
    div.innerHTML = String(html`${template}`);
    return div;
  };

  it('is a <time> with its date, its tooltip and the time-ago pipe', () => {
    installFakeChrome();
    const time = render(timeAgo(0)).querySelector('time');
    expect(time.getAttribute('datetime')).toBe('1970-01-01T00:00:00.000Z');
    expect(time.getAttribute('data-pipe')).toBe('timeAgo');
    expect(time.title.length).toBeGreaterThan(0);
  });

  it('puts the message\'s words around the <time>, where the language puts them', () => {
    installFakeChrome();
    expect(render(editedAgo(0)).innerHTML.startsWith('Edited <time ')).toBe(true);
    uninstallFakeChrome();
    installFakeChrome({ messages: { edited_ago: { message: 'il y a $TIME$, modifiée', placeholders: { time: { content: '$1' } } } } });
    const shown = render(editedAgo(0));
    expect(shown.innerHTML.startsWith('il y a <time ')).toBe(true);
    expect(shown.innerHTML.endsWith('</time>, modifiée')).toBe(true);
  });
});
