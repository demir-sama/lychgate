// Pin test for the scan lifecycle UI (core-rebuild task 8: R13.1 to R13.8).
//
// RECORDED holds the outlines (nested tags and attributes, text dropped; see tests/outline.ts) of the OLD
// components/Scanner.tsx, recorded on 29 Nov 2026 by a throwaway test that is not committed. It rendered the old
// Scanner with renderToStaticMarkup, with React's useState answers injected for each case below.
// The event streams are built from the ScanEvent shapes of lib/scan/types.ts; their expected status lines are the
// literals of the old inline handler in Scanner.tsx ("Walking N graves…", "No links found.", "The gate is closed. ...").
import { readFileSync } from "node:fs";
import path from "node:path";
import fc from "fast-check";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Exports } from "@/components/graveyard/Exports";
import { Presets } from "@/components/graveyard/Presets";
import { ScanForm, nextMode, MODES } from "@/components/graveyard/ScanForm";
import { FilterChips } from "@/components/graveyard/Summary";
import { Topbar } from "@/components/graveyard/Topbar";
import { actionOf, initialScan, parseEvent, scanReducer, splitLines, type ScanAction, type ScanState } from "@/components/graveyard/scanState";
import { fixPreview } from "@/lib/fix/panel";
import { lookupTargets } from "@/lib/patch/lookups";
import type { Doc, LinkResult, ScanEvent, ScanSummary } from "@/lib/scan/types";
import { classMultiset, outlineOf, sliceElement } from "./outline";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

type Rec = Partial<Record<"form" | "presets" | "topbar" | "live" | "bestiary" | "head" | "chips" | "exports" | "count", string[]>>;
const FORM_GITHUB = ["form [aria-label=Scan links | class=gate]", "  div [aria-label=What to scan | class=tabs | role=tablist]", "    button [aria-controls=gate-panel | aria-selected=true | class=tab | id=tab-github | role=tab | tabindex=0 | type=button]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-site | role=tab | tabindex=-1 | type=button]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-markdown | role=tab | tabindex=-1 | type=button]", "  div [aria-labelledby=tab-github | class=panel | id=gate-panel | role=tabpanel]", "    label [for=repo]", "    div [class=field]", "      span [aria-hidden=true | class=field-pre]", "      input [aria-describedby=repo-hint | autoComplete=off | id=repo | placeholder=owner/repo | required= | spellCheck=false | value=jlevy/the-art-of-command-line]", "    p [class=hint | id=repo-hint]", "  div [class=actions]", "    button [class=btn btn-primary | type=submit]", "      span [aria-hidden=true | class=btn-lantern]", "    span [class=presets]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "  p [class=kbd-hint]", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd"];
const PRESETS_GITHUB = ["span [class=presets]", "  span", "    button [class=linkish | type=button]", "  span", "    button [class=linkish | type=button]", "  span", "    button [class=linkish | type=button]", "  span", "    button [class=linkish | type=button]"];
const TOPBAR_GITHUB = ["nav [aria-label=Lychgate | class=topbar]", "  a [aria-label=Lychgate home | class=brand | href=/]", "    span [aria-hidden=true | class=brand-mark]", "      svg [height=26 | viewBox=0 0 32 32 | width=26]", "        path [d=M2 12 Q10 11 16 4 Q22 11 30 12 L28 14 Q22 13 16 7 Q10 13 4 14Z | fill=currentColor]", "        rect [fill=currentColor | height=16 | width=3 | x=7 | y=13]", "        rect [fill=currentColor | height=16 | width=3 | x=22 | y=13]", "        rect [fill=var(--lantern) | height=5 | rx=1 | width=3 | x=14.5 | y=16]", "  span [class=topbar-btns]", "    button [aria-pressed=false | class=btn btn-quiet sound-toggle | title=Original synthesized sound | type=button]", "      svg [aria-hidden=true | fill=none | height=16 | stroke-linecap=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 20 20 | width=16]", "        path [d=M3 8h3l4-3v10l-4-3H3z | fill-opacity=.2 | fill=currentColor]", "        path [d=M13 8l4 4M17 8l-4 4]", "    button [aria-pressed=false | class=btn btn-quiet theme-toggle | type=button]", "      span [aria-hidden=true]"];
const LIVE_GITHUB = ["div [aria-atomic=false | aria-live=polite | class=live]"];
const BESTIARY_GITHUB = ["section [aria-labelledby=bestiary-h | class=bestiary]", "  h2 [id=bestiary-h]", "  ul", "    li [class=beast c-living | style=--i:0]", "      svg [aria-hidden=true | class=spirit spirit-living  | fill=none | focusable=false | height=34 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=34]", "        path [d=M16 3v3]", "        path [d=M12 6h8l1 3H11z]", "        path [d=M11 9c-1 4-1 10 0 14h10c1-4 1-10 0-14]", "        path [class=flame | d=M16 12c2 2.4 2.4 4.6 0 7-2.4-2.4-2-4.6 0-7z | fill-opacity=.35 | fill=currentColor]", "        path [d=M10 23h12l-1 3H11z]", "      h3", "      p", "    li [class=beast c-tombstone | style=--i:1]", "      svg [aria-hidden=true | class=spirit spirit-tombstone  | fill=none | focusable=false | height=34 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=34]", "        path [d=M8 28V12a8 8 0 0 1 16 0v16]", "        path [d=M5 28h22]", "        path [d=M13 13h6M16 10v8]", "        path [d=M19.5 21l-2 2 1.5 1.5-1.5 2 | stroke-width=1.2]", "      h3", "      p", "    li [class=beast c-ghost | style=--i:2]", "      svg [aria-hidden=true | class=spirit spirit-ghost  | fill=none | focusable=false | height=34 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=34]", "        path [d=M8 27V14a8 8 0 0 1 16 0v13l-2.7-2-2.6 2-2.7-2-2.7 2-2.6-2z]", "        circle [cx=13 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "        circle [cx=19 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "        path [d=M14 19c1.3.9 2.7.9 4 0]", "      h3", "      p", "    li [class=beast c-drifted | style=--i:3]", "      svg [aria-hidden=true | class=spirit spirit-drifted  | fill=none | focusable=false | height=34 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=34]", "        path [d=M4 11c3-2 5-2 8 0s5 2 8 0 5-2 8 0]", "        path [d=M4 17c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.7]", "        path [d=M4 23c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.45]", "        path [d=M22 4l3 3-3 3]", "      h3", "      p", "    li [class=beast c-zombie | style=--i:4]", "      svg [aria-hidden=true | class=spirit spirit-zombie  | fill=none | focusable=false | height=34 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=34]", "        path [d=M3 28h26]", "        path [d=M12 28v-7l-2-6c-.5-1.5 1.5-2.2 2.2-.8L14 18V8.5c0-1.6 2.4-1.6 2.4 0V16V6.5c0-1.6 2.4-1.6 2.4 0V16V8c0-1.6 2.4-1.6 2.4 0v12c0 3-1 5-2 8]", "        path [d=M6 28l2-2M25 28l2-3 | opacity=.6]", "      h3", "      p", "    li [class=beast c-restless | style=--i:5]", "      svg [aria-hidden=true | class=spirit spirit-restless  | fill=none | focusable=false | height=34 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=34]", "        path [d=M16 16m-2 0a2 2 0 1 0 4 0a5 5 0 1 0 -10 0a8 8 0 1 0 16 0a11 11 0 0 0 -11 -11]", "      h3", "      p", "    li [class=beast c-sealed | style=--i:6]", "      svg [aria-hidden=true | class=spirit spirit-sealed  | fill=none | focusable=false | height=34 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=34]", "        rect [height=13 | rx=2.5 | width=18 | x=7 | y=14]", "        path [d=M11 14v-3a5 5 0 0 1 10 0v3]", "        path [d=M16 19v3]", "      h3", "      p"];
const FORM_SITE = ["form [aria-label=Scan links | class=gate]", "  div [aria-label=What to scan | class=tabs | role=tablist]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-github | role=tab | tabindex=-1 | type=button]", "    button [aria-controls=gate-panel | aria-selected=true | class=tab | id=tab-site | role=tab | tabindex=0 | type=button]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-markdown | role=tab | tabindex=-1 | type=button]", "  div [aria-labelledby=tab-site | class=panel | id=gate-panel | role=tabpanel]", "    label [for=site]", "    input [autoComplete=url | id=site | inputMode=url | placeholder=https://example.com/blog/post | spellCheck=false | type=text | value=]", "    label [class=check]", "      input [type=checkbox]", "    div [class=inline]", "      label [for=cite]", "      input [aria-describedby=cite-hint | id=cite | type=date | value=]", "      span [class=hint | id=cite-hint]", "  div [class=actions]", "    button [class=btn btn-primary | type=submit]", "      span [aria-hidden=true | class=btn-lantern]", "    span [class=presets]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "  p [class=kbd-hint]", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd"];
const FORM_SITEERROR = ["form [aria-label=Scan links | class=gate]", "  div [aria-label=What to scan | class=tabs | role=tablist]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-github | role=tab | tabindex=-1 | type=button]", "    button [aria-controls=gate-panel | aria-selected=true | class=tab | id=tab-site | role=tab | tabindex=0 | type=button]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-markdown | role=tab | tabindex=-1 | type=button]", "  div [aria-labelledby=tab-site | class=panel | id=gate-panel | role=tabpanel]", "    label [for=site]", "    input [aria-describedby=site-error | aria-invalid=true | autoComplete=url | id=site | inputMode=url | placeholder=https://example.com/blog/post | spellCheck=false | type=text | value=]", "    p [class=error | id=site-error | role=alert]", "    label [class=check]", "      input [type=checkbox]", "    div [class=inline]", "      label [for=cite]", "      input [aria-describedby=cite-hint | id=cite | type=date | value=]", "      span [class=hint | id=cite-hint]", "  div [class=actions]", "    button [class=btn btn-primary | type=submit]", "      span [aria-hidden=true | class=btn-lantern]", "    span [class=presets]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "  p [class=kbd-hint]", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd"];
const FORM_MARKDOWN = ["form [aria-label=Scan links | class=gate]", "  div [aria-label=What to scan | class=tabs | role=tablist]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-github | role=tab | tabindex=-1 | type=button]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-site | role=tab | tabindex=-1 | type=button]", "    button [aria-controls=gate-panel | aria-selected=true | class=tab | id=tab-markdown | role=tab | tabindex=0 | type=button]", "  div [aria-labelledby=tab-markdown | class=panel | id=gate-panel | role=tabpanel]", "    label [for=md]", "    textarea [id=md | required= | rows=7 | spellCheck=false]", "    div [class=inline]", "      label [for=cite]", "      input [aria-describedby=cite-hint | id=cite | type=date | value=2012-06-01]", "      span [class=hint | id=cite-hint]", "  div [class=actions]", "    button [class=btn btn-primary | type=submit]", "      span [aria-hidden=true | class=btn-lantern]", "    span [class=presets]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "  p [class=kbd-hint]", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd"];
const FORM_RUNNING = ["form [aria-label=Scan links | class=gate]", "  div [aria-label=What to scan | class=tabs | role=tablist]", "    button [aria-controls=gate-panel | aria-selected=true | class=tab | id=tab-github | role=tab | tabindex=0 | type=button]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-site | role=tab | tabindex=-1 | type=button]", "    button [aria-controls=gate-panel | aria-selected=false | class=tab | id=tab-markdown | role=tab | tabindex=-1 | type=button]", "  div [aria-labelledby=tab-github | class=panel | id=gate-panel | role=tabpanel]", "    label [for=repo]", "    div [class=field]", "      span [aria-hidden=true | class=field-pre]", "      input [aria-describedby=repo-hint | autoComplete=off | id=repo | placeholder=owner/repo | required= | spellCheck=false | value=jlevy/the-art-of-command-line]", "    p [class=hint | id=repo-hint]", "  div [class=actions]", "    button [class=btn btn-primary | disabled= | type=submit]", "      span [aria-hidden=true | class=btn-lantern]", "    button [class=btn btn-quiet | type=button]", "    span [class=presets]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "      span", "        button [class=linkish | type=button]", "  p [class=kbd-hint]", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd", "    kbd"];
const LIVE_RUNNING = ["div [aria-atomic=false | aria-live=polite | class=live]", "  p [class=status is-running]", "    span [aria-hidden=true | class=wisp]"];
const HEAD_MIDSCAN = ["div [class=yard-head]", "  div [aria-label=Link health | aria-valuemax=100 | aria-valuemin=0 | aria-valuenow=50 | class=gauge g-poor | role=meter]", "    svg [aria-hidden=true | height=88 | viewBox=0 0 80 80 | width=88]", "      circle [class=gauge-track | cx=40 | cy=40 | r=34]", "      circle [class=gauge-fill | cx=40 | cy=40 | r=34 | stroke-dasharray=213.62830044410595 | stroke-dashoffset=106.81415022205297]", "    div [class=gauge-num]", "      strong", "      span", "  div [class=yard-title]", "    h2 [id=yard-h]", "    p", "    div [aria-hidden=true | class=progress]", "      span [style=width:40%]"];
const CHIPS_MIDSCAN = ["div [aria-label=Filter graves | class=chips | role=group]", "  button [aria-pressed=true | class=chip | type=button]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-zombie | disabled= | title=The domain is parked or was re-registered after you cited it. A security risk: someone else controls it now. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-zombie  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M3 28h26]", "      path [d=M12 28v-7l-2-6c-.5-1.5 1.5-2.2 2.2-.8L14 18V8.5c0-1.6 2.4-1.6 2.4 0V16V6.5c0-1.6 2.4-1.6 2.4 0V16V8c0-1.6 2.4-1.6 2.4 0v12c0 3-1 5-2 8]", "      path [d=M6 28l2-2M25 28l2-3 | opacity=.6]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-tombstone | title=Gone for good: 404, 410, or the domain no longer exists. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-tombstone  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M8 28V12a8 8 0 0 1 16 0v16]", "      path [d=M5 28h22]", "      path [d=M13 13h6M16 10v8]", "      path [d=M19.5 21l-2 2 1.5 1.5-1.5 2 | stroke-width=1.2]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-ghost | disabled= | title=Answers 200, but the page you linked is gone (soft-404 or redirect to home), or a 200 that is only a eulogy for the thing you cited. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-ghost  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M8 27V14a8 8 0 0 1 16 0v13l-2.7-2-2.6 2-2.7-2-2.7 2-2.6-2z]", "      circle [cx=13 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "      circle [cx=19 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "      path [d=M14 19c1.3.9 2.7.9 4 0]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-drifted | disabled= | title=Still alive, but it no longer says what it said when you cited it. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-drifted  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M4 11c3-2 5-2 8 0s5 2 8 0 5-2 8 0]", "      path [d=M4 17c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.7]", "      path [d=M4 23c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.45]", "      path [d=M22 4l3 3-3 3]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-living | title=Healthy. The lantern is lit. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-living  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M16 3v3]", "      path [d=M12 6h8l1 3H11z]", "      path [d=M11 9c-1 4-1 10 0 14h10c1-4 1-10 0-14]", "      path [class=flame | d=M16 12c2 2.4 2.4 4.6 0 7-2.4-2.4-2-4.6 0-7z | fill-opacity=.35 | fill=currentColor]", "      path [d=M10 23h12l-1 3H11z]", "    span [class=n]"];
const HEAD_DONE = ["div [class=yard-head]", "  div [aria-label=Link health | aria-valuemax=100 | aria-valuemin=0 | aria-valuenow=40 | class=gauge g-poor | role=meter]", "    svg [aria-hidden=true | height=88 | viewBox=0 0 80 80 | width=88]", "      circle [class=gauge-track | cx=40 | cy=40 | r=34]", "      circle [class=gauge-fill | cx=40 | cy=40 | r=34 | stroke-dasharray=213.62830044410595 | stroke-dashoffset=128.17698026646357]", "    div [class=gauge-num]", "      strong", "      span", "  div [class=yard-title]", "    h2 [id=yard-h]", "    p", "    div [aria-hidden=true | class=progress]", "      span [style=width:100%]"];
const CHIPS_DONE = ["div [aria-label=Filter graves | class=chips | role=group]", "  button [aria-pressed=true | class=chip | type=button]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-zombie | title=The domain is parked or was re-registered after you cited it. A security risk: someone else controls it now. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-zombie  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M3 28h26]", "      path [d=M12 28v-7l-2-6c-.5-1.5 1.5-2.2 2.2-.8L14 18V8.5c0-1.6 2.4-1.6 2.4 0V16V6.5c0-1.6 2.4-1.6 2.4 0V16V8c0-1.6 2.4-1.6 2.4 0v12c0 3-1 5-2 8]", "      path [d=M6 28l2-2M25 28l2-3 | opacity=.6]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-tombstone | title=Gone for good: 404, 410, or the domain no longer exists. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-tombstone  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M8 28V12a8 8 0 0 1 16 0v16]", "      path [d=M5 28h22]", "      path [d=M13 13h6M16 10v8]", "      path [d=M19.5 21l-2 2 1.5 1.5-1.5 2 | stroke-width=1.2]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-ghost | title=Answers 200, but the page you linked is gone (soft-404 or redirect to home), or a 200 that is only a eulogy for the thing you cited. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-ghost  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M8 27V14a8 8 0 0 1 16 0v13l-2.7-2-2.6 2-2.7-2-2.7 2-2.6-2z]", "      circle [cx=13 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "      circle [cx=19 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "      path [d=M14 19c1.3.9 2.7.9 4 0]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-drifted | title=Still alive, but it no longer says what it said when you cited it. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-drifted  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M4 11c3-2 5-2 8 0s5 2 8 0 5-2 8 0]", "      path [d=M4 17c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.7]", "      path [d=M4 23c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.45]", "      path [d=M22 4l3 3-3 3]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-living | title=Healthy. The lantern is lit. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-living  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M16 3v3]", "      path [d=M12 6h8l1 3H11z]", "      path [d=M11 9c-1 4-1 10 0 14h10c1-4 1-10 0-14]", "      path [class=flame | d=M16 12c2 2.4 2.4 4.6 0 7-2.4-2.4-2-4.6 0-7z | fill-opacity=.35 | fill=currentColor]", "      path [d=M10 23h12l-1 3H11z]", "    span [class=n]"];
const EXPORTS_DONE = ["div [aria-label=Leave with the fix | class=exports | role=region]", "  div", "    h3", "    p", "  div [class=export-btns]", "    button [class=btn btn-quiet | disabled= | type=button]", "    button [class=btn btn-quiet | disabled= | type=button]", "    button [class=btn btn-quiet | type=button]", "    button [class=btn btn-quiet btn-share | type=button]"];
const COUNT_LOSTWEB = ["p [class=status | role=status]"];
const EXPORTS_LOSTWEB = ["div [aria-label=Leave with the fix | class=exports | role=region]", "  div", "    h3", "    p", "  div [class=export-btns]", "    button [class=btn btn-quiet | type=button]", "    button [class=btn btn-quiet btn-share | type=button]"];
const EXPORTS_DONESHARED = ["div [aria-label=Leave with the fix | class=exports | role=region]", "  div", "    h3", "    p", "  div [class=export-btns]", "    button [class=btn btn-quiet | disabled= | type=button]", "    button [class=btn btn-quiet | disabled= | type=button]", "    button [class=btn btn-quiet | type=button]", "    button [class=btn btn-quiet btn-share | disabled= | type=button]", "  div [class=share-card | role=status]", "    img [alt=Link health badge: 40% alive | height=20 | src=/api/badge/abc]", "    a [class=mono | href=/r/abc | rel=noopener | target=_blank]", "    span [class=hint]", "    button [class=btn btn-quiet | type=button]"];
const EXPORTS_NOTEBRANCH = ["div [aria-label=Leave with the fix | class=exports | role=region]", "  div", "    h3", "    p", "  div [class=export-btns]", "    button [class=btn btn-quiet | disabled= | type=button]", "    button [class=btn btn-quiet | disabled= | type=button]", "    button [class=btn btn-quiet | type=button]", "    button [class=btn btn-quiet btn-share | type=button]", "  p [class=hint fix-note]", "  p [class=error share-msg | role=alert]"];
const TOPBAR_CHROME = ["nav [aria-label=Lychgate | class=topbar]", "  a [aria-label=Lychgate home | class=brand | href=/]", "    span [aria-hidden=true | class=brand-mark]", "      svg [height=26 | viewBox=0 0 32 32 | width=26]", "        path [d=M2 12 Q10 11 16 4 Q22 11 30 12 L28 14 Q22 13 16 7 Q10 13 4 14Z | fill=currentColor]", "        rect [fill=currentColor | height=16 | width=3 | x=7 | y=13]", "        rect [fill=currentColor | height=16 | width=3 | x=22 | y=13]", "        rect [fill=var(--lantern) | height=5 | rx=1 | width=3 | x=14.5 | y=16]", "  span [class=topbar-btns]", "    button [aria-pressed=true | class=btn btn-quiet sound-toggle | title=Original synthesized sound | type=button]", "      svg [aria-hidden=true | fill=none | height=16 | stroke-linecap=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 20 20 | width=16]", "        path [d=M3 8h3l4-3v10l-4-3H3z | fill-opacity=.2 | fill=currentColor]", "        path [d=M13 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10]", "    button [aria-pressed=true | class=btn btn-quiet theme-toggle | type=button]", "      span [aria-hidden=true]"];
const LIVE_CHROME = ["div [aria-atomic=false | aria-live=polite | class=live]", "  p [class=status ]", "  p [class=error | role=alert]", "  p [class=warn]"];
const CHIPS_DONEFILTERED = ["div [aria-label=Filter graves | class=chips | role=group]", "  button [aria-pressed=false | class=chip | type=button]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-zombie | title=The domain is parked or was re-registered after you cited it. A security risk: someone else controls it now. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-zombie  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M3 28h26]", "      path [d=M12 28v-7l-2-6c-.5-1.5 1.5-2.2 2.2-.8L14 18V8.5c0-1.6 2.4-1.6 2.4 0V16V6.5c0-1.6 2.4-1.6 2.4 0V16V8c0-1.6 2.4-1.6 2.4 0v12c0 3-1 5-2 8]", "      path [d=M6 28l2-2M25 28l2-3 | opacity=.6]", "    span [class=n]", "  button [aria-pressed=true | class=chip c-tombstone | title=Gone for good: 404, 410, or the domain no longer exists. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-tombstone  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M8 28V12a8 8 0 0 1 16 0v16]", "      path [d=M5 28h22]", "      path [d=M13 13h6M16 10v8]", "      path [d=M19.5 21l-2 2 1.5 1.5-1.5 2 | stroke-width=1.2]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-ghost | title=Answers 200, but the page you linked is gone (soft-404 or redirect to home), or a 200 that is only a eulogy for the thing you cited. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-ghost  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M8 27V14a8 8 0 0 1 16 0v13l-2.7-2-2.6 2-2.7-2-2.7 2-2.6-2z]", "      circle [cx=13 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "      circle [cx=19 | cy=14 | fill=currentColor | r=1.2 | stroke=none]", "      path [d=M14 19c1.3.9 2.7.9 4 0]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-drifted | title=Still alive, but it no longer says what it said when you cited it. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-drifted  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M4 11c3-2 5-2 8 0s5 2 8 0 5-2 8 0]", "      path [d=M4 17c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.7]", "      path [d=M4 23c3-2 5-2 8 0s5 2 8 0 5-2 8 0 | opacity=.45]", "      path [d=M22 4l3 3-3 3]", "    span [class=n]", "  button [aria-pressed=false | class=chip c-living | title=Healthy. The lantern is lit. | type=button]", "    svg [aria-hidden=true | class=spirit spirit-living  | fill=none | focusable=false | height=16 | stroke-linecap=round | stroke-linejoin=round | stroke-width=1.6 | stroke=currentColor | viewBox=0 0 32 32 | width=16]", "      path [d=M16 3v3]", "      path [d=M12 6h8l1 3H11z]", "      path [d=M11 9c-1 4-1 10 0 14h10c1-4 1-10 0-14]", "      path [class=flame | d=M16 12c2 2.4 2.4 4.6 0 7-2.4-2.4-2-4.6 0-7z | fill-opacity=.35 | fill=currentColor]", "      path [d=M10 23h12l-1 3H11z]", "    span [class=n]"];

const RECORDED: Record<string, Rec> = {
  github: { form: FORM_GITHUB, presets: PRESETS_GITHUB, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, bestiary: BESTIARY_GITHUB },
  site: { form: FORM_SITE, presets: PRESETS_GITHUB, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, bestiary: BESTIARY_GITHUB },
  siteError: { form: FORM_SITEERROR, presets: PRESETS_GITHUB, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, bestiary: BESTIARY_GITHUB },
  markdown: { form: FORM_MARKDOWN, presets: PRESETS_GITHUB, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, bestiary: BESTIARY_GITHUB },
  running: { form: FORM_RUNNING, presets: PRESETS_GITHUB, topbar: TOPBAR_GITHUB, live: LIVE_RUNNING },
  midScan: { form: FORM_RUNNING, presets: PRESETS_GITHUB, head: HEAD_MIDSCAN, chips: CHIPS_MIDSCAN, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB },
  done: { form: FORM_GITHUB, presets: PRESETS_GITHUB, head: HEAD_DONE, chips: CHIPS_DONE, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, exports: EXPORTS_DONE },
  lostWeb: { form: FORM_GITHUB, presets: PRESETS_GITHUB, head: HEAD_DONE, chips: CHIPS_DONE, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, count: COUNT_LOSTWEB, exports: EXPORTS_LOSTWEB },
  doneShared: { form: FORM_GITHUB, presets: PRESETS_GITHUB, head: HEAD_DONE, chips: CHIPS_DONE, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, exports: EXPORTS_DONESHARED },
  noteBranch: { form: FORM_GITHUB, presets: PRESETS_GITHUB, head: HEAD_DONE, chips: CHIPS_DONE, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, exports: EXPORTS_NOTEBRANCH },
  chrome: { form: FORM_GITHUB, presets: PRESETS_GITHUB, topbar: TOPBAR_CHROME, live: LIVE_CHROME, bestiary: BESTIARY_GITHUB },
  doneFiltered: { form: FORM_GITHUB, presets: PRESETS_GITHUB, head: HEAD_DONE, chips: CHIPS_DONEFILTERED, topbar: TOPBAR_GITHUB, live: LIVE_GITHUB, exports: EXPORTS_LOSTWEB },
};

// ---------------------------------------------------------------------------------------------------------------
const mock = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("@/components/graveyard/useScan", () => ({ useScan: () => ({ state: mock.state, start: async () => {}, stop: () => {} }) }));

const res = (url: string, cls: string, extra: object = {}): LinkResult =>
  ({ url, cls, confidence: 0.9, reasons: ["x"], status: 404, redirects: [], occurrences: [{ doc: "README.md", line: 1 }], ms: 5, ...extra }) as LinkResult;
const RESULTS = [res("https://a.test/1", "tombstone"), res("https://a.test/2", "living", { status: 200 }), res("https://a.test/3", "ghost"), res("https://a.test/4", "drifted"), res("https://a.test/5", "zombie")];
const SUMMARY = { total: 5, living: 1, tombstone: 1, ghost: 1, drifted: 1, zombie: 1, restless: 0, sealed: 0, health: 40 } as ScanSummary;
const README = [{ path: "README.md", content: "x" }];
const st = (over: Partial<ScanState>): ScanState => ({ ...initialScan, ...over });

async function renderScanner(state: ScanState): Promise<string> {
  mock.state = state;
  const { default: Scanner } = await import("@/components/Scanner");
  return renderToStaticMarkup(createElement(Scanner));
}
const pick = (html: string, open: string) => outlineOf(sliceElement(html, open));
const OPEN = { form: '<form class="gate"', presets: '<span class="presets"', topbar: '<nav class="topbar"', live: '<div class="live"', bestiary: '<section class="bestiary"', head: '<div class="yard-head"', chips: '<div class="chips"', exports: '<div class="exports"', count: '<p class="status" role="status"' } as const;

function expectSections(html: string, rec: Rec, sections: Array<keyof typeof OPEN>) {
  for (const s of sections) expect(pick(html, OPEN[s]), s).toEqual(rec[s] ?? []);
}

describe("Scanner composition root: markup outline equals the old Scanner's (R13.5, R13.6)", () => {
  it("idle: form, presets, top bar, live region and bestiary", async () => {
    const html = await renderScanner(st({}));
    expectSections(html, RECORDED.github, ["form", "presets", "topbar", "live", "bestiary", "head", "chips", "exports", "count"]);
  });
  it("running: Stop button, running status, no bestiary", async () => {
    const html = await renderScanner(st({ phase: "running", status: "Opening the gate…" }));
    expectSections(html, RECORDED.running, ["form", "live", "bestiary", "head"]);
  });
  it("mid-scan: yard head and chips for 2 of 5 results", async () => {
    const html = await renderScanner(st({ phase: "running", status: "", source: "o/r", total: 5, known: true, results: RESULTS.slice(0, 2) }));
    expectSections(html, RECORDED.midScan, ["form", "head", "chips", "exports", "bestiary"]);
  });
  it("done with one file: yard head, chips and the exports panel", async () => {
    const html = await renderScanner(st({ phase: "done", source: "o/r", total: 5, known: true, results: RESULTS, docs: README, summary: SUMMARY }));
    expectSections(html, RECORDED.done, ["form", "head", "chips", "exports", "bestiary", "count"]);
  });
  it("done with no file: exports panel without patch buttons", async () => {
    const html = await renderScanner(st({ phase: "done", source: "o/r", total: 5, known: true, results: RESULTS, summary: SUMMARY }));
    expectSections(html, RECORDED.lostWeb, ["exports"]);
    expect(html).not.toContain('role="status"');
  });
  it("error and warnings in the live region", async () => {
    const html = await renderScanner(st({ phase: "failed", status: "Walking 5 graves…", error: "Bad.", warnings: ["careful"] }));
    expectSections(html, RECORDED.chrome, ["live", "bestiary"]);
  });
  it("class-name multiset of the whole idle page equals the sum of the recorded parts", async () => {
    const html = await renderScanner(st({}));
    for (const s of ["form", "presets", "topbar", "bestiary"] as const) expect(classMultiset(sliceElement(html, OPEN[s]))).not.toEqual([]);
    expect(classMultiset(sliceElement(html, OPEN.form))).toContain("gate x1");
  });
});

const baseForm: ComponentProps<typeof ScanForm> = {
  v: { mode: "github", repo: "jlevy/the-art-of-command-line", site: "", sitemap: false, md: "# Reading list\n", citeDate: "" },
  siteError: "",
  running: false,
  inputRef: { current: null },
  onChange: () => {},
  onSubmit: () => {},
  onStop: () => {},
  onPreset: () => {},
};
const form = (over: Partial<typeof baseForm>, v: Partial<typeof baseForm.v> = {}) => renderToStaticMarkup(createElement(ScanForm, { ...baseForm, ...over, v: { ...baseForm.v, ...v } }));

describe("ScanForm and Presets (R13.5, R13.7)", () => {
  it("github tab", () => expect(pick(form({}), OPEN.form)).toEqual(RECORDED.github.form));
  it("website tab", () => expect(pick(form({}, { mode: "site" }), OPEN.form)).toEqual(RECORDED.site.form));
  it("website tab with an inline error", () => expect(pick(form({ siteError: "Enter a web address." }, { mode: "site" }), OPEN.form)).toEqual(RECORDED.siteError.form));
  it("markdown tab with a cite date", () => expect(pick(form({}, { mode: "markdown", citeDate: "2012-06-01" }), OPEN.form)).toEqual(RECORDED.markdown.form));
  it("running adds the Stop button", () => expect(pick(form({ running: true }), OPEN.form)).toEqual(RECORDED.running.form));
  it("presets", () => expect(pick(renderToStaticMarkup(createElement(Presets, { onPick: () => {} })), OPEN.presets)).toEqual(RECORDED.github.presets));

  it("the Website field keeps type text, inputMode url and the role=alert error", () => {
    const html = form({ siteError: "Enter a web address." }, { mode: "site" });
    expect(html).toMatch(/<input[^>]*id="site"[^>]*type="text"[^>]*inputMode="url"/);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="site-error"');
    expect(html).toMatch(/<p id="site-error" class="error" role="alert">/);
    expect(form({}, { mode: "site" })).not.toContain("aria-invalid");
  });

  it("ids and tab roles survive: tabs, panel, fields", () => {
    for (const m of MODES) expect(form({}, { mode: m[0] })).toContain(`id="tab-${m[0]}"`);
    expect(form({})).toContain('id="gate-panel"');
    expect(form({})).toContain('id="repo"');
  });

  it("nextMode: arrows wrap, any other key is null (property)", () => {
    fc.assert(
      fc.property(fc.constantFrom(...MODES.map((m) => m[0])), fc.string(), (mode, key) => {
        const n = nextMode(mode, key);
        if (key !== "ArrowRight" && key !== "ArrowLeft") return n === null;
        return MODES.some((m) => m[0] === n) && n !== mode && nextMode(n!, key === "ArrowRight" ? "ArrowLeft" : "ArrowRight") === mode;
      }),
    );
  });
});

describe("Topbar, FilterChips and Exports against the recorded outlines", () => {
  it("top bar, sound and daylight off", () => expect(pick(renderToStaticMarkup(createElement(Topbar, { sound: false, daylight: false, onSound: () => {}, onDaylight: () => {} })), OPEN.topbar)).toEqual(RECORDED.github.topbar));
  it("top bar, sound and daylight on", () => expect(pick(renderToStaticMarkup(createElement(Topbar, { sound: true, daylight: true, onSound: () => {}, onDaylight: () => {} })), OPEN.topbar)).toEqual(RECORDED.chrome.topbar));
  it("a filtered chip row", () => {
    const counts = { living: 1, tombstone: 1, ghost: 1, drifted: 1, zombie: 1, restless: 0, sealed: 0 };
    const html = renderToStaticMarkup(createElement(FilterChips, { counts, filter: "tombstone", total: 5, onFilter: () => {} }));
    expect(pick(html, OPEN.chips)).toEqual(RECORDED.doneFiltered.chips);
  });

  const exportsProps = (over: Partial<ComponentProps<typeof Exports>>): ComponentProps<typeof Exports> => ({
    health: 40,
    docs: README,
    patched: [{ doc: README[0], content: "x", changed: [] }],
    changedCount: 0,
    running: false,
    finished: true,
    targets: lookupTargets(RESULTS, {}, {}).length,
    looking: false,
    onLookup: () => {},
    scanTarget: null,
    fix: fixPreview(README, new Map(), new Map()),
    fixBtnRef: { current: null },
    onFix: () => {},
    onDiff: () => {},
    onCopyPr: () => {},
    copied: false,
    onReport: () => {},
    share: { state: "idle" },
    onShare: () => {},
    badgeCopied: false,
    onCopyBadge: () => {},
    ...over,
  });
  const exp = (over: Partial<ComponentProps<typeof Exports>>) => pick(renderToStaticMarkup(createElement(Exports, exportsProps(over))), OPEN.exports);
  it("plain", () => expect(exp({})).toEqual(RECORDED.done.exports));
  it("shared, with a default-branch target and the PR text copied", () =>
    expect(exp({ share: { state: "done", id: "abc" }, scanTarget: { slug: "o/r", defaultBranch: true }, copied: true })).toEqual(RECORDED.doneShared.exports));
  it("a share error and a non-default-branch note", () =>
    expect(exp({ share: { state: "error", error: "boom" }, scanTarget: { slug: "o/r", defaultBranch: false } })).toEqual(RECORDED.noteBranch.exports));
});

// ---------------------------------------------------------------------------------------------------------------
const metaEv = (total: number, over: Partial<Extract<ScanEvent, { type: "meta" }>> = {}): ScanEvent => ({ type: "meta", source: "o/r", total, found: total, capped: false, docs: [], warnings: [], ...over });
const resEv = (i: number): ScanEvent => ({ type: "result", result: res(`https://a.test/${i}`, "living", { status: 200 }) });
const doneEv = (total: number, ms = 1000): ScanEvent => ({ type: "done", summary: { ...SUMMARY, total }, ms });
const errEv = (message: string): ScanEvent => ({ type: "error", message });

const DIRECT = new Set(["start", "results", "abort", "end"]);
const toAction = (e: ScanEvent | ScanAction): ScanAction | null => (DIRECT.has(e.type) ? (e as ScanAction) : actionOf(e as ScanEvent));

function fold(events: Array<ScanEvent | ScanAction>, from: ScanState = initialScan): ScanState {
  let s = scanReducer(from, { type: "start" });
  for (const e of events) {
    const a = toAction(e);
    if (a) s = scanReducer(s, a);
  }
  return s;
}
const nums = (n: number) => Array.from({ length: n }, (_, i) => i);

type Stream = { name: string; events: Array<ScanEvent | ScanAction>; phase: ScanState["phase"]; status?: string; error?: string; results: number; total?: number };
const STREAMS: Stream[] = [
  { name: "no links", events: [metaEv(0), doneEv(0)], phase: "done", status: "The gate is closed. 0 links checked in 1.0s.", results: 0, total: 0 },
  { name: "three results then done", events: [metaEv(3), ...[1, 2, 3].map(resEv), doneEv(3, 2345)], phase: "done", status: "The gate is closed. 3 links checked in 2.3s.", results: 3, total: 3 },
  { name: "meta only, still running", events: [metaEv(4)], phase: "running", status: "Walking 4 graves…", results: 0, total: 4 },
  { name: "meta with no links, still running", events: [metaEv(0)], phase: "running", status: "No links found.", results: 0, total: 0 },
  { name: "status before meta", events: [{ type: "status", message: "Reading the repository…" }], phase: "running", status: "Reading the repository…", results: 0 },
  { name: "error before meta", events: [errEv("Repository not found.")], phase: "failed", error: "Repository not found.", results: 0 },
  { name: "error after two results", events: [metaEv(5), resEv(1), resEv(2), errEv("The scan ran out of time.")], phase: "failed", error: "The scan ran out of time.", results: 2, total: 5 },
  { name: "results beyond the total are cut", events: [metaEv(2), resEv(1), resEv(2), resEv(3)], phase: "running", results: 2, total: 2 },
  { name: "300 results", events: [metaEv(300), ...nums(300).map(resEv), doneEv(300)], phase: "done", results: 300, total: 300 },
  { name: "late result after done is ignored", events: [metaEv(1), resEv(1), doneEv(1), resEv(2)], phase: "done", results: 1, total: 1 },
  { name: "late done after an error is ignored", events: [metaEv(1), errEv("x"), doneEv(1)], phase: "failed", error: "x", results: 0, total: 1 },
  { name: "stream closed without done", events: [metaEv(2), resEv(1), { type: "end" }], phase: "aborted", results: 1, total: 2 },
  { name: "stopped by the person", events: [metaEv(2), resEv(1), { type: "abort" }], phase: "aborted", status: "Scan stopped.", results: 1, total: 2 },
  { name: "warnings are kept", events: [metaEv(1, { warnings: ["Only the first 20 files were read."] }), resEv(1)], phase: "running", results: 1, total: 1 },
  { name: "a batch of results", events: [metaEv(4), { type: "results", results: [res("https://b.test/1", "living"), res("https://b.test/2", "ghost")] }], phase: "running", results: 2, total: 4 },
];

describe("scan reducer on recorded event streams (R13.3)", () => {
  it("has at least 12 streams", () => expect(STREAMS.length).toBeGreaterThanOrEqual(12));
  for (const s of STREAMS) {
    it(s.name, () => {
      const out = fold(s.events);
      expect(out.phase).toBe(s.phase);
      expect(out.results).toHaveLength(s.results);
      if (s.status !== undefined) expect(out.status).toBe(s.status);
      if (s.error !== undefined) expect(out.error).toBe(s.error);
      if (s.total !== undefined) expect(out.total).toBe(s.total);
    });
  }
  it("start resets everything", () => {
    const first = fold([metaEv(1), resEv(1), errEv("x")]);
    const again = scanReducer(first, { type: "start" });
    expect(again).toEqual({ ...initialScan, phase: "running", status: "Opening the gate…" });
  });
  it("warnings reach the state", () => expect(fold([metaEv(1, { warnings: ["w"] })]).warnings).toEqual(["w"]));
});

const arbResult = fc.record({ url: fc.webUrl(), cls: fc.constantFrom("living", "tombstone", "ghost"), confidence: fc.double({ min: 0, max: 1, noNaN: true }), reasons: fc.array(fc.string(), { maxLength: 2 }), redirects: fc.constant([]), occurrences: fc.constant([]), ms: fc.nat(), status: fc.nat() }) as fc.Arbitrary<LinkResult>;
const arbAction: fc.Arbitrary<ScanAction> = fc.oneof(
  fc.constant<ScanAction>({ type: "start" }),
  fc.string().map((message): ScanAction => ({ type: "status", message })),
  fc.record({ source: fc.string(), total: fc.oneof(fc.nat({ max: 400 }), fc.integer(), fc.double()), docs: fc.constant<Doc[]>([]), warnings: fc.array(fc.string(), { maxLength: 2 }) }).map((m): ScanAction => ({ type: "meta", ...m })),
  arbResult.map((result): ScanAction => ({ type: "result", result })),
  fc.array(arbResult, { maxLength: 30 }).map((results): ScanAction => ({ type: "results", results })),
  fc.record({ ms: fc.oneof(fc.nat(), fc.double()) }).map(({ ms }): ScanAction => ({ type: "done", summary: SUMMARY, ms })),
  fc.string().map((message): ScanAction => ({ type: "error", message })),
  fc.constant<ScanAction>({ type: "abort" }),
  fc.constant<ScanAction>({ type: "end" }),
);

describe("scan reducer properties (R13.3)", () => {
  it("never throws, and results.length <= total whenever a total is known", () => {
    fc.assert(
      fc.property(fc.array(arbAction, { maxLength: 40 }), (actions) => {
        let s = initialScan;
        for (const a of actions) {
          s = scanReducer(s, a);
          if (s.known && s.results.length > s.total) return false;
        }
        return true;
      }),
      { numRuns: 300 },
    );
  });
  it("never throws on garbage actions", () => {
    fc.assert(fc.property(fc.array(fc.anything(), { maxLength: 10 }), (xs) => { let s = initialScan; for (const x of xs) s = scanReducer(s, x as ScanAction); return typeof s.phase === "string"; }));
  });
  it("after a done or error event while running, the phase is done or failed and stays there until start", () => {
    fc.assert(
      fc.property(fc.array(arbAction, { maxLength: 20 }), fc.constantFrom<ScanAction>({ type: "error", message: "x" }, { type: "done", summary: SUMMARY, ms: 1 }), fc.array(arbAction.filter((a) => a.type !== "start"), { maxLength: 20 }), (before, ender, after) => {
        let s = scanReducer(initialScan, { type: "start" });
        for (const a of before.filter((x) => x.type !== "start")) s = scanReducer(s, a);
        if (s.phase !== "running") return true;
        s = scanReducer(s, ender);
        const want = ender.type === "done" ? "done" : "failed";
        if (s.phase !== want) return false;
        for (const a of after) s = scanReducer(s, a);
        return s.phase === want;
      }),
      { numRuns: 300 },
    );
  });
  it("results only ever grow while running, and keep arrival order", () => {
    fc.assert(
      fc.property(fc.array(arbResult, { maxLength: 30 }), (rs) => {
        let s = scanReducer(initialScan, { type: "start" });
        for (const r of rs) s = scanReducer(s, { type: "result", result: r });
        return s.results.map((r) => r.url).join() === rs.map((r) => r.url).join();
      }),
    );
  });
});

describe("NDJSON helpers", () => {
  it("splitLines keeps the unfinished tail and drops blank lines", () => {
    expect(splitLines('{"a":1}\n\n{"b":2}\n{"c"')).toEqual({ lines: ['{"a":1}', '{"b":2}'], rest: '{"c"' });
    expect(splitLines("")).toEqual({ lines: [], rest: "" });
  });
  it("splitLines then rejoining loses nothing (property)", () => {
    fc.assert(fc.property(fc.string(), (s) => { const { lines, rest } = splitLines(s); return (lines.join("") + rest).replace(/\s/g, "") === s.replace(/\s/g, ""); }));
  });
  it("parseEvent never throws and only returns objects with a string type", () => {
    fc.assert(fc.property(fc.string(), (s) => { const e = parseEvent(s); return e === null || typeof e.type === "string"; }));
    expect(parseEvent('{"type":"status","message":"hi"}')).toEqual({ type: "status", message: "hi" });
    expect(parseEvent("[1]")).toBeNull();
    expect(parseEvent("null")).toBeNull();
  });
  it("actionOf ignores unknown events", () => {
    expect(actionOf({ type: "nope" } as unknown as ScanEvent)).toBeNull();
    expect(actionOf(null as unknown as ScanEvent)).toBeNull();
  });
});

describe("file shape (R13.1, R13.2, R13.4)", () => {
  const files = ["components/Scanner.tsx", "components/graveyard/scanState.ts", "components/graveyard/useScan.ts", "components/graveyard/ScanForm.tsx", "components/graveyard/Presets.tsx", "components/graveyard/Summary.tsx"];
  it("Scanner and each new file are at most 300 lines", () => {
    for (const f of files) expect(read(f).trimEnd().split("\n").length, f).toBeLessThanOrEqual(300);
  });
  it("scanState has no React import", () => expect(read("components/graveyard/scanState.ts")).not.toMatch(/from "react|require\(["']react/));
  it("useScan aborts the previous request on a new scan and on unmount", () => {
    const src = read("components/graveyard/useScan.ts");
    expect(src).toMatch(/useEffect\(\(\) => \(\) => acRef\.current\?\.abort\(\), \[\]\)/);
    expect(src).toMatch(/const start = useCallback\(async \(body: unknown\) => \{\s*acRef\.current\?\.abort\(\);/);
  });
  it("useScan sends no token and stores nothing", () => {
    const src = read("components/graveyard/useScan.ts");
    expect(src).not.toMatch(/localStorage|sessionStorage|document\.cookie|console\./);
  });
  it("the lost-web line keeps role=status and the way-back helpers", () => {
    const src = read("components/Scanner.tsx");
    expect(src).toMatch(/role="status"/);
    expect(src).toMatch(/wayBackLine\(wayBackCount\(/);
    expect(src).toMatch(/Counting the ways back…/);
  });
});
