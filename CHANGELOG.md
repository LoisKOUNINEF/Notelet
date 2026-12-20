# Changelog

## 1.3.0

### Features

- Due dates for to-dos and checklists.
  - "Add due date", beside "Checklist" when writing a to-do and beside "Add item" when editing one, shows a date field; "Remove" takes the date away. "Set due date…" or "Change due date…" in the "⋯" menu opens the date right under the to-do, the browser's calendar shown, with "Set", "Remove date" and Undo.
  - In Select mode, "Set due date…" in the "⋯" menu gives every selected open to-do a date (or removes theirs), with Undo; done ones keep theirs. Dates before today can't be picked; an overdue to-do keeps its own date while edited. A date typed in the new to-do field is kept with its draft, until that day has passed.
  - A calendar icon after the to-do shows the date when hovered or focused: gray for later, yellow for today or tomorrow (today also with a yellow mark on the left edge), red with an "Overdue" label and a mark on the left edge once the date has passed. It turns overdue at midnight without reloading. Done to-dos are never overdue.
  - The To-dos tab reads out how many are overdue ("To-dos, 3 open, 1 overdue"), and "Pages on this site" and "Manage by site" show it ("4 to-dos · 1 overdue").
  - Reopening an overdue to-do asks whether to give it a new due date: yes opens its date right there; no keeps the old one.
  - Moving a dated to-do into a checklist gives the checklist that date when it has none or a later one, said in the toast. Undo puts the old date back. Items taken out of a checklist keep its date.
  - Calendar: a calendar button next to Search shows the month, days with open to-dos due marked (red once past, yellow for today). Picking a day (with the mouse, or the arrow keys, Home/End and Page Up/Down) lists its to-dos by page and site; opening one goes to it, as a search result does.
  - Search: "Due" lists open to-dos that are overdue, due soon (today or tomorrow), or have a date, earliest first, even with nothing typed. Results show each to-do's due date.
  - When Notelet opens with overdue to-dos, a reminder lists them by page and site, most overdue first. "Acknowledge" stops listing them until their date changes, "Remind me later" waits 1 to 4 hours or until tomorrow at 9:00, and each line's "⋯" menu opens its page, postpones its to-dos to a new date, marks them all as done or deletes them (with Undo). It also shows at midnight while the panel is open. Settings → Reminders (or "Don't show this again") turns it off on this device.
  - With several lines, the reminder's "⋯" menu next to its title postpones every listed to-do to the same date (tomorrow at the earliest) or marks them all as done, with Undo.
  - The reminder also lists the to-dos due today, under their own heading when there are overdue ones too ("Include to-dos due today" in Settings → Reminders, on by default). Acknowledged, they aren't listed again until they're overdue.
  - Notelet's toolbar button shows how many to-dos the reminder lists (overdue, plus due today when included), red when one is overdue, yellow otherwise; its tooltip says which. It updates with every change and at midnight, even with the panel closed, and goes away while Settings → Reminders is off. Notelet now asks for the "alarms" permission, which shows no warning, for that midnight update.
  - Explained in Settings → Help ("Due dates").
  - Copy and download leave the date out.

### Changes

- The "⋯" button always comes last and Delete just before it, in site rows and Select mode too.
- Pages and sites opened from Notelet (site and page lists, search and calendar results, the reminder) open in a new tab next to the current one, so the page you were on stays one tab away. A new tab page or blank page is used instead of opening another tab.

### Fixes

- A new note or to-do field left empty is no longer outlined in red, after typing or after adding one; "Add" on an empty field still flags it, until the field is left or edited.
- When writing a to-do, "Checklist" sits on the right with the other buttons instead of alone on the left.
- Short labels in messages no longer cut an emoji in half, and keep a word ending right at the limit.
- Text being typed is saved again on the next save when saving it failed, instead of being lost on reopening.
- Revealing the same search result twice in a row keeps its highlight for the full two seconds.
- The formatting buttons work again on lines after a "```" typed inside a list item.
- "Move to this page" on the "This site" tab moves to the current page, no longer to the page the tab showed first, after going to another page of the same site with the panel open.
- Tables in copied and .txt notes stay lined up when cells hold emoji or Chinese, Japanese or Korean text.
- A list mixing `-`, `*` and `+` bullets downloads as one list in .md files, not several.
- After deleting or moving a to-do or a note, the focus goes to the next one instead of skipping one.
- The "Done" group opened or closed in another window during a drag follows once the drag ends.
- A note or to-do being edited keeps its focus when the list goes down to one item, or back up.
- Deleting everything on a site now reports what was actually deleted, including items added in another window.
- Settings keep open help questions and the focus when another window changes where notes are kept.

## 1.2.0

### Features

- Clicking outside a note or to-do being edited saves it, or closes it if nothing changed. An empty one stays open.

- A note's length, in words and characters: "11 words · 42 characters".
  - Under the field while a note is written or edited, updated as you type. The composer shows it from the first character typed.
  - Hovering a note shows its count in a tooltip, after a short delay.
  - Counts the text as typed: characters as a reader sees them (an emoji is one), spaces included, line breaks not, Markdown marks included. Words are counted the language's way, so punctuation and marks such as `**` or `#` aren't words. A note's name isn't counted.
  - Explained in Settings → Help ("Word and character count").

- Formatting buttons above the note composer's and editor's field: Bold, Italic, Bulleted list, Numbered list, and a Heading menu (large, medium, small, normal text). They add the Markdown marks for you, and take them off when pressed again.
  - They work on the selected text, or the word at the cursor. Taking bold or italic off part of a longer bold or italic phrase keeps the rest formatted, and adding it next to some joins them up.
  - Bold or Italic at the end of bold or italic text moves the cursor out of it, so what's typed next is plain. Pressed again, it moves back in.
  - Each button's tooltip shows its shortcut and the marks it adds. Every change can be undone like typing (Ctrl+Z).
  - In a list, Enter starts the next item (numbered ones count up), and Enter on an empty item ends the list.
  - `Preview`, at the end of the row, shows the note as it will look once added or saved, in place of the field, until pressed again.
  - The "Formatting" cheat sheet now opens from the "?" button at the end of the row, and starts by explaining that formatting is written with marks (Markdown) and shows once the note is added or saved.
  - A letter typed right after closing marks gets a space first, and spaces typed inside the marks on one side are moved out when the note is added or saved, so the formatting shows. Marks spaced on both sides, as in `7 * 3 * 2`, stay as typed.
  - Explained in Settings → Help → "Formatting notes".

- Search: the magnifier at the top of the panel (or the `/` key) finds notes, to-dos and checklists by their name, text or items.
  - Every word typed, in any order, ignoring case and accents. Matches are highlighted, with a line of text around the first one.
  - "Search in": Notes and / or To-dos, in this page and site (the default), the whole site, or all sites.
  - Results are grouped by place: this page, this site, the site's other pages, then other sites. Matches in the title come first.
  - A result on this page or site switches to its tab and focuses it, briefly highlighted. One elsewhere opens its page in the current tab. Ctrl/⌘+click or a middle click opens it in a new tab.
  - Explained in Settings → Help ("Searching").

- Settings → Appearance → "Text size": Small, Default or Large, for the notes' and to-dos' text and the fields they're written in. Buttons, tabs and hints keep their size. Fold arrows and wide tables adjust to the new size.

### Changes

- One setting for Copy and Download.
  - Settings → "Copy and download" → "Format" (Markdown .md, or plain text .txt) is used by every download and by "Copy to clipboard". It replaces "Copy notes as plain text" and "Files in a ZIP download". With .txt, notes are copied without their Markdown marks. To-dos are still copied as a "- " list.
- Settings → "Copy and download" → "Download as one file" and "Download as separate files (.zip)": every note and to-do, a heading or a folder per site (A to Z), in the Format setting.
- "Manage by site": each site's "⋯" menu has "Download as one file (n)", a heading per page, next to "Download as separate files (.zip) (n)" (formerly "Download all as .zip"). In Select mode, "Download" is now "Download as one file".

## 1.1.0

### Features

- Notes understand a little Markdown: bold, italic, inline code, code blocks (``` fences), links, bullet and numbered lists, headings, tables, quotes and separators (a `---` line). To-dos and checklists stay plain text.
  - Forgiving rules, so text written without Markdown in mind shows as typed: a newline stays a line break and blank lines stay; no indented code, a `---` line is a separator and never makes the line above a heading, no formatting inside words (`file_name_v2`, `5*3*2`), and HTML shows as typed. A backslash keeps a mark as typed (`\*`).
  - Bare URLs become links. Links (`http:`, `https:` and `mailto:` only) open in a new tab, and a click on one doesn't open the editor. A link to anything else (`#section` in a pasted table of contents, a relative path) shows its text alone.
  - Tables (GitHub's pipe tables): a header, a delimiter row such as `| --- | :-: |`, then rows, with columns aligned as the delimiter row says. A table too wide for the panel scrolls sideways, and only then can it be reached with Tab and named after its columns, so it can be scrolled from the keyboard.
  - A folded note shows its first line formatted. Its controls, reorder announcements and toasts name it without the marks ("Buy milk", not "- **Buy** milk").
  - A "Formatting" button beside the note composer's and editor's keyboard hint shows a cheat sheet, also in Settings → Help ("Formatting notes").
  - Written in-house (`lib/markdown.ts`): no new dependency, and everything renders through `html` templates, with nothing passed to `raw()`.

- Copy notes and to-dos to the clipboard: "Copy" is the first item of each note's and to-do's "⋯" menu, and "Copy" in the selection bar's "⋯" menu copies everything selected at once.
  - To-dos are copied as a Markdown list (`- Buy milk`), which most apps paste as a real list. A checklist is its name followed by its items, done ones included; in a selection, its items are nested under its name.
  - Notes are copied as typed, Markdown included, with their name and a blank line first. Settings → "Copy and download" → "Copy notes as plain text" leaves out the Markdown marks instead.
  - The selected items are copied in the order shown (open to-dos, then done ones). Copying doesn't end Select mode, so Copy then Delete works as a cut.
  - Done to-dos now have a "⋯" menu too, with only "Copy".
  - Uses `navigator.clipboard` from the click itself, so no new permission is needed. A refusal (e.g. the panel isn't focused) shows "Couldn't copy to the clipboard."

- Download notes and to-dos as a file: "Download as .txt" and "Download as .md" follow "Copy" in each note's and to-do's "⋯" menu, and the same two in the selection bar's "⋯" menu download everything selected, as one file.
  - `.txt` is plain text: notes without their Markdown marks (whatever "Copy notes as plain text" says), to-dos as a `- ` list, as copied.
  - `.md` reads the same in other Markdown apps as in Notelet.
  - A single item's file is named after its name or first line, cleaned up for every system (no `/ : * ? " < > |`, no dot at the end, not a name Windows reserves such as `CON`, at most 50 characters). Several items, or a name left empty, give `notelet-notes-YYYY-MM-DD.md` (or `note`, `todo`, `checklist`, `todos`).
  - The selected items are downloaded in the order shown, and Select mode stays on, as with Copy. No new permission: the file is a Blob link, as for the backup.
  - "Download as separate files (.zip)", in the selection bar's "⋯" menu, saves one file per selected note or to-do, in a single ZIP named `notelet-notes-YYYY-MM-DD.zip` (or `todos`). One archive avoids the browser's "multiple downloads" prompt. Its files are `.md`, or `.txt` with Settings → "Copy and download" → "Files in a ZIP download".
  - Written in-house (`lib/zip.ts`, files stored without compression, UTF-8 names): no new dependency.
  - Settings → "Manage by site": each site's "⋯" menu has "Download all as .zip (n)". It saves everything the site holds, its pages' included, one file each: a `notes` and a `todos` folder, the site's own items at their top, and a folder per page, named after its path. The archive is `notelet-<site>-YYYY-MM-DD.zip`, and its files follow the same "Files in a ZIP download" setting.

### Changes

- Notelet is ready for translation. The panel's text and the manifest's (name, description, toolbar tooltip, shortcut name) come from the extension's own locales (`public/_locales/<lang>/messages.json`), read through `chrome.i18n` in the browser's language. Only English for now, so nothing reads differently.
  - The panel's `<html lang>` is the locale's own (`ui_locale`), so dates and relative times are always in the same language as the text, including when the browser falls back to English.
  - a11y-elements' built-in strings come from the same messages.
  - Sync storage sizes are written with the language's decimal separator.
  - Message keys are typed, so a missing or misspelled key fails `tsc`.

- Select mode's bar always shows three buttons: a "⋯" menu, "Delete" and "Cancel", in the order of a site's in "Manage by site". The menu holds the other actions in the same order as each item's "⋯" menu.

- Reordering notes and to-dos uses a11y-elements' `<a11y-reorder>` instead of Notelet's own code, and every step is announced through a11y-elements' `announce()`.

- The project has a license: `LICENSE.txt`.

### Development


### Fixes

- "Delete all older than" (Settings) no longer renders after the panel is closed while it's counting the notes.
