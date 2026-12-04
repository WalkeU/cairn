// In-memory limiters (single process, single user: no Redis needed).

/** Fixed window: at most `limit` hits per key per window. */
export class WindowLimiter {
  private hits = new Map<string, { n: number; reset: number }>();
  constructor(private limit: number, private windowMs: number) {}

  hit(key: string): { ok: boolean; retryAfterSec: number } {
    const now = Date.now();
    let e = this.hits.get(key);
    if (!e || e.reset <= now) {
      e = { n: 0, reset: now + this.windowMs };
      this.hits.set(key, e);
    }
    e.n++;
    return { ok: e.n <= this.limit, retryAfterSec: Math.ceil((e.reset - now) / 1000) };
  }

  sweep() {
    const now = Date.now();
    for (const [k, e] of this.hits) if (e.reset <= now) this.hits.delete(k);
  }

  clear() {
    this.hits.clear();
  }
}

/**
 * Per-account lockout with exponential backoff: after `free` failures each
 * further failure locks the account for 30 s, 60 s, 120 s ... up to 15 min.
 */
export class Lockout {
  private state = new Map<string, { n: number; until: number; last: number }>();
  constructor(private free = 5, private baseMs = 30_000, private maxMs = 15 * 60_000) {}

  retryAfterSec(key: string): number {
    const e = this.state.get(key);
    if (!e) return 0;
    const left = e.until - Date.now();
    return left > 0 ? Math.ceil(left / 1000) : 0;
  }

  fail(key: string) {
    const now = Date.now();
    const e = this.state.get(key) ?? { n: 0, until: 0, last: now };
    e.n++;
    e.last = now;
    if (e.n >= this.free) e.until = now + Math.min(this.baseMs * 2 ** (e.n - this.free), this.maxMs);
    this.state.set(key, e);
  }

  success(key: string) {
    this.state.delete(key);
  }

  sweep() {
    const now = Date.now();
    for (const [k, e] of this.state) if (e.until < now && now - e.last > 60 * 60_000) this.state.delete(k);
  }

  clear() {
    this.state.clear();
  }
}
