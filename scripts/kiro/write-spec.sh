#!/usr/bin/env bash
# Have the gravedigger agent write (or extend) a spec from a brief file: requirements.md (EARS), design.md, tasks.md.
#   scripts/kiro/write-spec.sh ship-polish docs/kiro-briefs/ship-polish-brief.md
# Transcripts land in docs/kiro-runs/ like run-task.sh.
set -euo pipefail
spec="${1:?spec name}"; brief="${2:?brief file}"
cd "$(dirname "$0")/../.."
test -f "$brief" || { echo "no brief: $brief" >&2; exit 1; }
kiro-cli whoami >/dev/null 2>&1 || { echo "Kiro CLI is not signed in." >&2; exit 1; }
mkdir -p docs/kiro-runs ".kiro/specs/$spec"
log="docs/kiro-runs/$(date +%Y%m%d-%H%M%S)-$spec-spec.log"
kiro-cli chat --agent gravedigger --no-interactive --trust-workspace --trust-tools=fs_read,fs_write,shell \
  "You are running inside Kiro CLI as the gravedigger custom agent, in spec-writing mode. Read the brief in $brief, the steering files in .kiro/steering/, the format of .kiro/specs/epitaph/ (requirements.md, design.md, tasks.md) and the code the brief names. Then write .kiro/specs/$spec/requirements.md (EARS, numbered R1.., each testable), .kiro/specs/$spec/design.md and .kiro/specs/$spec/tasks.md in the same format as the epitaph spec: numbered tasks, one per scripts/kiro/run-task.sh run, each test-first, plus the requirement-to-task-to-test map. Do not write product code in this run. Do not edit .kiro/agents or commit. Ask nothing: where the brief leaves a choice, decide, and record the decision in design.md." \
  2>&1 | tee "$log"
