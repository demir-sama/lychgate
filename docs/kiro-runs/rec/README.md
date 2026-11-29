# Kiro CLI run recordings

Each `.cast` file is one headless Kiro CLI run (the `gravedigger` agent, started by `scripts/kiro/run-task.sh <spec> <task>`), recorded with `script(1)` while it ran and converted to the asciinema v2 format. The name is `<spec>-<task>` (or `<spec>-spec` for the run that wrote a spec). The matching text transcript is the `.log` file one folder up, which is what `docs/KIRO_PROVENANCE.md` is generated from.

Replay one:

```
asciinema play docs/kiro-runs/rec/extension-9.cast
asciinema play -s 4 docs/kiro-runs/rec/core-rebuild-7.cast    # four times faster
```

Or use the [asciinema-player](https://docs.asciinema.org/manual/player/) web component with the file as its source. The files are plain text: one JSON header line, then one JSON array per output chunk, `[seconds, "o", text]`, with control characters JSON-escaped. Idle gaps are capped at 2 seconds on replay (`idle_time_limit` in the header); the timestamps are the real ones.

How they were made: `scripts/kiro/typescript-to-cast.py` (a short converter that was not written by Kiro; it is listed under "Reviewed and changed outside Kiro" in `KIRO_USAGE.md`) reads the raw `script` typescript and its timing file. The raw `.typescript` and `.timing` files stay on the machine that ran Kiro; they hold terminal control bytes that do not survive a text-only push, which is why the `.cast` form is the one in the repository.
