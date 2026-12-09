// Reads a ZIP written by lib/zip.ts (stored entries), for tests: its entries from the central
// directory, each checked against its local header. Throws on anything unexpected.
const decoder = new TextDecoder();

export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  if (view.getUint32(end, true) !== 0x06054b50) throw new Error('No end record.');
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  let at = view.getUint32(end + 16, true);
  if (at + centralSize !== end) throw new Error('Central directory misplaced.');
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error(`Bad central header ${i}.`);
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const time = view.getUint16(at + 12, true);
    const date = view.getUint16(at + 14, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (view.getUint32(offset, true) !== 0x04034b50) throw new Error(`Bad local header for ${name}.`);
    if (view.getUint32(offset + 14, true) !== crc) throw new Error(`Local CRC differs for ${name}.`);
    const localName = view.getUint16(offset + 26, true);
    const start = offset + 30 + localName + view.getUint16(offset + 28, true);
    const data = bytes.slice(start, start + size);
    entries.push({ name, flags, method, crc, data, text: decoder.decode(data), date, time });
    at += 46 + nameLength;
  }
  return entries;
}
