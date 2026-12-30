import { createApp } from './app.js';

const env = (name, fallback) => (process.env[name] ? Number(process.env[name]) : fallback);

const app = await createApp({ maxRooms: env('MAX_ROOMS', 40), maxMatches: env('MAX_MATCHES', 3), maxFighters: env('MAX_FIGHTERS', 16) });
const port = await app.listen(env('PORT', 3000), '0.0.0.0');
console.log(`Wobble Royale on http://localhost:${port}`);

// Render sends SIGTERM on every deploy: tell players before going.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await app.close('restart');
    process.exit(0);
  });
}
