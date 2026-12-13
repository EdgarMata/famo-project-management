import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('declares a standalone app with correctly sized local PNG icons', () => {
  const html = readFileSync('index.html', 'utf8');
  const document = new DOMParser().parseFromString(html, 'text/html');
  const manifestPath = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
  expect(manifestPath).toBe('/manifest-v2.webmanifest');

  const manifest = JSON.parse(readFileSync(`public${manifestPath}`, 'utf8'));
  expect(manifest).toMatchObject({
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    name: 'FAMO — Gestão de Projetos',
    short_name: 'FAMO',
  });
  expect(manifest.icons).toEqual([
    { src: '/famo-192-v2.png', sizes: '192x192', type: 'image/png' },
    { src: '/famo-512-v2.png', sizes: '512x512', type: 'image/png' },
  ]);

  for (const icon of manifest.icons) {
    const png = readFileSync(`public${icon.src}`);
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.toString('ascii', 12, 16)).toBe('IHDR');
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
  }
});
