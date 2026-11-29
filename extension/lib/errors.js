// One plain sentence per failure (R5.9). No URL, no response body, no error text.

/**
 * @param {number | "timeout" | "network" | string} status
 * @param {number} [retryAfterS]
 * @returns {string}
 */
export function describeError(status, retryAfterS) {
  if (status === "timeout") return "Lychgate took too long to answer. Try again in a moment.";
  if (status === "network") return "Could not reach Lychgate. Check your connection and try again.";
  if (status === 429) {
    const s = Number(retryAfterS);
    if (Number.isFinite(s) && s >= 1) {
      const n = Math.min(Math.ceil(s), 3600);
      return `Lychgate asked for a pause. Try again in ${n} ${n === 1 ? "second" : "seconds"}.`;
    }
    return "Lychgate asked for a pause. Try again in a few minutes.";
  }
  if (status === 403) return "Lychgate refused this request. Update the Lens and try again.";
  if (status === 413) return "This page has too many links to send in one request.";
  if (typeof status === "number" && status >= 500) return "Lychgate had a problem checking those links. Try again.";
  return "Lychgate could not check the links on this page.";
}
