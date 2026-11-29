import type { NextConfig } from "next";

// React dev tooling needs eval; production never gets it.
const scriptSrc = process.env.NODE_ENV === "development" ? "'self' 'unsafe-inline' 'unsafe-eval'" : "'self' 'unsafe-inline'";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Content-Security-Policy",
    value: `default-src 'self'; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src https://web.archive.org; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
  },
];

const config: NextConfig = {
  poweredByHeader: false,
  // Next reserves any app/favicon.ico path for a static metadata file, so the route handler
  // lives at /favicon-ico and /favicon.ico is rewritten to it.
  async rewrites() {
    return { beforeFiles: [{ source: "/favicon.ico", destination: "/favicon-ico" }], afterFiles: [], fallback: [] };
  },
  async headers() {
    // /mirror/ sets its own policy in its route: a second policy can only narrow this one,
    // and this one's img-src would block the snapshot images.
    return [{ source: "/((?!mirror/).*)", headers: securityHeaders }];
  },
};

export default config;
