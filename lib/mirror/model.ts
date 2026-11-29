/** The closed model a mirror is built from (design.md). Only text and validated URLs can live here. */

export type Inline =
  | { t: "text"; v: string }
  | { t: "strong" | "em" | "code"; v: Inline[] } // code holds text only
  | { t: "link"; href: string; v: Inline[] } // href already passed safeHref
  | { t: "img"; src: string; alt: string } // src already passed safeImageSrc
  | { t: "br" };

export type Block =
  | { t: "h"; level: 1 | 2 | 3 | 4; v: Inline[] }
  | { t: "p"; v: Inline[] }
  | { t: "list"; ordered: boolean; items: Array<{ v: Inline[]; children: Block[] }> }
  | { t: "quote"; v: Block[] }
  | { t: "code"; v: string }
  | { t: "table"; rows: string[][]; header: boolean }; // cells are plain text

export type Mirror = {
  title: string;
  lang: string;
  blocks: Block[];
  words: number;
  truncated: boolean;
  /** True when a cap of the extractor (blocks, table cells or rows) cut content (task 6). */
  shortened?: boolean;
  snapshotTimestamp: string;
  /** The capture that was asked for, when the archive served another one (see `servedNote`). */
  requestedTimestamp?: string;
  original: string;
  snapshotUrl: string;
};

/** What the page itself showed, read from the raw snapshot (R3.1, R5). */
export type Signals = { passwordField: boolean; metaRefresh: boolean; scriptRedirect: boolean };

export type Extracted = { title: string; lang: string; blocks: Block[]; words: number; signals: Signals; shortened?: boolean };
