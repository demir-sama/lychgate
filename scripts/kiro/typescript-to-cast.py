#!/usr/bin/env python3
"""Convert a script(1) recording (typescript + classic timing file) to asciinema v2 (.cast, JSON lines).
Control characters end up JSON-escaped, so the file is plain text.
Not written by Kiro: see KIRO_USAGE.md ("Reviewed and changed outside Kiro").
usage: typescript-to-cast.py <name>.typescript <name>.timing <name>.cast [--title TITLE]"""
import codecs, json, re, sys, time

def convert(ts_path, timing_path, out_path, title):
    raw = open(ts_path, "rb").read()
    nl = raw.index(b"\n") + 1  # first line: "Script started on ..."
    header = raw[:nl].decode("utf-8", "replace")
    body = raw[nl:]
    m = re.search(r"Script started on (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[+-]\d\d:\d\d)", header)
    stamp = int(time.mktime(time.strptime(m.group(1)[:19], "%Y-%m-%d %H:%M:%S"))) if m else 0
    dec = codecs.getincrementaldecoder("utf-8")("replace")
    events, t, pos = [], 0.0, 0
    for line in open(timing_path).read().splitlines():
        parts = line.split()
        if len(parts) != 2:
            continue
        t += float(parts[0]); n = int(parts[1])
        chunk = body[pos:pos + n]; pos += n
        text = dec.decode(chunk)
        if text:
            events.append([round(t, 6), "o", text])
    head = {"version": 2, "width": 120, "height": 40, "timestamp": stamp, "idle_time_limit": 2, "title": title,
            "env": {"SHELL": "/bin/bash", "TERM": "xterm-256color"}}
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(json.dumps(head, ensure_ascii=True) + "\n")
        for e in events:
            f.write(json.dumps(e, ensure_ascii=True) + "\n")
    return len(events), t

if __name__ == "__main__":
    a = sys.argv[1:]
    title = a[a.index("--title") + 1] if "--title" in a else a[0].rsplit("/", 1)[-1].replace(".typescript", "")
    n, t = convert(a[0], a[1], a[2], title)
    print(f"{a[2]}: {n} events, {t:.1f} s")
