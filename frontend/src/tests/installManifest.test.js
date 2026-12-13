import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('declares a standalone app with correctly sized local PNG icons', () => {
  const html = readFileSync('index.html', 'utf8');
  const document = new DOMParser().parseFromString(html, 'text/html');
  const manifestPath = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
  expect(manifestPath).toBe('/manifest.webmanifest');

  const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
  expect(manifest).toMatchObject({
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    short_name: 'FAMO',
  });
  expect(manifest.icons).toEqual(expect.arrayContaining([
    { src: '/famo-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/famo-512.png', sizes: '512x512', type: 'image/png' },
  ]));

  for (const size of [192, 512]) {
    const png = readFileSync(`public/famo-${size}.png`);
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.toString('ascii', 12, 16)).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
  }
});
