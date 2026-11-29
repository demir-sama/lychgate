// core-rebuild task 7: pin test for lib/fetch/guard.ts, lib/fetch/http.ts, lib/fetch/limiter.ts and lib/net/ip.ts.
//
// RECORDED below was produced by running `collect()` against the OLD code on 29 Nov 2026 with a throwaway
// recorder that is not committed (design D3). The suite was green on the old code before the files were rewritten.
// `collect()` replays the same scenarios on whatever is in the tree; nothing here touches the live network
// (fake resolver and fake transport from tests/helpers.ts).
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { assertPublicUrl, assertSafeUrlShape, resolvePublic, ALLOWED_PORTS, NXDOMAIN_CODES, TRANSIENT_DNS } from "@/lib/fetch/guard";
import { classifyError, FetchFailure, metaRefreshTarget, parseRetryAfter, probeLink, safeFetch, USER_AGENT, DEFAULT_MAX_BYTES, DEFAULT_TIMEOUT_MS, MAX_REDIRECTS } from "@/lib/fetch/http";
import { HostLimiter, Semaphore } from "@/lib/fetch/limiter";
import { checkIp, isIpLiteral, devFakeIpAllowed } from "@/lib/net/ip";
import { mockResolver, mockTransport, html, redirect } from "./helpers";

const ser = (e: any) => ({ name: e?.name, message: e?.message, code: e?.code, kind: e?.kind, redirects: e?.redirects });
async function collect(): Promise<any> {
  const out: any = {};
  out.consts = { USER_AGENT, DEFAULT_MAX_BYTES, DEFAULT_TIMEOUT_MS, MAX_REDIRECTS, ports: [...ALLOWED_PORTS], nx: [...NXDOMAIN_CODES].sort(), tr: [...TRANSIENT_DNS].sort() };
  const urls = ["file:///etc/passwd","ftp://example.com/","http://user:pass@example.com/","http://u@example.com/","http://example.com:22/","http://example.com:0/","http://localhost/","http://a.localhost/","http://printer.local/","http://db.internal/","http://intranet/","http://metadata/","http://instance-data.ec2.internal/","http://127.0.0.1/","http://[::1]/","http://169.254.169.254/","http://[fd00:ec2::254]/","http://10.0.0.1:8080/","https://8.8.8.8/","https://[2606:4700:4700::1111]/","not a url","","http://.","http://example.com./","http://EXAMPLE.com/","http://100.64.0.1/","http://[64:ff9b::808:808]/","http://x.corp/","http://x.onion/","http://x.home.arpa/","http://x.lan/","http://x.intranet/","https://example.com:8443/a?b#c"];
  out.shape = urls.map((u) => { try { return { u, ok: assertSafeUrlShape(u).href }; } catch (e) { return { u, err: ser(e) }; } });
  const ips = ["8.8.8.8","93.184.216.34","10.0.0.1","127.0.0.1","169.254.169.254","100.64.0.1","192.0.0.192","198.18.0.1","240.0.0.1","0.0.0.0","255.255.255.255","224.0.0.1","1.2.3","1.2.3.4.5","256.1.1.1","01.2.3.4","0x7f.1","2130706433","::1","::","::ffff:8.8.8.8","::ffff:10.0.0.1","::ffff:7f00:1","::8.8.8.8","::127.0.0.1","::1.2","64:ff9b::808:808","64:ff9b::7f00:1","64:ff9b:1::1","2002:808:808::","2001:0:4136:e378:8000:63bf:3fff:fdd2","2001:db8::1","fe80::1","fe80::1%eth0","fd00:ec2::254","fd12::1","ff02::1","100::1","3fff::1","2606:4700:4700::1111","[2606:4700:4700::1111]","[::1]","  8.8.8.8  ","4000::1","1::1","abc","8.8.8.8/24"];
  out.ips = ips.map((i) => ({ i, v: checkIp(i), lit: isIpLiteral(i) }));
  out.lit = ["[::1]","::1","1.2.3.4","example.com","0x7f.1","[1.2.3.4]","1.2.3","[]",""].map((h) => ({ h, v: isIpLiteral(h) }));
  out.dev = [{}, {LYCHGATE_DEV_ALLOW_FAKE_IP:"1"},{LYCHGATE_DEV_ALLOW_FAKE_IP:"1",NODE_ENV:"production"},{LYCHGATE_DEV_ALLOW_FAKE_IP:"1",VERCEL:"1"},{LYCHGATE_DEV_ALLOW_FAKE_IP:"0"},{LYCHGATE_DEV_ALLOW_FAKE_IP:"1",NODE_ENV:"test"}].map((e) => ({ e, v: devFakeIpAllowed(e as any) }));
  const rp: Array<[string, any]> = [["example.com", {}],["a.example", {"a.example":["10.0.0.1"]}],["a.example",{"a.example":["8.8.8.8","10.0.0.1"]}],["a.example",{"a.example":null}],["a.example",{"a.example":[]}],["127.0.0.1",{}],["[::1]",{}],["8.8.8.8",{}],["[2606:4700:4700::1111]",{}],["a.example",{"a.example":["::ffff:7f00:1"]}],["a.example",{"a.example":["8.8.8.8","2606:4700:4700::1111"]}]];
  out.resolve = [];
  for (const [h, o] of rp) { try { out.resolve.push({ h, o, ok: await resolvePublic(h, mockResolver(o)) }); } catch (e) { out.resolve.push({ h, o, err: ser(e) }); } }
  const rf = async (h: string) => { const r: any = async () => { throw Object.assign(new Error("x"), { code: h }); }; try { await resolvePublic("a.example", r); } catch (e) { return ser(e); } };
  out.resolveErr = [await rf("ESERVFAIL"), await rf("EBUSY"), await rf("")];
  try { await resolvePublic("a.example", (async () => { throw null; }) as any); } catch (e) { out.resolveNull = ser(e); }
  // classifyError
  const mk = (o: any) => o;
  const errs: any[] = [new Error("boom"), Object.assign(new Error("x"), { name: "TimeoutError" }), Object.assign(new Error("x"), { name: "AbortError" }), Object.assign(new Error("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } }), Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND", message: "m" } }), Object.assign(new Error("fetch failed"), { cause: { code: "EAI_AGAIN" } }), Object.assign(new Error("f"), { cause: { code: "CERT_HAS_EXPIRED" } }), Object.assign(new Error("f"), { cause: { code: "ERR_TLS_CERT_ALTNAME_INVALID" } }), Object.assign(new Error("f"), { cause: { code: "DEPTH_ZERO_SELF_SIGNED_CERT" } }), Object.assign(new Error("f"), { cause: { code: "ECONNRESET", message: "reset" } }), Object.assign(new Error("f"), { cause: { code: "SSRF_BLOCKED", message: "nope" } }), Object.assign(new Error("f"), { cause: { code: "ESSRF" } }), Object.assign(new Error("f"), { code: "ETIMEDOUT" }), Object.assign(new Error("f"), { code: "UND_ERR_BODY_TIMEOUT" }), Object.assign(new Error("f"), { code: "SSL_ERROR" }), null, undefined, "str", 42, {}, Object.assign(new Error("f"), { cause: null }), new FetchFailure("tls", "m", [], "C"), (() => { try { assertSafeUrlShape("file:///"); } catch (e) { return e; } })(), (() => ({ name: "X", code: "ENODATA" }))(), Object.assign(new Error("f"), { cause: { code: "EAI_NONAME" } })];
  out.classify = errs.map((e) => { try { return classifyError(e); } catch (x) { return { threw: String(x) }; } });
  out.retry = ["5","0","120","  7 ","-3","abc","","Wed, 21 Oct 2015 07:28:00 GMT","1.5", null, undefined].map((v) => ({ v, r: parseRetryAfter(v as any, 1445412480000) }));
  out.retryFixed = [["Wed, 21 Oct 2015 07:28:30 GMT", 1445412480000],["Wed, 21 Oct 2015 07:30:00 GMT",1445412480000],["Wed, 21 Oct 2015 07:00:00 GMT",1445412480000],["Wed, 21 Oct 2015 07:28:00.5 GMT",1445412480000],["99999999999999999999",0]].map(([v,n]) => ({ v, n, r: parseRetryAfter(v as string, n as number) }));
  const base = "https://a.example/p/q";
  const metas = [`<meta http-equiv="refresh" content="0; url=/new">`,`<meta http-equiv=refresh content="5;URL='https://b.example/x'">`,`<META HTTP-EQUIV="Refresh" CONTENT="0;url=https://a.example/p/q">`,`<meta http-equiv="refresh" content="0">`,`<meta http-equiv="refresh" content="0; url=http://[bad">`,`<meta name="x" content="y">`,`<meta http-equiv="refresh" content='0; url="rel/path"'>`,`<p>no</p>`,`<meta http-equiv="refresh" content="0;url=">`,`<meta content="0;url=/z" http-equiv="refresh">`,`<meta http-equiv="refresh" content="3; url=//c.example/">`,`<meta http-equiv="refresh" content="0; url=javascript:alert(1)">`,`<meta http-equiv="refresh" content="0; url=a b.html">`];
  out.meta = metas.map((m) => ({ m, r: metaRefreshTarget(m, base) }));
  // safeFetch scenarios
  const sf: Array<[string, any, any, any]> = [];
  const ts = (calls: any[]) => calls;
  const run = async (name: string, url: string, routes: any, opts: any = {}, resolverOv: any = {}) => {
    const calls: any[] = [];
    const t = mockTransport(routes, calls);
    try { const r: any = await safeFetch(url, { transport: t, resolver: mockResolver(resolverOv), ...opts }); out.sf = out.sf ?? []; out.sf.push({ name, url, opts: Object.keys(opts), ok: { status: r.status, finalUrl: r.finalUrl, redirects: r.redirects, contentType: r.contentType, body: r.body, truncated: r.truncated }, calls }); }
    catch (e) { out.sf = out.sf ?? []; out.sf.push({ name, url, err: ser(e), calls }); }
  };
  await run("plain", "https://a.example/", { "https://a.example/": html("hello") });
  await run("plain body", "https://a.example/", { "https://a.example/": html("hello") }, { readBody: true });
  await run("head no body", "https://a.example/", { "https://a.example/": html("hello") }, { method: "HEAD", readBody: true });
  await run("redir", "https://a.example/s", { "https://a.example/s": redirect("/m", 301), "https://a.example/m": redirect("https://b.example/e"), "https://b.example/e": html("x") });
  await run("redir loop 5", "https://a.example/0", { "https://a.example/*": (u: URL) => redirect("/" + (Number(u.pathname.slice(1)) + 1)) });
  await run("redir max 2", "https://a.example/0", { "https://a.example/*": (u: URL) => redirect("/" + (Number(u.pathname.slice(1)) + 1)) }, { maxRedirects: 2 });
  await run("redir 0", "https://a.example/0", { "https://a.example/*": (u: URL) => redirect("/1") }, { maxRedirects: 0 });
  await run("redir invalid", "https://a.example/", { "https://a.example/": new Response(null, { status: 302, headers: { location: "http://[bad" } }) });
  await run("redir no location", "https://a.example/", { "https://a.example/": 302 });
  await run("redir to private", "https://a.example/", { "https://a.example/": redirect("http://169.254.169.254/") });
  await run("redir to port", "https://a.example/", { "https://a.example/": redirect("https://a.example:22/") });
  await run("redir to private dns", "https://a.example/", { "https://a.example/": redirect("https://b.example/") }, {}, { "b.example": ["10.0.0.1"] });
  await run("start private", "http://10.0.0.1/", {});
  await run("start nxdomain", "https://gone.example/", {}, {}, { "gone.example": null });
  await run("404", "https://a.example/x", {});
  await run("500", "https://a.example/x", { "https://a.example/x": 500 });
  await run("cap", "https://a.example/", { "https://a.example/": new Response("x".repeat(100), { status: 200, headers: { "content-type": "text/plain" } }) }, { readBody: true, maxBytes: 10 });
  await run("cap exact", "https://a.example/", { "https://a.example/": new Response("x".repeat(10), { status: 200 }) }, { readBody: true, maxBytes: 10 });
  await run("cap zero", "https://a.example/", { "https://a.example/": new Response("abc", { status: 200 }) }, { readBody: true, maxBytes: 0 });
  await run("utf8", "https://a.example/", { "https://a.example/": new Response(new Uint8Array([0xe2, 0x82, 0xac, 0xff, 0x41]), { status: 200 }) }, { readBody: true });
  await run("no body", "https://a.example/", { "https://a.example/": new Response(null, { status: 204 }) }, { readBody: true });
  await run("headers", "https://a.example/", { "https://a.example/": (_u: URL, init: any) => new Response(JSON.stringify(init.headers), { status: 200, headers: { "content-type": "APPLICATION/JSON" } }) }, { readBody: true, accept: "application/json", headers: { authorization: "t", "user-agent": "X" } });
  await run("default headers", "https://a.example/", { "https://a.example/": (_u: URL, init: any) => new Response(JSON.stringify([init.method, init.headers]), { status: 200 }) }, { readBody: true });
  await run("hash", "https://a.example/p#frag", { "https://a.example/p": html("x") });
  await run("upper host", "https://EXAMPLE.com/Path", { "https://example.com/Path": html("x") });
  await run("trailing dot", "https://example.com./", { "https://example.com./": html("x") });
  const ac = new AbortController(); ac.abort();
  await run("pre-aborted", "https://a.example/", { "https://a.example/": html("x") }, { signal: ac.signal });
  await run("timeout 0", "https://a.example/", { "https://a.example/": html("x") }, { timeoutMs: 0 });
  const throwing: any = async () => { throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNRESET", message: "reset" } }); };
  for (const [name, tr] of [["transport reset", throwing], ["transport timeout", async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }], ["transport abort", async () => { throw Object.assign(new Error("t"), { name: "AbortError" }); }], ["transport tls", async () => { throw Object.assign(new Error("t"), { cause: { code: "CERT_HAS_EXPIRED" } }); }], ["transport ssrf", async () => { throw Object.assign(new Error("t"), { cause: { code: "ESSRF", message: "bad" } }); }]] as any) {
    try { await safeFetch("https://a.example/", { transport: tr, resolver: mockResolver() }); out.sf.push({ name, ok: "?" }); } catch (e) { out.sf.push({ name, err: ser(e) }); }
  }
  // probeLink
  out.probe = [];
  const pr = async (name: string, url: string, routes: any, opts: any = {}, ov: any = {}) => {
    const calls: any[] = [];
    const p: any = await probeLink(url, { transport: mockTransport(routes, calls), resolver: mockResolver(ov), ...opts });
    out.probe.push({ name, url, p: { ...p }, calls });
  };
  await pr("head ok", "https://a.example/", { "https://a.example/": html("hi") });
  await pr("head ok want body", "https://a.example/", { "https://a.example/": html("hi") }, { wantBody: true });
  await pr("head 404 then get", "https://a.example/", { "https://a.example/": (_u: URL, i: any) => i.method === "HEAD" ? new Response(null, { status: 405 }) : html("hi") });
  await pr("both 404", "https://a.example/x", {});
  await pr("429 retry", "https://a.example/", { "https://a.example/": (_u: URL, i: any) => new Response(null, { status: 429, headers: { "retry-after": "30" } }) });
  await pr("503 retry big", "https://a.example/", { "https://a.example/": new Response(null, { status: 503, headers: { "retry-after": "900" } }) });
  await pr("500 no retry", "https://a.example/", { "https://a.example/": new Response(null, { status: 500, headers: { "retry-after": "9" } }) });
  await pr("meta refresh", "https://a.example/", { "https://a.example/": (_u: URL, i: any) => i.method === "HEAD" ? new Response(null, { status: 404 }) : html(`<meta http-equiv="refresh" content="0;url=/new">`), "https://a.example/new": html("new") }, { wantBody: true });
  await pr("meta refresh self", "https://a.example/", { "https://a.example/": (_u: URL, i: any) => i.method === "HEAD" ? new Response(null, { status: 404 }) : html(`<meta http-equiv="refresh" content="0;url=https://a.example/">`) }, { wantBody: true });
  await pr("meta refresh to private", "https://a.example/", { "https://a.example/": (_u: URL, i: any) => i.method === "HEAD" ? new Response(null, { status: 404 }) : html(`<meta http-equiv="refresh" content="0;url=http://10.0.0.1/">`) }, { wantBody: true });
  await pr("pdf head", "https://a.example/f.pdf", { "https://a.example/f.pdf": new Response(null, { status: 200, headers: { "content-type": "application/pdf" } }) }, { wantBody: true });
  await pr("pdf get", "https://a.example/f.pdf", { "https://a.example/f.pdf": (_u: URL, i: any) => i.method === "HEAD" ? new Response(null, { status: 405 }) : new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } }) }, { wantBody: true });
  await pr("no ct get", "https://a.example/", { "https://a.example/": (_u: URL, i: any) => i.method === "HEAD" ? new Response(null, { status: 405 }) : new Response("plain", { status: 200 }) });
  await pr("wantBody false", "https://a.example/", { "https://a.example/": (_u: URL, i: any) => i.method === "HEAD" ? new Response(null, { status: 405 }) : html("x") }, { wantBody: false });
  await pr("ssrf", "http://127.0.0.1/", {});
  await pr("dns", "https://gone.example/", {}, {}, { "gone.example": null });
  await pr("redirect chain", "https://a.example/s", { "https://a.example/s": redirect("https://b.example/e", 301), "https://b.example/e": html("x") });
  await pr("head throws get ok", "https://a.example/", {}, { transport: (async (_u: string, i: any) => { if (i.method === "HEAD") throw Object.assign(new Error("x"), { cause: { code: "ECONNRESET" } }); return html("ok"); }) as any });
  await pr("both throw", "https://a.example/", {}, { transport: (async () => { throw Object.assign(new Error("x"), { name: "TimeoutError" }); }) as any });
  await pr("redirects exceeded", "https://a.example/0", { "https://a.example/*": (u: URL) => redirect("/" + (Number(u.pathname.slice(1)) + 1)) });

  // limiter
  out.limiter = {};
  const sem = (n: any) => { try { return { ok: new Semaphore(n).max }; } catch (e) { return { err: (e as Error).message }; } };
  out.limiter.ctor = [0, -1, NaN, 1, 1.5, 8, Infinity, "2" as any, undefined as any].map((n) => ({ n: String(n), r: sem(n) }));
  const trace = async (max: number, tasks: number) => {
    const s = new Semaphore(max); let active = 0; let peak = 0; const order: number[] = []; const snaps: Array<[number, number]> = [];
    await Promise.all(Array.from({ length: tasks }, (_, i) => s.run(async () => { active++; peak = Math.max(peak, active); order.push(i); snaps.push([s.running, s.waiting]); await Promise.resolve(); await Promise.resolve(); active--; })));
    return { peak, order, snaps, after: [s.running, s.waiting] };
  };
  out.limiter.sem = [await trace(1, 4), await trace(2, 5), await trace(3, 3), await trace(8, 20)];
  const rel = new Semaphore(1); const r1 = await rel.acquire(); r1(); r1(); const r2 = await rel.acquire();
  out.limiter.doubleRelease = [rel.running, rel.waiting]; r2();
  const fail = new Semaphore(1); await fail.run(async () => { throw new Error("x"); }).catch(() => {}); out.limiter.afterThrow = [fail.running, fail.waiting];
  const hl = async (per: number, glob: number, urls: string[]) => {
    const l = new HostLimiter(per, glob); let g = 0; let gpeak = 0; const peaks: Record<string, number> = {};
    await Promise.all(urls.map((u) => l.run(u, async () => { g++; gpeak = Math.max(gpeak, g); const h = new URL(u).hostname; peaks[h] = Math.max(peaks[h] ?? 0, l.activeFor(h)); await Promise.resolve(); await Promise.resolve(); g--; })));
    return { gpeak, peaks, perHost: l.perHost };
  };
  const many = (h: string, n: number) => Array.from({ length: n }, (_, i) => `https://${h}/${i}`);
  out.limiter.host = [await hl(8, 24, many("a.example", 30)), await hl(3, 5, [...many("a.example", 10), ...many("b.example", 10)]), await hl(2, 100, [...many("a.example", 5), ...many("A.EXAMPLE", 5)]), await hl(8, 4, [...many("a.example", 6), ...many("b.example", 6), ...many("c.example", 6)]), await hl(1, 24, many("x.example", 3))];
  const cl = new HostLimiter(); const steps: any[] = [];
  const cool = (u: string, ms: number, now: number) => { cl.cool(u, ms, now); steps.push([u, ms, now, cl.cooledUntil(u)]); };
  steps.push(["fresh", cl.cooledUntil("https://a.example/")]);
  cool("https://a.example/x", 1000, 5000); cool("https://A.example/y", 500, 5000); cool("https://a.example/", 2000, 5000); cool("https://a.example/", 100, 9000);
  cool("not a url", 700, 100); cool("also bad", 300, 100); steps.push(["invalid shared", cl.cooledUntil("zzz")]);
  cool("https://b.example/", 0, 10); cool("https://b.example/", -5, 10); steps.push(["other host", cl.cooledUntil("https://c.example/")]);
  steps.push(["port ignored", (cl.cool("https://p.example:8443/", 50, 1), cl.cooledUntil("https://p.example/"))]);
  out.limiter.cool = steps;
  const slow = new HostLimiter(8, 24); slow.cool("https://s.example/", 30);
  const t0 = Date.now(); await slow.run("https://s.example/", async () => 1); out.limiter.cooldownDelays = Date.now() - t0 >= 25;
  const ab = new HostLimiter(8, 24); ab.cool("https://s.example/", 5000); const ctl = new AbortController(); setTimeout(() => ctl.abort(), 10);
  const t1 = Date.now(); await ab.run("https://s.example/", async () => 1, ctl.signal); out.limiter.abortSkipsWait = Date.now() - t1 < 1000;
  const past = new HostLimiter(8, 24); past.cool("https://s.example/", 1000, 1); const t2 = Date.now(); await past.run("https://s.example/", async () => 1); out.limiter.pastIsFree = Date.now() - t2 < 500;
  out.limiter.defaults = [new HostLimiter().perHost, activeOf()];
  function activeOf() { return new HostLimiter().activeFor("https://nothing.example/"); }
  return out;
}

const RECORDED: any = {
  "consts": {"USER_AGENT":"LychgateBot/0.1 (+https://github.com/demir-sama/lychgate; polite link checker for Kiroween 2026)","DEFAULT_MAX_BYTES":524288,"DEFAULT_TIMEOUT_MS":8000,"MAX_REDIRECTS":5,"ports":["","80","443","8080","8443"],"nx":["EAI_NONAME","ENODATA","ENONAME","ENOTFOUND"],"tr":["EAI_AGAIN","EAI_FAIL","EAI_SYSTEM","EBUSY","ECONNREFUSED","ESERVFAIL","ETIMEDOUT","ETIMEOUT"]},
  "shape": [
    {"u":"file:///etc/passwd","err":{"name":"SsrfError","message":"scheme file: is not allowed","code":"SSRF_BLOCKED"}},
    {"u":"ftp://example.com/","err":{"name":"SsrfError","message":"scheme ftp: is not allowed","code":"SSRF_BLOCKED"}},
    {"u":"http://user:pass@example.com/","err":{"name":"SsrfError","message":"credentials in URL are not allowed","code":"SSRF_BLOCKED"}},
    {"u":"http://u@example.com/","err":{"name":"SsrfError","message":"credentials in URL are not allowed","code":"SSRF_BLOCKED"}},
    {"u":"http://example.com:22/","err":{"name":"SsrfError","message":"port 22 is not allowed","code":"SSRF_BLOCKED"}},
    {"u":"http://example.com:0/","err":{"name":"SsrfError","message":"port 0 is not allowed","code":"SSRF_BLOCKED"}},
    {"u":"http://localhost/","err":{"name":"SsrfError","message":"blocked internal hostname localhost","code":"SSRF_BLOCKED"}},
    {"u":"http://a.localhost/","err":{"name":"SsrfError","message":"blocked internal hostname a.localhost","code":"SSRF_BLOCKED"}},
    {"u":"http://printer.local/","err":{"name":"SsrfError","message":"blocked internal hostname printer.local","code":"SSRF_BLOCKED"}},
    {"u":"http://db.internal/","err":{"name":"SsrfError","message":"blocked internal hostname db.internal","code":"SSRF_BLOCKED"}},
    {"u":"http://intranet/","err":{"name":"SsrfError","message":"single-label hostname intranet is not allowed","code":"SSRF_BLOCKED"}},
    {"u":"http://metadata/","err":{"name":"SsrfError","message":"blocked internal hostname metadata","code":"SSRF_BLOCKED"}},
    {"u":"http://instance-data.ec2.internal/","err":{"name":"SsrfError","message":"blocked internal hostname instance-data.ec2.internal","code":"SSRF_BLOCKED"}},
    {"u":"http://127.0.0.1/","err":{"name":"SsrfError","message":"blocked address 127.0.0.1: IPv4 loopback address","code":"SSRF_BLOCKED"}},
    {"u":"http://[::1]/","err":{"name":"SsrfError","message":"blocked address [::1]: IPv6 loopback address","code":"SSRF_BLOCKED"}},
    {"u":"http://169.254.169.254/","err":{"name":"SsrfError","message":"blocked address 169.254.169.254: IPv4 linkLocal address","code":"SSRF_BLOCKED"}},
    {"u":"http://[fd00:ec2::254]/","err":{"name":"SsrfError","message":"blocked address [fd00:ec2::254]: IPv6 uniqueLocal address","code":"SSRF_BLOCKED"}},
    {"u":"http://10.0.0.1:8080/","err":{"name":"SsrfError","message":"blocked address 10.0.0.1: IPv4 private address","code":"SSRF_BLOCKED"}},
    {"u":"https://8.8.8.8/","ok":"https://8.8.8.8/"},
    {"u":"https://[2606:4700:4700::1111]/","ok":"https://[2606:4700:4700::1111]/"},
    {"u":"not a url","err":{"name":"SsrfError","message":"not a valid absolute URL","code":"SSRF_BLOCKED"}},
    {"u":"","err":{"name":"SsrfError","message":"not a valid absolute URL","code":"SSRF_BLOCKED"}},
    {"u":"http://.","err":{"name":"SsrfError","message":"empty host","code":"SSRF_BLOCKED"}},
    {"u":"http://example.com./","ok":"http://example.com./"},
    {"u":"http://EXAMPLE.com/","ok":"http://example.com/"},
    {"u":"http://100.64.0.1/","err":{"name":"SsrfError","message":"blocked address 100.64.0.1: IPv4 carrierGradeNat address","code":"SSRF_BLOCKED"}},
    {"u":"http://[64:ff9b::808:808]/","err":{"name":"SsrfError","message":"blocked address [64:ff9b::808:808]: IPv6 NAT64 address","code":"SSRF_BLOCKED"}},
    {"u":"http://x.corp/","err":{"name":"SsrfError","message":"blocked internal hostname x.corp","code":"SSRF_BLOCKED"}},
    {"u":"http://x.onion/","err":{"name":"SsrfError","message":"blocked internal hostname x.onion","code":"SSRF_BLOCKED"}},
    {"u":"http://x.home.arpa/","err":{"name":"SsrfError","message":"blocked internal hostname x.home.arpa","code":"SSRF_BLOCKED"}},
    {"u":"http://x.lan/","err":{"name":"SsrfError","message":"blocked internal hostname x.lan","code":"SSRF_BLOCKED"}},
    {"u":"http://x.intranet/","err":{"name":"SsrfError","message":"blocked internal hostname x.intranet","code":"SSRF_BLOCKED"}},
    {"u":"https://example.com:8443/a?b#c","ok":"https://example.com:8443/a?b#c"}
  ],
  "ips": [
    {"i":"8.8.8.8","v":{"ok":true,"normalized":"8.8.8.8"},"lit":true},
    {"i":"93.184.216.34","v":{"ok":true,"normalized":"93.184.216.34"},"lit":true},
    {"i":"10.0.0.1","v":{"ok":false,"reason":"IPv4 private address"},"lit":true},
    {"i":"127.0.0.1","v":{"ok":false,"reason":"IPv4 loopback address"},"lit":true},
    {"i":"169.254.169.254","v":{"ok":false,"reason":"IPv4 linkLocal address"},"lit":true},
    {"i":"100.64.0.1","v":{"ok":false,"reason":"IPv4 carrierGradeNat address"},"lit":true},
    {"i":"192.0.0.192","v":{"ok":false,"reason":"IPv4 reserved address"},"lit":true},
    {"i":"198.18.0.1","v":{"ok":false,"reason":"IPv4 reserved address"},"lit":true},
    {"i":"240.0.0.1","v":{"ok":false,"reason":"IPv4 reserved address"},"lit":true},
    {"i":"0.0.0.0","v":{"ok":false,"reason":"IPv4 unspecified address"},"lit":true},
    {"i":"255.255.255.255","v":{"ok":false,"reason":"IPv4 broadcast address"},"lit":true},
    {"i":"224.0.0.1","v":{"ok":false,"reason":"IPv4 multicast address"},"lit":true},
    {"i":"1.2.3","v":{"ok":false,"reason":"non-canonical IPv4 literal"},"lit":true},
    {"i":"1.2.3.4.5","v":{"ok":false,"reason":"not an IP address"},"lit":false},
    {"i":"256.1.1.1","v":{"ok":false,"reason":"not an IP address"},"lit":false},
    {"i":"01.2.3.4","v":{"ok":false,"reason":"non-canonical IPv4 literal"},"lit":true},
    {"i":"0x7f.1","v":{"ok":false,"reason":"non-canonical IPv4 literal"},"lit":true},
    {"i":"2130706433","v":{"ok":false,"reason":"IPv4 loopback address"},"lit":true},
    {"i":"::1","v":{"ok":false,"reason":"IPv6 loopback address"},"lit":true},
    {"i":"::","v":{"ok":false,"reason":"IPv6 unspecified address"},"lit":true},
    {"i":"::ffff:8.8.8.8","v":{"ok":true,"normalized":"8.8.8.8"},"lit":true},
    {"i":"::ffff:10.0.0.1","v":{"ok":false,"reason":"IPv4 private address"},"lit":true},
    {"i":"::ffff:7f00:1","v":{"ok":false,"reason":"IPv4 loopback address"},"lit":true},
    {"i":"::8.8.8.8","v":{"ok":true,"normalized":"8.8.8.8"},"lit":true},
    {"i":"::127.0.0.1","v":{"ok":false,"reason":"IPv4 loopback address"},"lit":true},
    {"i":"::1.2","v":{"ok":false,"reason":"not an IP address"},"lit":false},
    {"i":"64:ff9b::808:808","v":{"ok":false,"reason":"IPv6 NAT64 address"},"lit":true},
    {"i":"64:ff9b::7f00:1","v":{"ok":false,"reason":"IPv4 loopback address"},"lit":true},
    {"i":"64:ff9b:1::1","v":{"ok":false,"reason":"IPv6 rfc6052 address"},"lit":true},
    {"i":"2002:808:808::","v":{"ok":false,"reason":"IPv6 6to4 address"},"lit":true},
    {"i":"2001:0:4136:e378:8000:63bf:3fff:fdd2","v":{"ok":false,"reason":"IPv6 teredo address"},"lit":true},
    {"i":"2001:db8::1","v":{"ok":false,"reason":"IPv6 reserved address"},"lit":true},
    {"i":"fe80::1","v":{"ok":false,"reason":"IPv6 linkLocal address"},"lit":true},
    {"i":"fe80::1%eth0","v":{"ok":false,"reason":"IPv6 address with zone id"},"lit":true},
    {"i":"fd00:ec2::254","v":{"ok":false,"reason":"IPv6 uniqueLocal address"},"lit":true},
    {"i":"fd12::1","v":{"ok":false,"reason":"IPv6 uniqueLocal address"},"lit":true},
    {"i":"ff02::1","v":{"ok":false,"reason":"IPv6 multicast address"},"lit":true},
    {"i":"100::1","v":{"ok":false,"reason":"IPv6 discard address"},"lit":true},
    {"i":"3fff::1","v":{"ok":false,"reason":"IPv6 reserved address"},"lit":true},
    {"i":"2606:4700:4700::1111","v":{"ok":true,"normalized":"2606:4700:4700:0:0:0:0:1111"},"lit":true},
    {"i":"[2606:4700:4700::1111]","v":{"ok":true,"normalized":"2606:4700:4700:0:0:0:0:1111"},"lit":true},
    {"i":"[::1]","v":{"ok":false,"reason":"IPv6 loopback address"},"lit":true},
    {"i":"  8.8.8.8  ","v":{"ok":true,"normalized":"8.8.8.8"},"lit":false},
    {"i":"4000::1","v":{"ok":false,"reason":"IPv6 outside global unicast 2000::/3"},"lit":true},
    {"i":"1::1","v":{"ok":false,"reason":"IPv6 outside global unicast 2000::/3"},"lit":true},
    {"i":"abc","v":{"ok":false,"reason":"not an IP address"},"lit":false},
    {"i":"8.8.8.8/24","v":{"ok":false,"reason":"not an IP address"},"lit":false}
  ],
  "lit": [
    {"h":"[::1]","v":true},
    {"h":"::1","v":true},
    {"h":"1.2.3.4","v":true},
    {"h":"example.com","v":false},
    {"h":"0x7f.1","v":true},
    {"h":"[1.2.3.4]","v":true},
    {"h":"1.2.3","v":true},
    {"h":"[]","v":false},
    {"h":"","v":false}
  ],
  "dev": [
    {"e":{},"v":false},
    {"e":{"LYCHGATE_DEV_ALLOW_FAKE_IP":"1"},"v":true},
    {"e":{"LYCHGATE_DEV_ALLOW_FAKE_IP":"1","NODE_ENV":"production"},"v":false},
    {"e":{"LYCHGATE_DEV_ALLOW_FAKE_IP":"1","VERCEL":"1"},"v":false},
    {"e":{"LYCHGATE_DEV_ALLOW_FAKE_IP":"0"},"v":false},
    {"e":{"LYCHGATE_DEV_ALLOW_FAKE_IP":"1","NODE_ENV":"test"},"v":true}
  ],
  "resolve": [
    {"h":"example.com","o":{},"ok":[{"address":"93.184.216.34","family":4}]},
    {"h":"a.example","o":{"a.example":["10.0.0.1"]},"err":{"name":"SsrfError","message":"a.example resolves to blocked address 10.0.0.1: IPv4 private address","code":"SSRF_BLOCKED"}},
    {"h":"a.example","o":{"a.example":["8.8.8.8","10.0.0.1"]},"err":{"name":"SsrfError","message":"a.example resolves to blocked address 10.0.0.1: IPv4 private address","code":"SSRF_BLOCKED"}},
    {"h":"a.example","o":{"a.example":null},"err":{"name":"DnsError","message":"DNS lookup failed for a.example (ENOTFOUND)","code":"ENOTFOUND"}},
    {"h":"a.example","o":{"a.example":[]},"err":{"name":"DnsError","message":"no DNS records for a.example","code":"ENODATA"}},
    {"h":"127.0.0.1","o":{},"err":{"name":"SsrfError","message":"blocked address 127.0.0.1: IPv4 loopback address","code":"SSRF_BLOCKED"}},
    {"h":"[::1]","o":{},"err":{"name":"SsrfError","message":"blocked address ::1: IPv6 loopback address","code":"SSRF_BLOCKED"}},
    {"h":"8.8.8.8","o":{},"ok":[{"address":"8.8.8.8","family":4}]},
    {"h":"[2606:4700:4700::1111]","o":{},"ok":[{"address":"2606:4700:4700::1111","family":6}]},
    {"h":"a.example","o":{"a.example":["::ffff:7f00:1"]},"err":{"name":"SsrfError","message":"a.example resolves to blocked address ::ffff:7f00:1: IPv4 loopback address","code":"SSRF_BLOCKED"}},
    {"h":"a.example","o":{"a.example":["8.8.8.8","2606:4700:4700::1111"]},"ok":[{"address":"8.8.8.8","family":4},{"address":"2606:4700:4700::1111","family":6}]}
  ],
  "resolveErr": [
    {"name":"DnsError","message":"DNS lookup failed for a.example (ESERVFAIL)","code":"ESERVFAIL"},
    {"name":"DnsError","message":"DNS lookup failed for a.example (EBUSY)","code":"EBUSY"},
    {"name":"DnsError","message":"DNS lookup failed for a.example ()","code":""}
  ],
  "resolveNull": {"name":"DnsError","message":"DNS lookup failed for a.example (EDNS)","code":"EDNS"},
  "classify": [
    {"kind":"connection","message":"boom"},
    {"kind":"timeout","message":"timed out"},
    {"kind":"aborted","message":"aborted"},
    {"kind":"timeout","code":"UND_ERR_CONNECT_TIMEOUT","message":"timed out"},
    {"kind":"dns","code":"ENOTFOUND","message":"DNS lookup failed (ENOTFOUND)"},
    {"kind":"dns","code":"EAI_AGAIN","message":"DNS lookup failed (EAI_AGAIN)"},
    {"kind":"tls","code":"CERT_HAS_EXPIRED","message":"TLS error (CERT_HAS_EXPIRED)"},
    {"kind":"tls","code":"ERR_TLS_CERT_ALTNAME_INVALID","message":"TLS error (ERR_TLS_CERT_ALTNAME_INVALID)"},
    {"kind":"tls","code":"DEPTH_ZERO_SELF_SIGNED_CERT","message":"TLS error (DEPTH_ZERO_SELF_SIGNED_CERT)"},
    {"kind":"connection","code":"ECONNRESET","message":"reset"},
    {"kind":"ssrf","code":"SSRF_BLOCKED","message":"nope"},
    {"kind":"ssrf","code":"SSRF_BLOCKED","message":"blocked"},
    {"kind":"timeout","code":"ETIMEDOUT","message":"timed out"},
    {"kind":"timeout","code":"UND_ERR_BODY_TIMEOUT","message":"timed out"},
    {"kind":"tls","code":"SSL_ERROR","message":"TLS error (SSL_ERROR)"},
    {"kind":"connection","message":"connection failed"},
    {"kind":"connection","message":"connection failed"},
    {"kind":"connection","message":"connection failed"},
    {"kind":"connection","message":"connection failed"},
    {"kind":"connection","message":"connection failed"},
    {"kind":"connection","message":"f"},
    {"kind":"tls","code":"C","message":"m"},
    {"kind":"ssrf","code":"SSRF_BLOCKED","message":"scheme file: is not allowed"},
    {"kind":"dns","code":"ENODATA","message":"DNS lookup failed (ENODATA)"},
    {"kind":"dns","code":"EAI_NONAME","message":"DNS lookup failed (EAI_NONAME)"}
  ],
  "retry": [
    {"v":"5","r":5},
    {"v":"0","r":0},
    {"v":"120","r":60},
    {"v":"  7 ","r":7},
    {"v":"-3","r":0},
    {"v":"abc"},
    {"v":""},
    {"v":"Wed, 21 Oct 2015 07:28:00 GMT","r":0},
    {"v":"1.5","r":0},
    {"v":null},
    {}
  ],
  "retryFixed": [
    {"v":"Wed, 21 Oct 2015 07:28:30 GMT","n":1445412480000,"r":30},
    {"v":"Wed, 21 Oct 2015 07:30:00 GMT","n":1445412480000,"r":60},
    {"v":"Wed, 21 Oct 2015 07:00:00 GMT","n":1445412480000,"r":0},
    {"v":"Wed, 21 Oct 2015 07:28:00.5 GMT","n":1445412480000,"r":1},
    {"v":"99999999999999999999","n":0,"r":60}
  ],
  "meta": [
    {"m":"<meta http-equiv=\"refresh\" content=\"0; url=/new\">","r":"https://a.example/new"},
    {"m":"<meta http-equiv=refresh content=\"5;URL='https://b.example/x'\">","r":"https://b.example/x"},
    {"m":"<META HTTP-EQUIV=\"Refresh\" CONTENT=\"0;url=https://a.example/p/q\">","r":null},
    {"m":"<meta http-equiv=\"refresh\" content=\"0\">","r":null},
    {"m":"<meta http-equiv=\"refresh\" content=\"0; url=http://[bad\">","r":null},
    {"m":"<meta name=\"x\" content=\"y\">","r":null},
    {"m":"<meta http-equiv=\"refresh\" content='0; url=\"rel/path\"'>","r":"https://a.example/p/rel/path"},
    {"m":"<p>no</p>","r":null},
    {"m":"<meta http-equiv=\"refresh\" content=\"0;url=\">","r":null},
    {"m":"<meta content=\"0;url=/z\" http-equiv=\"refresh\">","r":"https://a.example/z"},
    {"m":"<meta http-equiv=\"refresh\" content=\"3; url=//c.example/\">","r":"https://c.example/"},
    {"m":"<meta http-equiv=\"refresh\" content=\"0; url=javascript:alert(1)\">","r":"javascript:alert(1)"},
    {"m":"<meta http-equiv=\"refresh\" content=\"0; url=a b.html\">","r":"https://a.example/p/a%20b.html"}
  ],
  "sf": [
    {"name":"plain","url":"https://a.example/","opts":[],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"plain body","url":"https://a.example/","opts":["readBody"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8","body":"<!doctype html><html><head><title>Page</title></head><body>hello</body></html>","truncated":false},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"head no body","url":"https://a.example/","opts":["method","readBody"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://a.example/","method":"HEAD"}]},
    {"name":"redir","url":"https://a.example/s","opts":[],"ok":{"status":200,"finalUrl":"https://b.example/e","redirects":[{"from":"https://a.example/s","to":"https://a.example/m","status":301},{"from":"https://a.example/m","to":"https://b.example/e","status":302}],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://a.example/s","method":"GET"},{"url":"https://a.example/m","method":"GET"},{"url":"https://b.example/e","method":"GET"}]},
    {"name":"redir loop 5","url":"https://a.example/0","err":{"name":"FetchFailure","message":"more than 5 redirects","kind":"too_many_redirects","redirects":[{"from":"https://a.example/0","to":"https://a.example/1","status":302},{"from":"https://a.example/1","to":"https://a.example/2","status":302},{"from":"https://a.example/2","to":"https://a.example/3","status":302},{"from":"https://a.example/3","to":"https://a.example/4","status":302},{"from":"https://a.example/4","to":"https://a.example/5","status":302}]},"calls":[{"url":"https://a.example/0","method":"GET"},{"url":"https://a.example/1","method":"GET"},{"url":"https://a.example/2","method":"GET"},{"url":"https://a.example/3","method":"GET"},{"url":"https://a.example/4","method":"GET"},{"url":"https://a.example/5","method":"GET"}]},
    {"name":"redir max 2","url":"https://a.example/0","err":{"name":"FetchFailure","message":"more than 2 redirects","kind":"too_many_redirects","redirects":[{"from":"https://a.example/0","to":"https://a.example/1","status":302},{"from":"https://a.example/1","to":"https://a.example/2","status":302}]},"calls":[{"url":"https://a.example/0","method":"GET"},{"url":"https://a.example/1","method":"GET"},{"url":"https://a.example/2","method":"GET"}]},
    {"name":"redir 0","url":"https://a.example/0","err":{"name":"FetchFailure","message":"more than 0 redirects","kind":"too_many_redirects","redirects":[]},"calls":[{"url":"https://a.example/0","method":"GET"}]},
    {"name":"redir invalid","url":"https://a.example/","err":{"name":"FetchFailure","message":"invalid redirect Location: http://[bad","kind":"invalid","redirects":[]},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"redir no location","url":"https://a.example/","opts":[],"ok":{"status":302,"finalUrl":"https://a.example/","redirects":[],"contentType":""},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"redir to private","url":"https://a.example/","err":{"name":"FetchFailure","message":"blocked address 169.254.169.254: IPv4 linkLocal address","code":"SSRF_BLOCKED","kind":"ssrf","redirects":[{"from":"https://a.example/","to":"http://169.254.169.254/","status":302}]},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"redir to port","url":"https://a.example/","err":{"name":"FetchFailure","message":"port 22 is not allowed","code":"SSRF_BLOCKED","kind":"ssrf","redirects":[{"from":"https://a.example/","to":"https://a.example:22/","status":302}]},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"redir to private dns","url":"https://a.example/","err":{"name":"FetchFailure","message":"b.example resolves to blocked address 10.0.0.1: IPv4 private address","code":"SSRF_BLOCKED","kind":"ssrf","redirects":[{"from":"https://a.example/","to":"https://b.example/","status":302}]},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"start private","url":"http://10.0.0.1/","err":{"name":"FetchFailure","message":"blocked address 10.0.0.1: IPv4 private address","code":"SSRF_BLOCKED","kind":"ssrf","redirects":[]},"calls":[]},
    {"name":"start nxdomain","url":"https://gone.example/","err":{"name":"FetchFailure","message":"DNS lookup failed for gone.example (ENOTFOUND)","code":"ENOTFOUND","kind":"dns","redirects":[]},"calls":[]},
    {"name":"404","url":"https://a.example/x","opts":[],"ok":{"status":404,"finalUrl":"https://a.example/x","redirects":[],"contentType":"text/html"},"calls":[{"url":"https://a.example/x","method":"GET"}]},
    {"name":"500","url":"https://a.example/x","opts":[],"ok":{"status":500,"finalUrl":"https://a.example/x","redirects":[],"contentType":""},"calls":[{"url":"https://a.example/x","method":"GET"}]},
    {"name":"cap","url":"https://a.example/","opts":["readBody","maxBytes"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/plain","body":"xxxxxxxxxx","truncated":true},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"cap exact","url":"https://a.example/","opts":["readBody","maxBytes"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/plain;charset=utf-8","body":"xxxxxxxxxx","truncated":false},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"cap zero","url":"https://a.example/","opts":["readBody","maxBytes"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/plain;charset=utf-8","body":"","truncated":true},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"utf8","url":"https://a.example/","opts":["readBody"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"","body":"€�A","truncated":false},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"no body","url":"https://a.example/","opts":["readBody"],"ok":{"status":204,"finalUrl":"https://a.example/","redirects":[],"contentType":"","body":"","truncated":false},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"headers","url":"https://a.example/","opts":["readBody","accept","headers"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"application/json","body":"{\"user-agent\":\"X\",\"accept\":\"application/json\",\"accept-language\":\"en\",\"authorization\":\"t\"}","truncated":false},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"default headers","url":"https://a.example/","opts":["readBody"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/plain;charset=utf-8","body":"[\"GET\",{\"user-agent\":\"LychgateBot/0.1 (+https://github.com/demir-sama/lychgate; polite link checker for Kiroween 2026)\",\"accept\":\"text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8\",\"accept-language\":\"en\"}]","truncated":false},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"hash","url":"https://a.example/p#frag","opts":[],"ok":{"status":404,"finalUrl":"https://a.example/p#frag","redirects":[],"contentType":"text/html"},"calls":[{"url":"https://a.example/p#frag","method":"GET"}]},
    {"name":"upper host","url":"https://EXAMPLE.com/Path","opts":[],"ok":{"status":200,"finalUrl":"https://example.com/Path","redirects":[],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://example.com/Path","method":"GET"}]},
    {"name":"trailing dot","url":"https://example.com./","opts":[],"ok":{"status":200,"finalUrl":"https://example.com./","redirects":[],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://example.com./","method":"GET"}]},
    {"name":"pre-aborted","url":"https://a.example/","err":{"name":"FetchFailure","message":"aborted","kind":"aborted","redirects":[]},"calls":[]},
    {"name":"timeout 0","url":"https://a.example/","opts":["timeoutMs"],"ok":{"status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://a.example/","method":"GET"}]},
    {"name":"transport reset","err":{"name":"FetchFailure","message":"reset","code":"ECONNRESET","kind":"connection","redirects":[]}},
    {"name":"transport timeout","err":{"name":"FetchFailure","message":"timed out","kind":"timeout","redirects":[]}},
    {"name":"transport abort","err":{"name":"FetchFailure","message":"aborted","kind":"aborted","redirects":[]}},
    {"name":"transport tls","err":{"name":"FetchFailure","message":"TLS error (CERT_HAS_EXPIRED)","code":"CERT_HAS_EXPIRED","kind":"tls","redirects":[]}},
    {"name":"transport ssrf","err":{"name":"FetchFailure","message":"bad","code":"SSRF_BLOCKED","kind":"ssrf","redirects":[]}}
  ],
  "probe": [
    {"name":"head ok","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"HEAD","status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://a.example/","method":"HEAD"}]},
    {"name":"head ok want body","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8","body":"<!doctype html><html><head><title>Page</title></head><body>hi</body></html>"},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"head 404 then get","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8","body":"<!doctype html><html><head><title>Page</title></head><body>hi</body></html>"},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"both 404","url":"https://a.example/x","p":{"url":"https://a.example/x","ok":false,"method":"GET","status":404,"finalUrl":"https://a.example/x","redirects":[],"contentType":"text/html","body":"not found"},"calls":[{"url":"https://a.example/x","method":"HEAD"},{"url":"https://a.example/x","method":"GET"}]},
    {"name":"429 retry","url":"https://a.example/","p":{"url":"https://a.example/","ok":false,"method":"GET","status":429,"finalUrl":"https://a.example/","redirects":[],"contentType":"","body":"","retryAfter":30},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"503 retry big","url":"https://a.example/","p":{"url":"https://a.example/","ok":false,"method":"GET","status":503,"finalUrl":"https://a.example/","redirects":[],"contentType":"","body":"","retryAfter":60},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"500 no retry","url":"https://a.example/","p":{"url":"https://a.example/","ok":false,"method":"GET","status":500,"finalUrl":"https://a.example/","redirects":[],"contentType":"","body":""},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"meta refresh","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/new","redirects":[{"from":"https://a.example/","to":"https://a.example/new","status":200}],"contentType":"text/html; charset=utf-8","body":"<!doctype html><html><head><title>Page</title></head><body>new</body></html>"},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"},{"url":"https://a.example/new","method":"GET"}]},
    {"name":"meta refresh self","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8","body":"<!doctype html><html><head><title>Page</title></head><body><meta http-equiv=\"refresh\" content=\"0;url=https://a.example/\"></body></html>"},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"meta refresh to private","url":"https://a.example/","p":{"url":"https://a.example/","ok":false,"method":"GET","redirects":[{"from":"https://a.example/","to":"http://10.0.0.1/","status":200}],"error":{"kind":"ssrf","code":"SSRF_BLOCKED","message":"blocked address 10.0.0.1: IPv4 private address"}},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"pdf head","url":"https://a.example/f.pdf","p":{"url":"https://a.example/f.pdf","ok":true,"method":"HEAD","status":200,"finalUrl":"https://a.example/f.pdf","redirects":[],"contentType":"application/pdf"},"calls":[{"url":"https://a.example/f.pdf","method":"HEAD"}]},
    {"name":"pdf get","url":"https://a.example/f.pdf","p":{"url":"https://a.example/f.pdf","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/f.pdf","redirects":[],"contentType":"application/pdf"},"calls":[{"url":"https://a.example/f.pdf","method":"HEAD"},{"url":"https://a.example/f.pdf","method":"GET"}]},
    {"name":"no ct get","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/plain;charset=utf-8"},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"wantBody false","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://a.example/","method":"HEAD"},{"url":"https://a.example/","method":"GET"}]},
    {"name":"ssrf","url":"http://127.0.0.1/","p":{"url":"http://127.0.0.1/","ok":false,"method":"HEAD","redirects":[],"error":{"kind":"ssrf","code":"SSRF_BLOCKED","message":"blocked address 127.0.0.1: IPv4 loopback address"}},"calls":[]},
    {"name":"dns","url":"https://gone.example/","p":{"url":"https://gone.example/","ok":false,"method":"HEAD","redirects":[],"error":{"kind":"dns","code":"ENOTFOUND","message":"DNS lookup failed for gone.example (ENOTFOUND)"}},"calls":[]},
    {"name":"redirect chain","url":"https://a.example/s","p":{"url":"https://a.example/s","ok":true,"method":"HEAD","status":200,"finalUrl":"https://b.example/e","redirects":[{"from":"https://a.example/s","to":"https://b.example/e","status":301}],"contentType":"text/html; charset=utf-8"},"calls":[{"url":"https://a.example/s","method":"HEAD"},{"url":"https://b.example/e","method":"HEAD"}]},
    {"name":"head throws get ok","url":"https://a.example/","p":{"url":"https://a.example/","ok":true,"method":"GET","status":200,"finalUrl":"https://a.example/","redirects":[],"contentType":"text/html; charset=utf-8","body":"<!doctype html><html><head><title>Page</title></head><body>ok</body></html>"},"calls":[]},
    {"name":"both throw","url":"https://a.example/","p":{"url":"https://a.example/","ok":false,"method":"GET","redirects":[],"error":{"kind":"timeout","message":"timed out"}},"calls":[]},
    {"name":"redirects exceeded","url":"https://a.example/0","p":{"url":"https://a.example/0","ok":false,"method":"GET","redirects":[{"from":"https://a.example/0","to":"https://a.example/1","status":302},{"from":"https://a.example/1","to":"https://a.example/2","status":302},{"from":"https://a.example/2","to":"https://a.example/3","status":302},{"from":"https://a.example/3","to":"https://a.example/4","status":302},{"from":"https://a.example/4","to":"https://a.example/5","status":302}],"error":{"kind":"too_many_redirects","message":"more than 5 redirects"}},"calls":[{"url":"https://a.example/0","method":"HEAD"},{"url":"https://a.example/1","method":"HEAD"},{"url":"https://a.example/2","method":"HEAD"},{"url":"https://a.example/3","method":"HEAD"},{"url":"https://a.example/4","method":"HEAD"},{"url":"https://a.example/5","method":"HEAD"},{"url":"https://a.example/0","method":"GET"},{"url":"https://a.example/1","method":"GET"},{"url":"https://a.example/2","method":"GET"},{"url":"https://a.example/3","method":"GET"},{"url":"https://a.example/4","method":"GET"},{"url":"https://a.example/5","method":"GET"}]}
  ],
  "limiter": {"ctor":[{"n":"0","r":{"err":"semaphore max must be >= 1"}},{"n":"-1","r":{"err":"semaphore max must be >= 1"}},{"n":"NaN","r":{"err":"semaphore max must be >= 1"}},{"n":"1","r":{"ok":1}},{"n":"1.5","r":{"ok":1.5}},{"n":"8","r":{"ok":8}},{"n":"Infinity","r":{"ok":null}},{"n":"2","r":{"ok":"2"}},{"n":"undefined","r":{"err":"semaphore max must be >= 1"}}],"sem":[{"peak":1,"order":[0,1,2,3],"snaps":[[1,3],[1,2],[1,1],[1,0]],"after":[0,0]},{"peak":2,"order":[0,1,2,3,4],"snaps":[[2,3],[2,3],[2,1],[2,1],[1,0]],"after":[0,0]},{"peak":3,"order":[0,1,2],"snaps":[[3,0],[3,0],[3,0]],"after":[0,0]},{"peak":8,"order":[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19],"snaps":[[8,12],[8,12],[8,12],[8,12],[8,12],[8,12],[8,12],[8,12],[8,4],[8,4],[8,4],[8,4],[8,4],[8,4],[8,4],[8,4],[4,0],[4,0],[4,0],[4,0]],"after":[0,0]}],"doubleRelease":[1,0],"afterThrow":[0,0],"host":[{"gpeak":8,"peaks":{"a.example":8},"perHost":8},{"gpeak":5,"peaks":{"a.example":3,"b.example":3},"perHost":3},{"gpeak":2,"peaks":{"a.example":2},"perHost":2},{"gpeak":4,"peaks":{"a.example":6,"b.example":6,"c.example":6},"perHost":8},{"gpeak":1,"peaks":{"x.example":1},"perHost":1}],"cool":[["fresh",0],["https://a.example/x",1000,5000,6000],["https://A.example/y",500,5000,6000],["https://a.example/",2000,5000,7000],["https://a.example/",100,9000,9100],["not a url",700,100,800],["also bad",300,100,800],["invalid shared",800],["https://b.example/",0,10,10],["https://b.example/",-5,10,10],["other host",0],["port ignored",51]],"cooldownDelays":true,"abortSkipsWait":true,"pastIsFree":true,"defaults":[8,0]},
};

let live: any;
beforeAll(async () => {
  live = JSON.parse(JSON.stringify(await collect()));
});

const label = (row: unknown) => String(JSON.stringify(row)).slice(0, 90);

describe("R12.1 constants are unchanged", () => {
  it("limits, ports and the user agent", () => {
    expect(live.consts).toEqual(RECORDED.consts);
    expect(RECORDED.consts.ports).toEqual(["", "80", "443", "8080", "8443"]);
    expect(RECORDED.consts.DEFAULT_TIMEOUT_MS).toBe(8000);
    expect(RECORDED.consts.MAX_REDIRECTS).toBe(5);
    expect(RECORDED.consts.DEFAULT_MAX_BYTES).toBe(512 * 1024);
  });
});

const SECTIONS: Array<[string, string, (row: any) => unknown]> = [
  ["shape", "assertSafeUrlShape answer and message", (r) => r.u],
  ["ips", "checkIp verdict and reason", (r) => r.i],
  ["lit", "isIpLiteral", (r) => r.h],
  ["dev", "devFakeIpAllowed", (r) => r.e],
  ["resolve", "resolvePublic answer, error class and message", (r) => [r.h, r.o]],
  ["resolveErr", "resolvePublic wraps resolver failures", (r) => r],
  ["classify", "classifyError kind, code and message", (r) => r],
  ["retry", "parseRetryAfter", (r) => r.v],
  ["retryFixed", "parseRetryAfter with a fixed clock", (r) => [r.v, r.n]],
  ["meta", "metaRefreshTarget", (r) => r.m],
  ["sf", "safeFetch result or failure, hops and calls made", (r) => r.name],
  ["probe", "probeLink result and calls made", (r) => r.name],
];

for (const [key, title, name] of SECTIONS) {
  describe(`recorded: ${title} (${RECORDED[key].length} rows)`, () => {
    it.each(RECORDED[key].map((row: any, i: number) => [i, label(name(row))]))("row %i %s", (...args: any[]) => {
      const i = args[0] as number;
      expect(live[key][i]).toEqual(RECORDED[key][i]);
    });
    it("has the same number of rows", () => {
      expect(live[key]).toHaveLength(RECORDED[key].length);
    });
  });
}

describe("recorded: limiter", () => {
  for (const key of ["ctor", "sem", "host", "cool"]) {
    it.each(RECORDED.limiter[key].map((row: any, i: number) => [i, label(row)]))(`${key} row %i %s`, (...args: any[]) => {
      const i = args[0] as number;
      expect(live.limiter[key][i]).toEqual(RECORDED.limiter[key][i]);
    });
  }
  it("release is idempotent, a throwing task frees its slot, defaults are 8 per host", () => {
    expect(live.limiter.doubleRelease).toEqual(RECORDED.limiter.doubleRelease);
    expect(live.limiter.afterThrow).toEqual(RECORDED.limiter.afterThrow);
    expect(live.limiter.defaults).toEqual(RECORDED.limiter.defaults);
  });
  it("a cooldown delays the next request, an abort cuts the wait, a past cooldown is free", () => {
    expect(live.limiter.cooldownDelays).toBe(true);
    expect(live.limiter.abortSkipsWait).toBe(true);
    expect(live.limiter.pastIsFree).toBe(true);
  });
});

describe("properties", () => {
  it("checkIp and isIpLiteral never throw and return a verdict for any string", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (s) => {
        const v = checkIp(s);
        expect(typeof v.ok).toBe("boolean");
        if (v.ok) expect(typeof v.normalized).toBe("string");
        else expect(typeof v.reason).toBe("string");
        expect(typeof isIpLiteral(s)).toBe("boolean");
      }),
      { numRuns: 400 },
    );
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 60 }), (s) => {
        checkIp(s);
        isIpLiteral(s);
      }),
      { numRuns: 200 },
    );
  });

  it("an accepted address stays accepted when re-checked in its normalised form", () => {
    fc.assert(
      fc.property(fc.ipV4(), fc.ipV6(), (a, b) => {
        for (const ip of [a, b]) {
          const v = checkIp(ip);
          if (v.ok) expect(checkIp(v.normalized).ok).toBe(true);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("every blocked IPv4 range is refused, bare and as an IPv4-mapped IPv6 address", () => {
    const blocked = (a: number, b: number) =>
      a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), (a, b, c, d) => {
        const v4 = `${a}.${b}.${c}.${d}`;
        const mapped = `::ffff:${v4}`;
        if (blocked(a, b)) {
          expect(checkIp(v4).ok).toBe(false);
          expect(checkIp(mapped).ok).toBe(false);
        }
        expect(checkIp(mapped).ok).toBe(checkIp(v4).ok);
      }),
      { numRuns: 600 },
    );
  });

  it("an accepted IPv6 address is inside 2000::/3", () => {
    fc.assert(
      fc.property(fc.ipV6(), (ip) => {
        const v = checkIp(ip);
        // An IPv4-mapped or IPv4-compatible form normalises to the dotted IPv4 address; only a real IPv6 result is checked here.
        if (v.ok && v.normalized.includes(":")) expect(parseInt(v.normalized.split(":")[0], 16) >> 13).toBe(1);
      }),
      { numRuns: 500 },
    );
  });

  it("assertSafeUrlShape only ever throws SsrfError, for any string", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (s) => {
        try {
          assertSafeUrlShape(s);
        } catch (e) {
          expect((e as Error).name).toBe("SsrfError");
          expect((e as { code?: string }).code).toBe("SSRF_BLOCKED");
        }
      }),
      { numRuns: 500 },
    );
  });

  it("assertSafeUrlShape refuses every port outside the allow-list and accepts the four allowed", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 65535 }), (p) => {
        const allowed = [80, 443, 8080, 8443].includes(p);
        const run = () => assertSafeUrlShape(`https://example.com:${p}/`);
        // 443 on https is the scheme default: the URL parser drops it, so it is allowed as an empty port.
        if (allowed) expect(run).not.toThrow();
        else expect(run).toThrow(/port \d+ is not allowed/);
      }),
      { numRuns: 300 },
    );
  });

  it("a host with a refused suffix is refused whatever the label before it", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/), fc.constantFrom(".localhost", ".local", ".internal", ".intranet", ".lan", ".home.arpa", ".corp", ".onion"), (label, suffix) => {
        expect(() => assertSafeUrlShape(`https://${label}${suffix}/`)).toThrow(/blocked internal hostname/);
      }),
      { numRuns: 200 },
    );
  });

  it("assertPublicUrl refuses a URL whose resolver answer holds any non-public address", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom("93.184.216.34", "8.8.8.8", "10.0.0.1", "127.0.0.1", "169.254.169.254", "::1", "fd00::1"), { minLength: 1, maxLength: 5 }), async (answers) => {
        const resolver = mockResolver({ "p.example": answers });
        const dirty = answers.some((a) => !checkIp(a).ok);
        const r = await assertPublicUrl("https://p.example/", resolver).then(() => "ok", (e: Error) => e.name);
        expect(r).toBe(dirty ? "SsrfError" : "ok");
      }),
      { numRuns: 150 },
    );
  });

  it("safeFetch never reaches the transport for a URL that fails the shape check", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 60 }), async (s) => {
        let called = 0;
        const transport = async () => {
          called++;
          return new Response("x");
        };
        const shapeFails = (() => {
          try {
            assertSafeUrlShape(s);
            return false;
          } catch {
            return true;
          }
        })();
        const r = await safeFetch(s, { transport, resolver: mockResolver() }).then(() => "ok", (e: unknown) => (e as FetchFailure).kind);
        if (shapeFails) {
          expect(called).toBe(0);
          expect(r).toBe("ssrf");
        }
      }),
      { numRuns: 300 },
    );
  });

  it("classifyError never throws and always returns a known kind", () => {
    const kinds = ["ssrf", "dns", "timeout", "tls", "connection", "too_many_redirects", "invalid", "aborted"];
    fc.assert(
      fc.property(fc.anything(), (e) => {
        const c = (() => {
          try {
            return classifyError(e);
          } catch {
            return null;
          }
        })();
        // The old code throws on null and undefined: pinned in the recorded rows, not here.
        if (e !== null && e !== undefined) {
          expect(c).not.toBeNull();
          expect(kinds).toContain(c!.kind);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("parseRetryAfter is undefined or between 0 and 60 for any string", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        const r = parseRetryAfter(s, 1_700_000_000_000);
        if (r !== undefined) {
          expect(r).toBeGreaterThanOrEqual(0);
          expect(r).toBeLessThanOrEqual(60);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("metaRefreshTarget never throws and returns an absolute http(s)-or-other URL or null", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        const r = metaRefreshTarget(s, "https://a.example/p");
        expect(r === null || typeof r === "string").toBe(true);
        if (r) expect(() => new URL(r)).not.toThrow();
      }),
      { numRuns: 400 },
    );
  });

  it("a Semaphore never runs more than max tasks at once, for any max and task count", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), fc.integer({ min: 0, max: 25 }), async (max, n) => {
        const s = new Semaphore(max);
        let active = 0;
        let peak = 0;
        await Promise.all(
          Array.from({ length: n }, () =>
            s.run(async () => {
              active++;
              peak = Math.max(peak, active);
              await Promise.resolve();
              active--;
            }),
          ),
        );
        expect(peak).toBeLessThanOrEqual(max);
        expect([s.running, s.waiting]).toEqual([0, 0]);
      }),
      { numRuns: 100 },
    );
  });

  it("a cooldown only ever extends: cooledUntil is the maximum of every now + ms for that host", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 5000 })), { minLength: 1, maxLength: 12 }), (steps) => {
        const l = new HostLimiter();
        let best = 0;
        for (const [ms, now] of steps) {
          l.cool("https://h.example/x", ms, now);
          best = Math.max(best, now + ms);
          expect(l.cooledUntil("https://h.example/")).toBe(best);
        }
      }),
      { numRuns: 200 },
    );
  });
});
