/** Store/Deflate ZIP subset used by the Lacoste export format. */

const maxBytes = 300 * 1024 * 1024;
const maxEntries = 10_000;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

export function safeId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 500
    && !id.includes('/') && !id.includes('\\') && ![...id].some(char => char.charCodeAt(0) < 32)
    && !['__proto__', 'constructor', 'prototype', '.', '..'].includes(id);
}

export interface ZipEntry {
  name: string;
  size: number;
  bytes: () => Promise<Uint8Array<ArrayBuffer>>;
}

export function decodeText(bytes: Uint8Array) {
  return utf8.decode(bytes);
}

async function inflate(input: Uint8Array<ArrayBuffer>, limit: number) {
  const decompressor = new DecompressionStream('deflate-raw');
  const reader = new Blob([input]).stream().pipeThrough(decompressor).getReader();
  const result = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > limit) {
        await reader.cancel();
        throw new Error('ZIP descomprimido demasiado grande.');
      }
      result.set(value, length);
      length += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  return result.subarray(0, length);
}

export async function readZip(file: Blob): Promise<ZipEntry[]> {
  if (file.size > maxBytes) throw new Error('O ZIP excede o limite de 300 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let end = bytes.length - 22;
  const minEnd = Math.max(0, bytes.length - 65557);
  while (end >= minEnd && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < minEnd) throw new Error('ZIP inválido ou incompleto.');
  if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw new Error('ZIP dividido não suportado.');
  const count = view.getUint16(end + 10, true);
  if (count > maxEntries) throw new Error('ZIP64 ou demasiados ficheiros.');

  let offset = view.getUint32(end + 16, true);
  let total = 0;
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw new Error('Índice ZIP inválido.');
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const compressed = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const length = view.getUint16(offset + 28, true);
    const extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    if (offset + 46 + length + extra + comment > end) throw new Error('Índice ZIP inválido.');
    const name = decodeText(bytes.subarray(offset + 46, offset + 46 + length)).replaceAll('\\', '/');
    if (flags & 1) throw new Error('ZIP protegido por palavra-passe não suportado.');
    if (name.startsWith('/') || /^[a-z]:/i.test(name)
      || name.split('/').filter(Boolean).some(part => !safeId(part))) throw new Error('Caminho inseguro no ZIP.');
    if (names.has(name)) throw new Error('Entrada ZIP repetida: ' + name);
    names.add(name);
    total += size;
    if (total > maxBytes) throw new Error('ZIP descomprimido demasiado grande.');

    entries.push({
      name, size,
      async bytes() {
        if (local + 30 > end || view.getUint32(local, true) !== 0x04034b50) throw new Error('Entrada ZIP inválida: ' + name);
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        if (start + compressed > end) throw new Error('Ficheiro ZIP incompleto: ' + name);
        const input = bytes.subarray(start, start + compressed);
        const output = method === 0 ? input : method === 8 ? await inflate(input, size) : null;
        if (!output) throw new Error('Compressão ZIP não suportada: ' + name);
        if (output.length !== size || crc32(output) !== crc) throw new Error('Integridade do ficheiro inválida: ' + name);
        return output;
      },
    });
    offset += 46 + length + extra + comment;
  }
  return entries;
}

export function zipStored(entries: { name: string; bytes: Uint8Array<ArrayBuffer> }[]) {
  if (entries.length > maxEntries || entries.reduce((sum, entry) => sum + entry.bytes.length, 0) > maxBytes) {
    throw new Error('A cópia excede o limite de ZIP.');
  }
  const locals: BlobPart[] = [], centrals: BlobPart[] = [];
  let offset = 0, centralSize = 0;
  for (const entry of entries) {
    const name = utf8Encoder.encode(entry.name);
    const crc = crc32(entry.bytes);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x800, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, entry.bytes.length, true);
    localView.setUint32(22, entry.bytes.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x800, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, entry.bytes.length, true);
    centralView.setUint32(24, entry.bytes.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local, entry.bytes);
    centrals.push(central);
    offset += local.length + entry.bytes.length;
    centralSize += central.length;
  }

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...locals, ...centrals, end], { type: 'application/zip' });
}
