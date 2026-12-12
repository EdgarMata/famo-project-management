// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { decodeText, readZip, zipStored } from './zip';

const encode = (text: string) => new TextEncoder().encode(text);

describe('Lacoste ZIP', () => {
  it('preserves UTF-8 filenames and bytes in a stored archive', async () => {
    const bytes = encode('{"qtd":3}');
    const [entry] = await readZip(zipStored([{ name: 'dados/expedição.json', bytes }]));
    expect(entry.name).toBe('dados/expedição.json');
    expect(decodeText(await entry.bytes())).toBe('{"qtd":3}');
  });

  it('reads a deflate entry and verifies its original length and CRC', async () => {
    const name = 'dados.json';
    const content = '[{"qtd":3,"nome":"Polo 1"}]';
    const bytes = encode(content);
    const archive = new Uint8Array(await zipStored([{ name, bytes }]).arrayBuffer());
    const body = 30 + name.length;
    const central = body + bytes.byteLength;
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    const result = new Uint8Array(archive.length - bytes.byteLength + compressed.byteLength);
    result.set(archive.subarray(0, body));
    result.set(compressed, body);
    const centralOffset = body + compressed.byteLength;
    result.set(archive.subarray(central), centralOffset);
    const view = new DataView(result.buffer);
    view.setUint16(8, 8, true);
    view.setUint32(18, compressed.length, true);
    view.setUint16(centralOffset + 10, 8, true);
    view.setUint32(centralOffset + 20, compressed.length, true);
    view.setUint32(result.length - 6, centralOffset, true);
    const [entry] = await readZip(new Blob([result]));
    expect(decodeText(await entry.bytes())).toBe(content);
  });

  it('rejects altered file contents', async () => {
    const archive = zipStored([{ name: 'dados.json', bytes: encode('[]') }]);
    const bytes = new Uint8Array(await archive.arrayBuffer());
    bytes[30 + 'dados.json'.length] = 123;
    const [entry] = await readZip(new Blob([bytes]));
    await expect(entry.bytes()).rejects.toThrow('Integridade');
  });

  it('rejects paths that would escape the archive', async () => {
    const archive = zipStored([{ name: '../dados.json', bytes: encode('[]') }]);
    await expect(readZip(archive)).rejects.toThrow('Caminho');
  });

  it('rejects duplicate paths and incomplete archives', async () => {
    const value = { name: 'dados.json', bytes: encode('[]') };
    await expect(readZip(zipStored([value, value]))).rejects.toThrow('repetida');
    await expect(readZip(new Blob([encode('PK')]))).rejects.toThrow('ZIP');
  });
});
