/** Counting semaphore. Waiters are released in arrival order. */
export class Semaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(readonly max: number) {
    if (!(max >= 1)) throw new Error("semaphore max must be >= 1");
  }

  get running() {
    return this.active;
  }

  get waiting() {
    return this.waiters.length;
  }

  async acquire(): Promise<() => void> {
    if (this.active >= this.max) await new Promise<void>((wake) => this.waiters.push(wake));
    this.active++;
    return this.makeRelease();
  }

  private makeRelease() {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.active--;
      this.waiters.shift()?.();
    };
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await task();
    } finally {
      release();
    }
  }
}

/** Wait `ms` milliseconds, or less if `signal` aborts. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (ms <= 0 || signal?.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
  });
}

function hostKey(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "invalid";
  }
}

/**
 * Per-host cap (8 by default) inside a global cap (24 by default). A host that answered 429 or 503 can be
 * put on a cooldown with `cool`, and new requests to it wait until the cooldown ends.
 */
export class HostLimiter {
  private readonly perHostGates = new Map<string, Semaphore>();
  private readonly pausedUntil = new Map<string, number>();
  private readonly overall: Semaphore;

  constructor(
    readonly perHost = 8,
    globalMax = 24,
  ) {
    this.overall = new Semaphore(globalMax);
  }

  private gate(host: string): Semaphore {
    let gate = this.perHostGates.get(host);
    if (!gate) {
      gate = new Semaphore(this.perHost);
      this.perHostGates.set(host, gate);
    }
    return gate;
  }

  activeFor(host: string) {
    return this.perHostGates.get(host)?.running ?? 0;
  }

  /** Pause new requests to this URL's host for `ms`. A later call can lengthen a pause and never shortens it. */
  cool(url: string, ms: number, now = Date.now()) {
    const host = hostKey(url);
    this.pausedUntil.set(host, Math.max(this.pausedUntil.get(host) ?? 0, now + ms));
  }

  cooledUntil(url: string) {
    return this.pausedUntil.get(hostKey(url)) ?? 0;
  }

  async run<T>(url: string, task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const host = hostKey(url);
    const wait = (this.pausedUntil.get(host) ?? 0) - Date.now();
    if (wait > 0) await pause(wait, signal);
    return this.gate(host).run(() => this.overall.run(task));
  }
}
