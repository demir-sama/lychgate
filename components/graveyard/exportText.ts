import type { LinkClass } from "@/lib/classify/classify";
import { choiceSummary, reasonText, type Choice, type Found } from "@/lib/patch/choice";
import type { LinkResult } from "@/lib/scan/types";
import { SPIRITS, fmtTs } from "./spirits";

/** Hand a string to the browser as a file. */
export function download(name: string, content: string, type = "text/markdown") {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function reportMarkdown(source: string, health: number, total: number, sorted: LinkResult[]): string {
  const lines = [`# Lychgate report: ${source}`, "", `Health ${health}/100 · ${total} links`, ""];
  for (const r of sorted) {
    lines.push(`- **${SPIRITS[r.cls].label}** ${r.url}${r.snapshot ? ` → [snapshot ${fmtTs(r.snapshot.timestamp)}](${r.snapshot.url})` : ""}`);
    lines.push(`  - ${r.reasons.join(" ")}`);
  }
  return lines.join("\n") + "\n";
}

const cell = (s: string) => s.replace(/\|/g, "\\|");

export function prDescription(source: string, health: number, counts: Record<LinkClass, number>, results: LinkResult[], choices: Record<string, Choice>, found: Record<string, Found | null>): string {
  const { snapshot, replacement } = choiceSummary(results, choices, found);
  const pointed = [snapshot.length ? `${snapshot.length} at the Wayback Machine snapshot closest to when each link was cited` : "", replacement.length ? `${replacement.length} at a living replacement` : ""].filter(Boolean);
  const lines = [
    "## Resurrect dead links",
    "",
    `Lychgate found ${counts.tombstone + counts.ghost + counts.zombie} dead or unsafe links in ${source} (health ${health}/100). This PR points ${pointed.join(" and ") || "none of them anywhere new"}.`,
  ];
  if (snapshot.length) {
    lines.push("", "### Wayback snapshots", "", "| Link | Diagnosis | Snapshot |", "|---|---|---|");
    for (const r of snapshot) lines.push(`| ${r.url} | ${SPIRITS[r.cls].label}: ${cell(r.reasons[0])} | [${fmtTs(r.snapshot!.timestamp)}](${r.snapshot!.url}) |`);
  }
  if (replacement.length) {
    lines.push("", "### Living replacements", "", "| Link | Diagnosis | Replacement | Found by | Sure |", "|---|---|---|---|---|");
    for (const { r, found: f } of replacement) lines.push(`| ${r.url} | ${SPIRITS[r.cls].label}: ${cell(r.reasons[0])} | ${f.url} | ${reasonText(f.reason)} | ${Math.round(f.confidence * 100)}% |`);
  }
  lines.push("", "_Checked with [Lychgate](https://github.com/demir-sama/lychgate)._");
  return lines.join("\n") + "\n";
}
