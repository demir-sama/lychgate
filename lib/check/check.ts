import type { LinkClass } from "../classify/classify";
import { analyzeTarget, ScanContext } from "../scan/analyze";
import type { LinkResult, Target } from "../scan/types";
import { canonicalUrl } from "../util/url";

export const MAX_CHECK_URLS = 100;
export const REASON_MAX = 300;
export const DEFAULT_BUDGET_MS = 50_000;

export type CheckResult = { url: string; cls: LinkClass; reason: string; snapshot?: { url: string; timestamp: string } };

type Deps = ConstructorParameters<typeof ScanContext>[0];

const SNAPSHOT_URL = /^https:\/\/web\.archive\.org\/web\/\d{4,14}/;

const cut = (s: string) => (s.length > REASON_MAX ? `${s.slice(0, REASON_MAX - 1)}…` : s);

/** Map a scan result to what the Lens receives: first reason, capped; a snapshot only with an archive address. */
export function toCheckResult(submitted: string, r: LinkResult): CheckResult {
  const out: CheckResult = { url: submitted, cls: r.cls, reason: cut(r.reasons[0] ?? "") };
  if (r.snapshot && typeof r.snapshot.url === "string" && SNAPSHOT_URL.test(r.snapshot.url)) {
    out.snapshot = { url: r.snapshot.url, timestamp: r.snapshot.timestamp };
  }
  return out;
}

/** Classify up to 100 distinct URLs with the scanner's own engine. Never throws. */
export async function checkUrls(urls: string[], opts: { deps?: Deps; signal?: AbortSignal; budgetMs?: number } = {}): Promise<CheckResult[]> {
  const seen = new Set<string>();
  const items: Array<{ submitted: string; canon: string }> = [];
  for (const submitted of urls) {
    const canon = canonicalUrl(submitted);
    if (!canon || seen.has(canon)) continue;
    seen.add(canon);
    items.push({ submitted, canon });
    if (items.length >= MAX_CHECK_URLS) break;
  }
  const budget = AbortSignal.timeout(opts.budgetMs ?? DEFAULT_BUDGET_MS);
  const signal = opts.signal ? AbortSignal.any([opts.signal, budget]) : budget;
  const ctx = new ScanContext(opts.deps ?? {}, signal);
  return Promise.all(
    items.map(async ({ submitted, canon }): Promise<CheckResult> => {
      const target: Target = { url: canon, occurrences: [], citeSource: "none" };
      try {
        const r = await analyzeTarget(target, ctx);
        const res = toCheckResult(submitted, r);
        if (signal.aborted && r.cls === "restless") res.reason = "Did not finish in time.";
        return res;
      } catch {
        return { url: submitted, cls: "restless", reason: signal.aborted ? "Did not finish in time." : "Internal error." };
      }
    }),
  );
}
