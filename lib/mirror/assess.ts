/** Decides whether a snapshot holds a page worth mirroring (R5). Messages are static: no text from the page. */
import type { Block, Inline, Mirror, Signals } from "./model";

export type AssessReason = "empty" | "redirect-stub" | "login-wall";
export type Assessment = { ok: true } | { ok: false; reason: AssessReason; message: string };

export const THRESHOLDS = { empty: 200, stub: 400, loginPhrase: 600, loginPassword: 1500 } as const;

export const LOGIN_PHRASES = [
  "sign in to continue",
  "log in to continue",
  "log in to view",
  "login required",
  "members only",
  "subscribe to continue reading",
] as const;

export const ASSESS_MESSAGES: Record<AssessReason, string> = {
  empty: "The archived page has almost no readable text of its own.",
  "redirect-stub": "The archived page is a redirect with no content of its own.",
  "login-wall": "The archived page is a sign-in or members-only wall with no readable content.",
};

const NO_SIGNALS: Signals = { passwordField: false, metaRefresh: false, scriptRedirect: false };

function inlineText(list: Inline[]): string {
  let s = "";
  for (const n of list) {
    if (n.t === "text") s += n.v;
    else if (n.t === "br") s += " ";
    else if (n.t === "img") s += n.alt;
    else s += inlineText(n.v);
  }
  return s;
}

function blockText(list: Block[], out: string[], depth: number): void {
  if (depth > 8) return;
  for (const b of list) {
    if (b.t === "h" || b.t === "p") out.push(inlineText(b.v));
    else if (b.t === "code") out.push(b.v);
    else if (b.t === "quote") blockText(b.v, out, depth + 1);
    else if (b.t === "table") for (const r of b.rows) out.push(r.join(" "));
    else
      for (const it of b.items) {
        out.push(inlineText(it.v));
        blockText(it.children, out, depth + 1);
      }
  }
}

/** The kept text of a mirror, whitespace collapsed. */
export function mirrorText(blocks: Block[]): string {
  const out: string[] = [];
  blockText(blocks, out, 0);
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * The redirect and login checks come first: a stub or a sign-in wall is usually short, and naming it is more useful
 * than "empty". Everything else under 200 characters is empty (R5.2 to R5.4).
 */
export function assessMirror(mirror: Pick<Mirror, "blocks">, signals: Signals = NO_SIGNALS): Assessment {
  try {
    const text = mirrorText(mirror.blocks);
    const len = text.length;
    const lower = text.toLowerCase();
    const bad = (reason: AssessReason): Assessment => ({ ok: false, reason, message: ASSESS_MESSAGES[reason] });
    if ((signals.metaRefresh || signals.scriptRedirect) && len < THRESHOLDS.stub) return bad("redirect-stub");
    if (
      (signals.passwordField && len < THRESHOLDS.loginPassword) ||
      (len < THRESHOLDS.loginPhrase && LOGIN_PHRASES.some((p) => lower.includes(p)))
    ) {
      return bad("login-wall");
    }
    if (mirror.blocks.length === 0 || len < THRESHOLDS.empty) return bad("empty");
    return { ok: true };
  } catch {
    return { ok: false, reason: "empty", message: ASSESS_MESSAGES.empty };
  }
}
