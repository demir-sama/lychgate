// Constants shared by the worker, the popup and the tests. No import, no secret.

export const LYCHGATE_ORIGIN = "https://lychgate-taupe.vercel.app";
export const API_PATH = "/api/check";
export const MAX_URLS = 100;
export const CACHE_TTL_MS = 10 * 60 * 1000;
export const VERSION = "0.1.0";
export const PRIVACY_SENTENCE =
  "Only the link addresses on this page are sent to Lychgate. Not the page address, title, text or cookies.";
// The /mirror/ route is not built yet (resurrection spec). Flip this after it ships.
export const MIRROR_AVAILABLE = false;
