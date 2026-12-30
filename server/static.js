// Serves the built game from dist/. Uses the .br / .gz files made at build time.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

export function staticFiles(root = fileURLToPath(new URL('../dist', import.meta.url))) {
  const isFile = (path) => existsSync(path) && statSync(path).isFile();
  return (req, res) => {
    const plain = (code, text) => {
      res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(text);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'Method not allowed');
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      return plain(400, 'Bad request');
    }
    if (path === '/') path = '/index.html';
    const file = join(root, normalize(path));
    if (!file.startsWith(root + sep) || !isFile(file)) {
      return existsSync(join(root, 'index.html')) ? plain(404, 'Not found') : plain(503, 'The game is not built yet. Run: npm run build');
    }
    const accept = req.headers['accept-encoding'] ?? '';
    let send = file;
    const headers = {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      // Vite puts a content hash in asset names, so those never change.
      'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : path.startsWith('/icons/') ? 'public, max-age=86400' : 'no-cache',
      'x-content-type-options': 'nosniff',
      vary: 'accept-encoding',
    };
    for (const [name, ext] of [['br', '.br'], ['gzip', '.gz']]) {
      if (accept.includes(name) && isFile(file + ext)) {
        send = file + ext;
        headers['content-encoding'] = name;
        break;
      }
    }
    headers['content-length'] = statSync(send).size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    createReadStream(send).pipe(res);
  };
}
