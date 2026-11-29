import type { LinkResult } from "@/lib/scan/types";

/**
 * What a ghost page said to announce its own end. The sentence is untrusted page text and is
 * rendered as text. Nothing shows unless the link is a ghost that has one.
 */
export function LastWords({ r }: { r: Pick<LinkResult, "cls" | "epitaph"> }) {
  if (r.cls !== "ghost" || !r.epitaph) return null;
  return (
    <blockquote className="last-words">
      <p className="last-words-label">Its last words</p>
      <p className="last-words-text">“{r.epitaph}”</p>
    </blockquote>
  );
}
