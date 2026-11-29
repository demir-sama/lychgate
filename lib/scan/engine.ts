import { LINK_CLASSES, type LinkClass } from "../classify/classify";
import type { SafeFetchOptions } from "../fetch/http";
import { analyzeTarget, ScanContext } from "./analyze";
import { collectDocs, collectGitHub, collectMarkdown, collectSite, type Collected } from "./sources";
import type { LinkResult, ScanEvent, ScanInput, ScanSummary } from "./types";

type Deps = Pick<SafeFetchOptions, "transport" | "resolver">;

const DEFAULT_BUDGET_MS = 240_000;

/** Health 0..100: living = 1, drifted = 0.5, restless/sealed excluded, dead/zombie = 0. */
export function healthScore(counts: Record<LinkClass, number>): number {
  const scored = counts.living + counts.drifted + counts.tombstone + counts.ghost + counts.zombie;
  if (!scored) return 100;
  return Math.round(((counts.living + counts.drifted * 0.5) / scored) * 100);
}

export function summarize(results: LinkResult[]): ScanSummary {
  const counts = Object.fromEntries(LINK_CLASSES.map((c) => [c, 0])) as Record<LinkClass, number>;
  for (const r of results) counts[r.cls]++;
  return { ...counts, total: results.length, health: healthScore(counts) };
}

export async function collect(input: ScanInput, deps: Deps, onStatus: (m: string) => void): Promise<Collected> {
  switch (input.kind) {
    case "markdown":
      return collectMarkdown(input.text, input.citeDate);
    case "docs":
      return collectDocs(input.docs, input.dates, input.source);
    case "github":
      return collectGitHub(input.repo, deps, onStatus);
    default:
      return collectSite(input.url, { sitemap: input.sitemap, citeDate: input.citeDate }, deps, onStatus);
  }
}

const BUDGET_REASON = "Scan time budget ran out before this link finished.";

/** A link whose analysis threw, or ran out of time: reported as restless, never dropped. */
function unfinished(target: Collected["targets"][number], err: unknown, outOfTime: boolean): LinkResult {
  return {
    url: target.url,
    cls: "restless",
    confidence: 0.2,
    reasons: [outOfTime ? BUDGET_REASON : `Internal error: ${(err as Error).message}`],
    redirects: [],
    occurrences: target.occurrences,
    citeDate: target.citeDate,
    citeSource: target.citeSource,
    ms: 0,
  };
}

/** A mailbox of events and one waiter: producers push, the generator drains. */
class Mailbox {
  private items: ScanEvent[] = [];
  private waiter: (() => void) | null = null;

  push(e: ScanEvent) {
    this.items.push(e);
    this.wake();
  }
  wake() {
    this.waiter?.();
  }
  get size() {
    return this.items.length;
  }
  /** Wait until something is pushed or `wake` is called. */
  async idle() {
    if (this.items.length) return;
    await new Promise<void>((resolve) => (this.waiter = resolve));
    this.waiter = null;
  }
  drain(): ScanEvent[] {
    return this.items.splice(0);
  }
}

/**
 * Run a scan, yielding events as soon as each link is classified.
 * `budgetMs` bounds the whole scan; links not finished in time are reported as restless.
 */
export async function* runScan(input: ScanInput, opts: { deps?: Deps; budgetMs?: number; signal?: AbortSignal } = {}): AsyncGenerator<ScanEvent> {
  const startedAt = Date.now();
  const deps = opts.deps ?? {};
  const mail = new Mailbox();

  let collected: Collected | undefined;
  let failure: Error | undefined;
  let collecting = true;
  collect(input, deps, (message) => mail.push({ type: "status", message }))
    .then(
      (c) => (collected = c),
      (e: Error) => (failure = e),
    )
    .finally(() => {
      collecting = false;
      mail.wake();
    });

  while (collecting || mail.size) {
    await mail.idle();
    yield* mail.drain();
  }
  if (failure || !collected) {
    yield { type: "error", message: failure?.message ?? "Nothing to scan." };
    return;
  }
  const { source, targets, found, capped, docs, warnings } = collected;
  yield { type: "meta", source, total: targets.length, found, capped, docs, warnings };

  const budget = AbortSignal.timeout(opts.budgetMs ?? DEFAULT_BUDGET_MS);
  const signal = opts.signal ? AbortSignal.any([opts.signal, budget]) : budget;
  const ctx = new ScanContext(deps, signal);
  const results: LinkResult[] = [];
  let pending = targets.length;

  for (const target of targets) {
    analyzeTarget(target, ctx)
      .catch((err) => unfinished(target, err, signal.aborted))
      .then((r) => {
        if (signal.aborted && r.cls === "restless" && r.reasons[0]?.startsWith("Could not confirm: aborted")) r.reasons = [BUDGET_REASON];
        results.push(r);
        mail.push({ type: "result", result: r });
        pending--;
        if (pending === 0) mail.wake();
      });
  }

  while (pending > 0 || mail.size) {
    await mail.idle();
    yield* mail.drain();
  }
  yield { type: "done", summary: summarize(results), ms: Date.now() - startedAt };
}
