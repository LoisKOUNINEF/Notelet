import { saveEdit } from '#root/dist/src/app/lib/ui/edit-session.js';
import { notifierService } from '#root/dist/src/app/services/notifier/notifier.service.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

describe('saveEdit', () => {
  let calls;
  let notify;
  const item = () => ({
    editor: { close: () => calls.push('editor closed'), reopen: () => calls.push('editor reopened') },
    close: () => calls.push('closed'),
    cancel: () => calls.push('cancelled'),
  });
  const edit = (fields) => ({ unchanged: false, outside: false, failure: 'Couldn\'t save.', save: async () => calls.push('saved'), focus: ['.edit'], ...fields });

  beforeEach(() => {
    installFakeChrome();
    calls = [];
    notify = spyOn(notifierService, '_notify').andCallFake(() => {});
  });

  afterEach(() => {
    notify.restore();
    uninstallFakeChrome();
  });

  it('closes an unchanged edit: cancelled from the editor, closed from a click outside', async () => {
    await saveEdit(item(), edit({ unchanged: true }));
    await saveEdit(item(), edit({ unchanged: true, outside: true }));
    expect(calls).toEqual(['cancelled', 'closed']);
  });

  it('closes the editor, then saves', async () => {
    await saveEdit(item(), edit());
    expect(calls).toEqual(['editor closed', 'saved']);
  });

  it('reopens the editor when the save fails', async () => {
    await silenceConsole('error', () => saveEdit(item(), edit({ save: async () => {
      throw new Error('Quota exceeded.');
    } })));
    expect(calls).toEqual(['editor closed', 'editor reopened']);
  });
});
