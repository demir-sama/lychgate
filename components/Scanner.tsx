"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LinkClass } from "@/lib/classify/classify";
import { scanFixTarget } from "@/lib/fix/panel";
import { LOOKUP_CONCURRENCY, runPool } from "@/lib/patch/lookups";
import { unifiedDiff } from "@/lib/patch/patch";
import { LOST_WEB_ID, SAMPLE_MD, type Preset } from "@/lib/presets";
import { validateSiteInput } from "@/lib/scan/validate";
import { wayBackCount, wayBackLine, wayBackTargets } from "@/lib/scan/wayback";
import { Exports } from "./graveyard/Exports";
import { FixPanel } from "./graveyard/FixPanel";
import { GateScene, fogFor } from "./graveyard/GateScene";
import { GraveCard, graveId } from "./graveyard/GraveCard";
import { GraveList, sortGraves } from "./graveyard/GraveList";
import { Plot } from "./graveyard/Plot";
import { ScanForm, type FormValues } from "./graveyard/ScanForm";
import { Seance } from "./graveyard/Seance";
import { Bestiary, FilterChips, Summary } from "./graveyard/Summary";
import { Topbar } from "./graveyard/Topbar";
import { download, prDescription, reportMarkdown } from "./graveyard/exportText";
import { ORDER, RESURRECTABLE } from "./graveyard/spirits";
import { useGraveKeys } from "./graveyard/useGraveKeys";
import { useLookups } from "./graveyard/useLookups";
import { useMirror } from "./graveyard/useMirror";
import { usePatchPlan } from "./graveyard/usePatchPlan";
import { useScan } from "./graveyard/useScan";
import { useSettings } from "./graveyard/useSettings";
import { useShare } from "./graveyard/useShare";

/** Composition root: it owns what crosses several children (form, choices, dialogs) and hands the rest to hooks (design D7). */
export default function Scanner() {
  const [v, setV] = useState<FormValues>({ mode: "github", repo: "jlevy/the-art-of-command-line", site: "", sitemap: false, md: SAMPLE_MD, citeDate: "" });
  const [siteError, setSiteError] = useState("");
  const [filter, setFilter] = useState<LinkClass | "all">("all");
  const [openGrave, setOpenGrave] = useState<string | null>(null);
  const [seance, setSeance] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [scanTarget, setScanTarget] = useState<{ slug: string; defaultBranch: boolean } | null>(null);
  const [fixOpen, setFixOpen] = useState(false);
  // The preset the input still matches (any edit clears it), and the preset the last scan started from (epitaph R6.2).
  const [presetId, setPresetId] = useState<string | null>(null);
  const [scanPreset, setScanPreset] = useState<string | null>(null);
  const [counting, setCounting] = useState(false);
  const countedFor = useRef<unknown>(null);
  const fixBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const { daylight, sound, toggleDaylight, toggleSound, cue } = useSettings();
  const { state, start, stop } = useScan({
    // One voice per frame: the worst spirit in the batch speaks.
    onBatch: (b) => {
      const worst = b.map((r) => r.cls).sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y))[0];
      if (worst) cue(worst);
    },
    onDone: () => cue("done", true),
  });
  const { results, docs, summary, source, total, status, error, warnings } = state;
  const running = state.phase === "running";
  const { lookups, lookup, lookupMany, reset: resetLookups } = useLookups();
  const mirror = useMirror(running);
  const plan = usePatchPlan(results, docs, lookups, lookupMany, cue);
  const shared = useShare();

  const counts = useMemo(() => {
    const c = Object.fromEntries(ORDER.map((k) => [k, 0])) as Record<LinkClass, number>;
    for (const r of results) c[r.cls]++;
    return c;
  }, [results]);
  const scored = counts.living + counts.drifted + counts.tombstone + counts.ghost + counts.zombie;
  const health = summary?.health ?? (scored ? Math.round(((counts.living + counts.drifted * 0.5) / scored) * 100) : 100);
  const started = running || results.length > 0 || total > 0;
  const dead = counts.tombstone + counts.ghost + counts.zombie;

  // Fog density follows health: a healthy site has a clear night.
  useEffect(() => {
    document.documentElement.style.setProperty("--fog", fogFor(health, started));
  }, [health, started]);

  const sorted = useMemo(() => sortGraves(results, filter), [results, filter]);

  // The lost-web count: once, right after that preset's scan ends, ask about dead links with no snapshot (R6.3).
  useEffect(() => {
    if (!summary || scanPreset !== LOST_WEB_ID || countedFor.current === summary) return;
    countedFor.current = summary;
    const t = wayBackTargets(results, {});
    if (!t.length) return;
    setCounting(true);
    runPool(t, LOOKUP_CONCURRENCY, (u) => lookup(u)).finally(() => setCounting(false));
  }, [summary, scanPreset, results, lookup]);
  const showCount = !!summary && !running && scanPreset === LOST_WEB_ID && presetId === LOST_WEB_ID;
  const countLine = showCount ? (counting ? "Counting the ways back…" : wayBackLine(wayBackCount(results, plan.found))) : null;

  function change(p: Partial<FormValues>) {
    setV((o) => ({ ...o, ...p }));
    if ("repo" in p || "site" in p || "md" in p || "citeDate" in p) setPresetId(null);
    if ("site" in p) setSiteError("");
  }

  function scan(e: React.FormEvent) {
    e.preventDefault();
    let siteUrl = v.site;
    if (v.mode === "site") {
      const check = validateSiteInput(v.site);
      if (!check.ok) {
        setSiteError(check.message);
        inputRef.current?.focus();
        return;
      }
      siteUrl = check.url;
      setSiteError("");
    }
    plan.reset();
    resetLookups();
    mirror.reset();
    shared.reset();
    setScanPreset(presetId);
    setCounting(false);
    countedFor.current = null;
    setFilter("all");
    setOpenGrave(null);
    setSeance(null);
    setFixOpen(false);
    // The pull request goes to the repository the scan started with, not whatever the input says later.
    setScanTarget(scanFixTarget(v.mode, v.repo));
    cue("open", true);
    const body =
      v.mode === "github" ? { kind: "github", repo: v.repo } : v.mode === "site" ? { kind: "site", url: siteUrl, sitemap: v.sitemap, citeDate: v.citeDate } : { kind: "markdown", text: v.md, citeDate: v.citeDate };
    void start(body);
  }

  function applyPreset(p: Preset) {
    setPresetId(p.id);
    setV((o) => ({ ...o, mode: p.mode, ...(p.mode === "github" ? { repo: p.value } : p.mode === "markdown" ? { md: p.value } : {}), ...(p.mode !== "github" ? { citeDate: p.citeDate ?? "" } : {}) }));
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function downloadDiff() {
    const diff = plan.patched.map((p) => unifiedDiff(p.doc.path, p.doc.content, p.content)).filter(Boolean).join("\n");
    download("lychgate.diff", diff || "# no changes selected\n", "text/x-diff");
  }

  async function copyPr() {
    const text = prDescription(source, health, counts, results, plan.choices, plan.found);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      download("pr-description.md", text);
    }
  }

  const focusGrave = useCallback((url: string) => {
    const el = document.getElementById(graveId(url));
    if (!el) return;
    setOpenGrave(url);
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, []);

  useGraveKeys({ inputRef, listRef, sorted, setOpenGrave, setSeance });

  const mirrorOf = (r: (typeof results)[number]) => ({ state: mirror.stateOf(r), scanning: running, onPress: () => void mirror.request(r) });
  const current = seance ? (results.find((x) => x.url === seance) ?? null) : null;

  return (
    <>
      <Topbar sound={sound} daylight={daylight} onSound={toggleSound} onDaylight={toggleDaylight} />

      <header className="hero">
        <GateScene open={running} />
        <div className="hero-copy">
          <p className="eyebrow">Kiroween 2026 · a link checker in costume</p>
          <h1>
            Every dead link,
            <br />
            <em>and how it died.</em>
          </h1>
          <p className="lede">Lychgate walks your docs, names each broken link&rsquo;s cause of death, and brings it back from the Wayback Machine copy closest to the day you cited it.</p>
        </div>
      </header>

      <main className="shell" id="main">
        <ScanForm v={v} siteError={siteError} running={running} inputRef={inputRef} onChange={change} onSubmit={scan} onStop={stop} onPreset={applyPreset} />

        <div className="live" aria-live="polite" aria-atomic="false">
          {status && (
            <p className={`status ${running ? "is-running" : ""}`}>
              {running && <span className="wisp" aria-hidden="true" />}
              {status}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {warnings.map((w) => (
            <p key={w} className="warn">
              {w}
            </p>
          ))}
        </div>

        {countLine && (
          <p className="status" role="status">
            {countLine}
          </p>
        )}

        {!started && <Bestiary />}

        {started && total > 0 && (
          <section className="yard" aria-labelledby="yard-h">
            <Summary health={health} settled={!!summary} source={source} checked={results.length} total={total} dead={dead} />
            <Plot results={results} total={total} onPick={(u) => focusGrave(u)} />
            <FilterChips counts={counts} filter={filter} total={results.length} onFilter={setFilter} />

            {summary && (
              <Exports
                health={health}
                docs={docs}
                patched={plan.patched}
                changedCount={plan.changedCount}
                running={running}
                finished
                targets={plan.targets.length}
                looking={plan.looking}
                onLookup={plan.lookForReplacements}
                scanTarget={scanTarget}
                fix={plan.fix}
                fixBtnRef={fixBtnRef}
                onFix={() => setFixOpen(true)}
                onDiff={downloadDiff}
                onCopyPr={copyPr}
                copied={copied}
                onReport={() => download("lychgate-report.md", reportMarkdown(source, health, results.length, sorted))}
                share={shared.share}
                onShare={() => void shared.save(source, results)}
                badgeCopied={shared.badgeCopied}
                onCopyBadge={shared.copyBadge}
              />
            )}

            <GraveList
              results={results}
              filter={filter}
              listRef={listRef}
              card={(r) => (
                <GraveCard
                  key={r.url}
                  r={r}
                  canPatch={docs.length > 0}
                  chosen={(plan.choices[r.url] ?? "keep") !== "keep"}
                  onChoose={(on) => plan.choose(r.url, on ? "snapshot" : "keep")}
                  mirror={mirrorOf(r)}
                  onSeance={r.snapshot || RESURRECTABLE.has(r.cls) ? () => setSeance(r.url) : undefined}
                  open={openGrave === r.url}
                  onToggle={(on) => setOpenGrave((o) => (on ? r.url : o === r.url ? null : o))}
                />
              )}
            />
          </section>
        )}
        {scanTarget?.defaultBranch && (
          <FixPanel
            open={fixOpen}
            repo={scanTarget.slug}
            preview={plan.fix}
            onClose={() => {
              setFixOpen(false);
              requestAnimationFrame(() => fixBtnRef.current?.focus());
            }}
          />
        )}
        <Seance
          r={current}
          docs={docs}
          canPatch={docs.length > 0}
          choice={(seance && plan.choices[seance]) || "keep"}
          lookup={(seance && lookups[seance]) || { state: "idle" }}
          onLookup={lookup}
          mirror={current ? mirrorOf(current) : undefined}
          onChoice={plan.choose}
          onClose={() => {
            const u = seance;
            setSeance(null);
            if (u) requestAnimationFrame(() => document.getElementById(graveId(u))?.focus({ preventScroll: true }));
          }}
        />
      </main>
    </>
  );
}
