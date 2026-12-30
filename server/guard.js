// Slows down guessing at room codes: four digits is only 10,000 possibilities.
// Two limits: per address, with blocks that double each time, and one for the
// whole server, so that changing address (or faking a header) doesn't help much.

export function createGuard({ joinMisses, joinWindowMs, joinBlockMs, joinMaxBlockMs, serverMisses, serverWindowMs }) {
  const clients = new Map(); // address -> { misses: [time], until, strikes, last }
  let recent = []; // times of wrong codes from everyone

  /** Seconds before this address may try a code, and why. */
  const wait = (address, now = Date.now()) => {
    recent = recent.filter((t) => now - t < serverWindowMs);
    const own = (clients.get(address)?.until ?? 0) - now;
    const all = recent.length >= serverMisses ? recent[0] + serverWindowMs - now : 0;
    const ms = Math.max(own, all);
    return ms > 0 ? { seconds: Math.ceil(ms / 1000), everyone: all > own } : null;
  };

  return {
    wait,
    /** Record a wrong code. Returns the wait it caused, if any. */
    miss(address, now = Date.now()) {
      recent.push(now);
      const c = clients.get(address) ?? { misses: [], until: 0, strikes: 0, last: 0 };
      clients.set(address, c);
      c.last = now;
      c.misses = [...c.misses.filter((t) => now - t < joinWindowMs), now];
      if (c.misses.length >= joinMisses) {
        c.until = now + Math.min(joinMaxBlockMs, joinBlockMs * 2 ** c.strikes++);
        c.misses = [];
      }
      return wait(address, now);
    },
    /** Forget addresses that have behaved for an hour. */
    sweep(now = Date.now()) {
      for (const [address, c] of clients) if (now > c.until && now - c.last > 60 * 60_000) clients.delete(address);
    },
  };
}

/** An IPv6 connection usually owns a whole /64, so count that as one address. */
function group(ip) {
  if (!ip.includes(':') || ip.startsWith('::ffff:')) return ip;
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const full = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return full.slice(0, 4).map((part) => (parseInt(part, 16) || 0).toString(16)).join(':');
}

/**
 * Who is connecting. Behind Render's proxy the socket address is the proxy, so
 * read the header it sets. Headers are ignored unless we are behind a proxy,
 * because anyone can send them.
 */
export function clientAddress({ headers, address }, trustProxy) {
  if (trustProxy) {
    const forwarded =
      headers['cf-connecting-ip'] || headers['true-client-ip'] || String(headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (forwarded) return group(String(forwarded));
  }
  return group(address);
}
