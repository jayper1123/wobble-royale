// Website icons and the web app manifest: present, the right size, and served.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { server } from './helpers.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const file = (path) => readFileSync(`${publicDir}/${path}`);
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

/** Width and height from a PNG's header. */
function pngSize(data) {
  assert.equal(data.subarray(1, 4).toString(), 'PNG');
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

const PNGS = { 'favicon-16x16': 16, 'favicon-32x32': 32, 'apple-touch-icon': 180, 'icon-192': 192, 'icon-512': 512, 'icon-maskable-512': 512 };

test('every icon file exists at its stated size', () => {
  for (const [name, size] of Object.entries(PNGS)) assert.deepEqual(pngSize(file(`icons/${name}.png`)), [size, size], name);
});

test('favicon.ico holds the tab sizes', () => {
  const ico = file('favicon.ico');
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2)], [0, 1], 'an icon file');
  const sizes = [];
  for (let i = 0; i < ico.readUInt16LE(4); i++) {
    const at = 6 + 16 * i;
    const image = ico.subarray(ico.readUInt32LE(at + 12), ico.readUInt32LE(at + 12) + ico.readUInt32LE(at + 8));
    assert.deepEqual(pngSize(image), [ico[at], ico[at + 1]]);
    sizes.push(ico[at]);
  }
  assert.deepEqual(sizes, [16, 32, 48]);
});

test('the manifest is valid and its icons are the sizes it says', () => {
  const m = JSON.parse(file('manifest.webmanifest'));
  assert.deepEqual([m.name, m.short_name, m.display], ['Wobble Royale', 'Wobble', 'standalone']);
  assert.match(m.theme_color, /^#[0-9a-f]{6}$/);
  assert.match(m.background_color, /^#[0-9a-f]{6}$/);
  assert.ok(m.start_url);
  for (const icon of m.icons) {
    assert.equal(pngSize(file(icon.src)).join('x'), icon.sizes, icon.src);
    assert.equal(icon.type, 'image/png');
  }
  assert.ok(m.icons.some((i) => i.sizes === '192x192'));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  // Android and iOS both take the theme colour from the page as well.
  assert.ok(html.includes(`name="theme-color" content="${m.theme_color}"`));
});

test('the page links everything', () => {
  for (const tag of [
    'rel="icon" href="/favicon.ico"',
    'href="/icons/favicon-32x32.png"',
    'href="/icons/favicon-16x16.png"',
    'rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png"',
    'rel="manifest" href="/manifest.webmanifest"',
    'name="apple-mobile-web-app-capable" content="yes"',
    'name="apple-mobile-web-app-status-bar-style"',
    'name="theme-color"',
  ]) assert.ok(html.includes(tag), tag);
});

test('the game server serves them with the right types', async () => {
  const s = await server({ dist: publicDir });
  const paths = { '/favicon.ico': 'image/x-icon', '/manifest.webmanifest': 'application/manifest+json' };
  for (const name of Object.keys(PNGS)) paths[`/icons/${name}.png`] = 'image/png';
  for (const [path, type] of Object.entries(paths)) {
    const res = await fetch(s.url + path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-type'), type, path);
    assert.equal((await res.arrayBuffer()).byteLength, file(path.slice(1)).length, path);
  }
  await s.close();
});
