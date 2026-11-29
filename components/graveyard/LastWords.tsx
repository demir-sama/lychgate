import type { LinkResult } from "@/lib/scan/types";

/**
 * The sentence a ghost page used to say it has ended. It is untrusted page text:
 * React renders it as text, and it only appears for a ghost that has one.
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
