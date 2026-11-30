// Chooses the newest archived capture that is not itself dead: a farewell notice or an empty shell.
// Pure apart from the injected `readBody`; page text is parsed and discarded.
import { parseHtml } from "../classify/html";
import { detectEpitaph } from "../classify/signals";
import { fetchSnapshotHtml, findSnapshot, listCaptures, toWaybackTimestamp, type ArchiveDeps, type Snapshot } from "./wayback";

export const LAST_ALIVE_MAX_ROWS = 240;
export const LAST_ALIVE_MAX_FETCHES = 12;

/** A capture whose readable text is shorter than this says (almost) nothing. */
export const SHELL_MAX_TEXT = 200;
/** A loader is a few KB; a script-rendered app is hundreds of KB. At or above this length it is a real page. */
export const SHELL_MAX_BYTES = 32768;

export type CaptureKind = "epitaph" | "shell" | "alive";

/**
 * Judges one capture body. An epitaph is a farewell notice (decided by `detectEpitaph`, first). A shell is a page
 * with almost nothing in it: little text, short body, no link and no redirect. Anything else, and anything that is
 * not a string, is alive. Takes only the body, keeps nothing and never throws.
 */
export function judgeCapture(body: unknown): CaptureKind {
  try {
    if (typeof body !== "string") return "alive";
    const info = parseHtml(body);
    if (detectEpitaph(info.title, info.text) !== null) return "epitaph";
    if (
      info.text.length < SHELL_MAX_TEXT &&
      body.length < SHELL_MAX_BYTES &&
      info.links.length === 0 &&
      info.metaRefresh === undefined
    ) {
      return "shell";
    }
    return "alive";
  } catch {
    return "alive";
  }
}

export type LastAlive =
  | { snapshot: Snapshot; beforeCite: boolean }
  | { none: "epitaphs" }
  | { none: "empty" };

export async function chooseLastAlive(input: {
  rows: Snapshot[];
  citeDate?: Date | null;
  readBody: (s: Snapshot) => Promise<string | null>;
  maxFetches?: number;
}): Promise<LastAlive> {
  try {
    const cap = Math.max(0, Math.floor(input.maxFetches ?? LAST_ALIVE_MAX_FETCHES));
    const seen = new Map<string, Snapshot>();
    for (const r of Array.isArray(input.rows) ? input.rows : []) {
      if (r && r.status === "200" && typeof r.timestamp === "string" && /^\d{14}$/.test(r.timestamp) && !seen.has(r.timestamp)) {
        seen.set(r.timestamp, r);
      }
    }
    const rows = [...seen.values()]
      .sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0))
      .slice(-LAST_ALIVE_MAX_ROWS);
    if (rows.length === 0) return { none: "empty" };

    let limit: string | null = null;
    if (input.citeDate instanceof Date && !Number.isNaN(input.citeDate.getTime())) {
      try {
        limit = toWaybackTimestamp(input.citeDate);
      } catch {
        limit = null;
      }
    }
    const before = limit ? rows.filter((r) => r.timestamp <= limit) : [];
    const beforeCite = before.length > 0;
    const searched = beforeCite ? before : rows;

    let reads = 0;
    let capped = false;
    const memo = new Map<number, boolean>();
    // true when the capture at index i is dead (a farewell notice or an empty shell); null when the cap is spent.
    const isDead = async (i: number): Promise<boolean | null> => {
      const known = memo.get(i);
      if (known !== undefined) return known;
      if (reads >= cap) {
        capped = true;
        return null;
      }
      reads += 1;
      let verdict = false;
      try {
        const body = await input.readBody(searched[i]);
        verdict = typeof body === "string" ? judgeCapture(body) !== "alive" : false;
      } catch {
        verdict = false;
      }
      memo.set(i, verdict);
      return verdict;
    };

    const last = searched.length - 1;
    const newest = await isDead(last);
    if (newest === false) return { snapshot: searched[last], beforeCite };
    if (newest === null) return { none: "empty" };

    let lo = -1;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      const e = await isDead(mid);
      if (e === null) break;
      if (e) hi = mid;
      else lo = mid;
    }
    if (lo >= 0) return { snapshot: searched[lo], beforeCite };
    return capped ? { none: "empty" } : { none: "epitaphs" };
  } catch {
    return { none: "empty" };
  }
}

export type FoundAlive = { snapshot: Snapshot | null; beforeCite: boolean; onlyEpitaphs: boolean };

/**
 * The way back for a dead link: the newest capture that is not a farewell notice.
 * Starts with today's single lookup and reads that one capture; lists monthly captures only when it is
 * missing or is itself a farewell. Never throws. Page text is parsed by the chooser and dropped here.
 */
export async function findLastAlive(
  url: string,
  citeDate: Date | null | undefined,
  deps: ArchiveDeps,
  readBody: (s: Snapshot) => Promise<string | null> = (s) => fetchSnapshotHtml(s, deps),
): Promise<FoundAlive> {
  const found = (r: { snapshot: Snapshot; beforeCite: boolean }): FoundAlive => ({
    snapshot: r.snapshot,
    beforeCite: !!citeDate && r.beforeCite,
    onlyEpitaphs: false,
  });
  try {
    const first = (await findSnapshot(url, citeDate, deps)).snapshot;
    if (first) {
      const r = await chooseLastAlive({ rows: [first], citeDate, readBody });
      if ("snapshot" in r) return found(r);
    }
    let list: Snapshot[];
    try {
      list = await listCaptures(url, deps);
    } catch {
      // An epitaph in hand is never offered, and "every capture is one" is not known.
      if (first) return { snapshot: null, beforeCite: false, onlyEpitaphs: false };
      const latest = (await findSnapshot(url, null, deps)).snapshot;
      return { snapshot: latest, beforeCite: false, onlyEpitaphs: false };
    }
    const r = await chooseLastAlive({ rows: first ? [...list, first] : list, citeDate, readBody });
    if ("snapshot" in r) return found(r);
    return { snapshot: null, beforeCite: false, onlyEpitaphs: r.none === "epitaphs" };
  } catch {
    return { snapshot: null, beforeCite: false, onlyEpitaphs: false };
  }
}
