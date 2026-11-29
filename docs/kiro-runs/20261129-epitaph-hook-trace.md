# Kiro CLI postToolUse hook trace, 29 Nov 2026 (after the epitaph milestone)
Kiro CLI (gravedigger agent) was asked to create a probe Markdown file with one link, `https://vine.co/`. The agent's `postToolUse` hook (`node scripts/hooks/dogfood-links.mjs`) was temporarily teed to a file to capture its output, and the probe file was deleted afterwards. The hook scans through `lychgate-mcp`; this box needs `LYCHGATE_DEV_ALLOW_FAKE_IP=1` for that because its DNS proxy answers 198.18.x.x (the production server ignores that switch).

## Kiro CLI output
```
[tool] Creating hook-probe.md
[tool] status: Completed
I created `docs/hook-probe.md` with the `# Hook probe` heading and the `- [Vine](https://vine.co/)` bullet.
```

## Hook output
```
lychgate: 1 dead link in docs/hook-probe.md
- Ghost: https://vine.co/ (docs/hook-probe.md:3)
  snapshot: https://web.archive.org/web/20261117043019/https://vine.co/
Offer the patch to the person; do not edit the file without asking.
```
