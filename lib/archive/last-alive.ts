// STUB (task 1, part A): tests compile against this; the chooser is not written yet.
import type { Snapshot } from "./wayback";

export const LAST_ALIVE_MAX_ROWS = 240;
export const LAST_ALIVE_MAX_FETCHES = 12;

export type LastAlive =
  | { snapshot: Snapshot; beforeCite: boolean }
  | { none: "epitaphs" }
  | { none: "empty" };

export async function chooseLastAlive(_input: {
  rows: Snapshot[];
  citeDate?: Date | null;
  readBody: (s: Snapshot) => Promise<string | null>;
  maxFetches?: number;
}): Promise<LastAlive> {
  return { none: "empty" };
}
