// The text of /privacy. Kept as data so tests can read it without rendering React.
// Every sentence of extension/PRIVACY.md appears here word for word (tests/privacy-page.test.ts).

export const PRIVACY_TITLE = "Privacy: Lychgate";

export interface PrivacySection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    heading: "The Graveyard Lens",
    paragraphs: ["Only the link addresses on this page are sent to Lychgate. Not the page address, title, text or cookies."],
    bullets: [
      "The Lens sends only the web addresses of the links on the page you click it on, after you click. It sends nothing before a click.",
      "It does not send the page address, title, text, cookies or your identity. The request carries no cookies and no referrer.",
      "The Lychgate server fetches the linked pages itself, so the linked sites see Lychgate's server and not your browser.",
      "Lychgate does not store the addresses. For rate limiting it keeps only a keyed hash of the requester's IP (an HMAC, not the IP).",
      'The Lens keeps answers for 10 minutes in session storage, and one "show living" preference in local storage.',
      "It has no analytics, no remote code and no account.",
      "The hosting platform's own logs are outside Lychgate's code and may exist.",
    ],
  },
  {
    heading: "The website",
    paragraphs: ["This is what the Lychgate website does with what you give it."],
    bullets: [
      "Scans take no account and no token. A scan of a GitHub repository reads public files only.",
      "The server fetches each linked page itself. It does not write a scan to a database unless you choose to share it. Lookups of archive snapshots and domain records can stay in a server instance's memory for up to 12 hours to avoid repeat requests.",
      "A shared report keeps the source name, the summary and the result for each link. It is kept for 30 days and then deleted. Nothing else is shared.",
      "Fix it is optional. It takes your own GitHub token for that one request only, sends it to api.github.com and nowhere else, and never stores, logs or echoes it.",
      "To limit requests, Lychgate keeps a keyed hash of the requester's IP (an HMAC, not the IP) in its database. If that database cannot be reached, a server instance counts requests in its own memory instead.",
      "The website has no accounts and no analytics.",
      "The hosting platform's own logs are outside Lychgate's code and may exist.",
    ],
  },
  {
    heading: "Contact",
    paragraphs: ["Lychgate is built by Demir. Questions and requests go to the GitHub issues page: https://github.com/demir-sama/lychgate/issues"],
  },
];
