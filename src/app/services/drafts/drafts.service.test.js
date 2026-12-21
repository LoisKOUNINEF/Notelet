import { draftsService } from '#root/dist/src/app/services/drafts/drafts.service.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

describe('drafts', () => {
  afterEach(() => draftsService.clear());

  it('keeps text per id, and forgets it when emptied', () => {
    draftsService.set('note:page:a', 'Typing');
    expect(draftsService.get('note:page:a')).toBe('Typing');
    draftsService.set('note:page:a', '');
    expect(draftsService.get('note:page:a')).toBe('');
  });

  it('keeps edit drafts as data, per kind and id', () => {
    draftsService.setEdit('note', 'n1', { text: 'Half', items: [] });
    draftsService.setEdit('todo', 'n1', 'Other');
    expect(draftsService.getEdit('note', 'n1')).toEqual({ text: 'Half', items: [] });
    expect(draftsService.getEdit('todo', 'n1')).toBe('Other');
    draftsService.setEdit('note', 'n1', null);
    expect(draftsService.getEdit('note', 'n1')).toBe(null);
  });

  it('ignores an edit draft it can\'t read', () => {
    draftsService.set('edit:note:broken', '{not json');
    expect(draftsService.getEdit('note', 'broken')).toBe(null);
  });

  it('keeps any data as a JSON draft, and forgets it when set to null', () => {
    draftsService.setJson('note-checklist:page:a', [{ id: '1', text: 'Milk', done: false }]);
    expect(draftsService.getJson('note-checklist:page:a')).toEqual([{ id: '1', text: 'Milk', done: false }]);
    draftsService.setJson('note-checklist:page:a', null);
    expect(draftsService.getJson('note-checklist:page:a')).toBe(null);
    expect(draftsService.get('note-checklist:page:a')).toBe('');
  });

  it('forgets everything with clearDrafts', () => {
    draftsService.set('a', '1');
    draftsService.clear();
    expect(draftsService.get('a')).toBe('');
  });
});

describe('drafts kept in session storage', () => {
  let fake;

  beforeEach(() => {
    fake = installFakeChrome();
  });

  afterEach(() => {
    draftsService.clear();
    useRealTimers();
    uninstallFakeChrome();
  });

  it('restores the drafts kept from the panel\'s last opening', async () => {
    fake.storage.session.data.set('draft:note:page:a', 'Half a note');
    fake.storage.session.data.set('settings:other', 'ignored');
    await draftsService.init();
    expect(draftsService.get('note:page:a')).toBe('Half a note');
    expect(draftsService.get('settings:other')).toBe('');
  });

  it('saves once typing pauses, in one write', async () => {
    useFakeTimers();
    await draftsService.init();
    const set = spyOn(fake.storage.session, 'set');
    draftsService.set('note:page:a', 'H');
    draftsService.set('note:page:a', 'Hi');
    draftsService.set('todo:page:a', 'Milk');
    advanceTimersByTime(100);
    expect(set.callCount).toBe(0);

    advanceTimersByTime(200);
    await flushPromises();
    expect(set.callCount).toBe(1);
    expect(fake.storage.session.data.get('draft:note:page:a')).toBe('Hi');
    expect(fake.storage.session.data.get('draft:todo:page:a')).toBe('Milk');
  });

  it('removes a draft once emptied (sent, or erased)', async () => {
    await draftsService.init();
    draftsService.set('note:page:a', 'Hi');
    await draftsService.flush();
    draftsService.set('note:page:a', '');
    await draftsService.flush();
    expect(fake.storage.session.data.has('draft:note:page:a')).toBe(false);
  });

  it('keeps drafts in memory when saving fails', async () => {
    await draftsService.init();
    fake.storage.session.failNextSet = new Error('Extension context invalidated.');
    draftsService.set('note:page:a', 'Hi');
    await draftsService.flush();
    expect(draftsService.get('note:page:a')).toBe('Hi');
  });

  it('saves a draft whose save failed on the next save, unless typed in again meanwhile', async () => {
    await draftsService.init();
    fake.storage.session.failNextSet = new Error('Extension context invalidated.');
    draftsService.set('note:page:a', 'Hi');
    draftsService.set('note:page:b', 'Old');
    const failed = draftsService.flush();
    draftsService.set('note:page:b', 'New');
    await failed;
    await draftsService.flush();
    expect(fake.storage.session.data.get('draft:note:page:a')).toBe('Hi');
    expect(fake.storage.session.data.get('draft:note:page:b')).toBe('New');
  });

  it('asks open editors for their drafts before saving everything', async () => {
    await draftsService.init();
    const stop = draftsService.keepDraftsOf(() => draftsService.setEdit('note', 'n1', { text: 'Edited', name: '' }));
    await draftsService.saveAll();
    expect(JSON.parse(fake.storage.session.data.get('draft:edit:note:n1'))).toEqual({ text: 'Edited', name: '' });

    stop();
    draftsService.setEdit('note', 'n1', null);
    await draftsService.saveAll();
    expect(fake.storage.session.data.has('draft:edit:note:n1')).toBe(false);
  });

  it('saves everything as soon as the panel is hidden or closed', async () => {
    await draftsService.init();
    draftsService.keepDraftsOf(() => draftsService.set('edit:note:n1', 'Open edit'));
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new window.Event('visibilitychange'));
    delete document.visibilityState;
    await flushPromises();
    expect(fake.storage.session.data.get('draft:edit:note:n1')).toBe('Open edit');

    draftsService.set('note:page:a', 'Typed');
    window.dispatchEvent(new window.Event('pagehide'));
    await flushPromises();
    expect(fake.storage.session.data.get('draft:note:page:a')).toBe('Typed');
  });

  it('saves nothing until initialized (tests and a failed read)', async () => {
    draftsService.set('note:page:a', 'Hi');
    await draftsService.flush();
    expect(fake.storage.session.data.size).toBe(0);
  });
});
