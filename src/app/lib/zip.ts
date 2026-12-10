// A minimal ZIP writer, for "Download as separate files (.zip)": entries are stored, not
// compressed (notes are small text), so it builds synchronously, with no dependency. Names are
// UTF-8 (flag bit 11), which every current unzipper reads. No ZIP64: at most 65,535 entries and
// 4 GiB, far beyond what browser storage holds.

export interface IZipEntry {
  // Its path in the archive ("Groceries.md").
  name: string;
  data: Uint8Array;
  // Shown as the file's date once unzipped.
  modified: Date;
}

const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const END_RECORD = 22;
const UTF8_NAMES = 0x0800;
const MAX_ENTRIES = 0xffff;
const MAX_SIZE = 0xffffffff;

// The archive's bytes: each entry's header and data, then the central directory and its end record.
export function zip(entries: IZipEntry[]): Uint8Array {
  if (entries.length > MAX_ENTRIES) throw new Error(`A ZIP holds at most ${MAX_ENTRIES} files.`);
  const encoder = new TextEncoder();
  const files = entries.map((entry) => ({
    name: encoder.encode(entry.name),
    data: entry.data,
    crc: crc32(entry.data),
    ...dosDateTime(entry.modified),
  }));
  const centralSize = files.reduce((sum, file) => sum + CENTRAL_HEADER + file.name.length, 0);
  const localSize = files.reduce((sum, file) => sum + LOCAL_HEADER + file.name.length + file.data.length, 0);
  if (localSize + centralSize > MAX_SIZE) throw new Error('A ZIP holds at most 4 GiB.');

  const bytes = new Uint8Array(localSize + centralSize + END_RECORD);
  const view = new DataView(bytes.buffer);
  let at = 0;
  const u16 = (value: number) => { view.setUint16(at, value, true); at += 2; };
  const u32 = (value: number) => { view.setUint32(at, value >>> 0, true); at += 4; };
  const put = (data: Uint8Array) => { bytes.set(data, at); at += data.length; };
  // Version needed 1.0 (stored), UTF-8 names, method 0 (stored), then date, CRC and sizes.
  const common = (file: (typeof files)[number]) => {
    u16(10); u16(UTF8_NAMES); u16(0); u16(file.time); u16(file.date);
    u32(file.crc); u32(file.data.length); u32(file.data.length); u16(file.name.length);
  };

  const offsets: number[] = [];
  for (const file of files) {
    offsets.push(at);
    u32(0x04034b50);
    common(file);
    u16(0); // extra field length
    put(file.name);
    put(file.data);
  }
  const centralStart = at;
  files.forEach((file, index) => {
    u32(0x02014b50);
    u16(20); // made by: version 2.0, MS-DOS attributes
    common(file);
    u16(0); u16(0); u16(0); // extra field, comment, disk number
    u16(0); u32(0); // internal and external attributes
    u32(offsets[index] as number);
    put(file.name);
  });
  u32(0x06054b50);
  u16(0); u16(0); // this disk, the central directory's disk
  u16(files.length); u16(files.length);
  u32(centralSize); u32(centralStart);
  u16(0); // comment length
  return bytes;
}

let crcTable: Uint32Array | null = null;

// The CRC-32 ZIP checks each entry against (polynomial 0xEDB88320).
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of data) crc = (crcTable[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// A date as MS-DOS writes it, in local time (as unzippers read it), to the even second, clamped
// to the years it can hold (1980–2107).
function dosDateTime(date: Date): { date: number; time: number } {
  const year = date.getFullYear();
  if (year < 1980) return { date: (1 << 5) | 1, time: 0 };
  if (year > 2107) return { date: (127 << 9) | (12 << 5) | 31, time: (23 << 11) | (59 << 5) | 29 };
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}
