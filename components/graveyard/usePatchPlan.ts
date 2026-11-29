"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fixPreview } from "@/lib/fix/panel";
import { basisMap, defaultChoice, replacementMap, type Choice, type Found, type Lookup } from "@/lib/patch/choice";
import { LOOKUP_CONCURRENCY, lookupTargets, runPool, seedChoices } from "@/lib/patch/lookups";
import { patchMarkdown } from "@/lib/patch/patch";
import type { Doc, LinkResult } from "@/lib/scan/types";

/**
 * What the person chose per link, and everything that follows from it: the replacement map, the patched
 * files and the pull-request preview. Lookups run only when the button is pressed (epitaph R5.9, R5.10).
 */
export function usePatchPlan(results: LinkResult[], docs: Doc[], lookups: Record<string, Lookup>, lookupMany: (url: string) => Promise<void>, cue: (c: "resurrect", force?: boolean) => void) {
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [looking, setLooking] = useState(false);
  // Links whose choice the person set themselves; lookups never overwrite these (epitaph R5.10).
  const touched = useRef(new Set<string>());

  const found = useMemo(() => {
    const f: Record<string, Found | null> = {};
    for (const [url, l] of Object.entries(lookups)) f[url] = l.state === "done" ? l.replacement : null;
    return f;
  }, [lookups]);
  const replacements = useMemo(() => replacementMap(results, choices, found), [results, choices, found]);
  const patched = useMemo(() => docs.map((d) => ({ doc: d, ...patchMarkdown(d.content, replacements) })), [docs, replacements]);
  const bases = useMemo(() => basisMap(results, choices, found), [results, choices, found]);
  const fix = useMemo(() => fixPreview(docs, replacements, bases), [docs, replacements, bases]);
  const targets = useMemo(() => lookupTargets(results, choices, lookups), [results, choices, lookups]);
  const changedCount = patched.reduce((n, p) => n + p.changed.length, 0);

  // New links get their default choice; once lookups answer, untouched links follow preferredChoice (R5.1, R5.9).
  useEffect(() => {
    setChoices((c) => {
      const withDefaults = { ...c };
      for (const r of results) if (!(r.url in withDefaults)) withDefaults[r.url] = defaultChoice(r);
      return seedChoices(results, withDefaults, touched.current, lookups);
    });
  }, [results, lookups]);

  const choose = useCallback(
    (url: string, c: Choice) => {
      touched.current.add(url);
      setChoices((m) => ({ ...m, [url]: c }));
      if (c !== "keep") cue("resurrect", true);
    },
    [cue],
  );
  const reset = useCallback(() => {
    touched.current = new Set();
    setChoices({});
  }, []);

  // Only the press starts lookups: at most 20, two at a time.
  async function lookForReplacements() {
    setLooking(true);
    try {
      await runPool(targets, LOOKUP_CONCURRENCY, (u) => lookupMany(u));
    } finally {
      setLooking(false);
    }
  }

  return { choices, choose, reset, found, patched, fix, targets, changedCount, looking, lookForReplacements };
}
