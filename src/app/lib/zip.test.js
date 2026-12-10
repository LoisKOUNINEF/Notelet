import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 as nodeCrc32 } from 'node:zlib';
import { crc32, zip } from '#root/dist/src/app/lib/zip.js';
import { readZip } from '../testing/unzip.js';

const encode = (text) => new TextEncoder().encode(text);
const DAY = new Date(2026, 11, 7, 14, 35, 9);

describe('zip', () => {
  it('computes the same CRC-32 as zlib', () => {
    for (const text of ['', 'a', 'Groceries\n- [ ] Milk\n', 'Idées 🎉'.repeat(100)]) {
      expect(crc32(encode(text))).toBe(nodeCrc32(encode(text)));
    }
  });

  it('stores each entry, in order, with its name in UTF-8 and its CRC', () => {
    const entries = readZip(zip([
      { name: 'Groceries.md', data: encode('# Groceries\n'), modified: DAY },
      { name: 'Idées 🎉.txt', data: encode('Café\n'), modified: DAY },
      { name: 'Empty.md', data: encode(''), modified: DAY },
    ]));

    expect(entries.map((entry) => entry.name)).toEqual(['Groceries.md', 'Idées 🎉.txt', 'Empty.md']);
    expect(entries.map((entry) => entry.text)).toEqual(['# Groceries\n', 'Café\n', '']);
    for (const entry of entries) {
      expect(entry.method).toBe(0);
      expect(entry.flags & 0x0800).toBe(0x0800);
      expect(entry.crc).toBe(nodeCrc32(entry.data));
    }
  });

  it('dates each entry in local time, to the even second, as MS-DOS does', () => {
    const [entry] = readZip(zip([{ name: 'a.md', data: encode('a'), modified: DAY }]));
    expect(entry.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 7);
    expect(entry.time).toBe((14 << 11) | (35 << 5) | 4);
  });

  it('clamps a date before 1980 to its first day', () => {
    const [entry] = readZip(zip([{ name: 'a.md', data: encode('a'), modified: new Date(0) }]));
    expect(entry.date).toBe((1 << 5) | 1);
    expect(entry.time).toBe(0);
  });

  it('writes an empty archive as its end record alone', () => {
    const bytes = zip([]);
    expect(bytes.length).toBe(22);
    expect(readZip(bytes)).toEqual([]);
  });

  it('reads back with the unzip command, when there is one', () => {
    if (!existsSync('/usr/bin/unzip')) return;
    const dir = mkdtempSync(join(tmpdir(), 'notelet-zip-'));
    try {
      const archive = join(dir, 'test.zip');
      writeFileSync(archive, zip([
        { name: 'Groceries.md', data: encode('# Groceries\n'), modified: DAY },
        { name: 'Idées 🎉.txt', data: encode('Café\n'), modified: DAY },
      ]));
      expect(spawnSync('unzip', ['-tq', archive]).status).toBe(0);
      expect(spawnSync('unzip', ['-p', archive, 'Groceries.md']).stdout.toString()).toBe('# Groceries\n');
      // Not its listing: macOS's unzip 6.0 ignores the UTF-8 flag there (readZip checks the names).
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
