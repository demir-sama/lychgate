# lychgate-mcp

An MCP server (stdio) that gives coding agents Lychgate's link scanner: find dead links, see how they died, and get the Wayback snapshot closest before the link was cited. Patches come back as text.

## Register in Kiro

Add this to `.kiro/settings/mcp.json`:

```json
{
  "mcpServers": {
    "lychgate": {
      "command": "npx",
      "args": ["-y", "lychgate-mcp"]
    }
  }
}
```

The server identifies itself as `lychgate` and needs Node 20 or newer.

## Tools

- `scan_links`: scans a Markdown file inside the working directory, pasted Markdown, a page or a public GitHub repo, and returns a health summary and the non-living links, worst first.
- `classify_url`: classifies one URL as living, tombstone, ghost, drifted, zombie, restless or sealed, with reasons and the closest earlier Wayback snapshot.
- `find_snapshot`: finds the Wayback snapshot of a URL on or before a date, or the latest one.
- `check_drift`: compares the live page with its Wayback snapshot from the cite date and reports how much the text changed.
- `suggest_replacement`: suggests one live replacement for a moved page (a renamed GitHub repo, a same-site redirect or the closest sitemap page), only if it checks out as living.
- `resurrect_page`: rebuilds a Wayback snapshot as sanitized Markdown, labelled as untrusted data.

## Security

- Read-only: the server never opens pull requests and writes no files. It only reads Markdown inside the working directory, and `path` cannot leave the working directory (`..`, absolute paths and symlinks are refused).
- SSRF guard: public hosts only. DNS is checked before every request and again when the socket connects, and redirects are re-checked on every hop.
- Caps: 300 links and 120 s per scan.
- No telemetry, no token and no account. The only environment switch it reads is `LYCHGATE_DEV_ALLOW_FAKE_IP`, for local development behind a fake-IP DNS proxy.

To write fixes, use Fix it on the Lychgate site (a pull request you open with your own token) or the Lychgate GitHub Action (a check in CI).

## Build from a checkout

From the Lychgate repo root:

```bash
pnpm mcp:build   # writes packages/lychgate-mcp/dist/index.js (single file, runs with node)
```

Then register the built file:

```json
{
  "mcpServers": {
    "lychgate": {
      "command": "node",
      "args": ["packages/lychgate-mcp/dist/index.js"]
    }
  }
}
```

## Publishing

Owner steps for publishing this package are in [docs/PUBLISHING.md](https://github.com/demir-sama/lychgate/blob/main/docs/PUBLISHING.md). The package is not on npm until the owner runs them.

## Licence

MIT © Demir ([demir-sama](https://github.com/demir-sama))
