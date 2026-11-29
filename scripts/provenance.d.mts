export type ProvenanceStatus =
  | "Kiro"
  | "Kiro or outside Kiro (ambiguous base name)"
  | "outside Kiro (no transcript names it)";

export interface TranscriptEvidence {
  earliest: string;
  latest: string;
}

export interface ProvenanceEntry {
  path: string;
  status: ProvenanceStatus;
  earliest?: string;
  latest?: string;
}

export interface Transcript {
  name: string;
  text: string;
}

export function parseTranscript(text: string): string[];
export function parseTranscriptPaths(text: string): string[];
export function collectEvidence(transcripts: Transcript[]): Map<string, TranscriptEvidence>;
export function classify(files: string[], evidence: Map<string, TranscriptEvidence>): ProvenanceEntry[];
export function renderTable(entries: ProvenanceEntry[], newestTranscript: string | null): string;
