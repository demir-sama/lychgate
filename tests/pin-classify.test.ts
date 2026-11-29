import { readFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { classify, DEAD_CLASSES, fmtTs, LINK_CLASSES, NEEDS_RESURRECTION, THRESHOLDS, type Evidence } from "@/lib/classify/classify";
import { cosineSimilarity, lengthRatio, parseHtml, tokenize } from "@/lib/classify/html";
import {
  detectEpitaph,
  detectParked,
  EPITAPH_MAX_SENTENCE,
  EPITAPH_MAX_TEXT,
  EPITAPH_PHRASES,
  looksLikeNotFound,
  movedOffsite,
  PARKED_PATTERNS,
  PARKING_HOSTS,
  redirectedToRoot,
} from "@/lib/classify/signals";
import { classify as oracle } from "./fixtures/classify-oracle";

// core-rebuild task 3 pin test for lib/classify/{signals,html,classify}.ts.
// Every table below was recorded from the OLD code on 29 Nov 2026 with a throwaway script (not committed),
// then pasted. The suite passed on the old code before the files were rewritten.

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

type PageRow = { name: string; file?: string; html?: string; base?: string; info: { title: string; text: string; links: string[]; metaRefresh?: string }; parked: { signature: string } | null; nf: boolean; epi: string | null };
const PAGES: PageRow[] = [{"name":"vine","file":"vine.html","info":{"title":"Vine","text":"Dear Vine Community - thank you for all the inspiration, laughs, and loops. We have now placed Vine in an archived state. For more information, click here. Help Terms Privacy Attribution Did it for the Vine. © 2018 Twitter, Inc.","links":["https://help.twitter.com/en/using-twitter/vine-faqs","https://help.twitter.com/en/using-twitter/vine-faqs","/terms","/privacy","/attribution"]},"parked":null,"nf":false,"epi":"We have now placed Vine in an archived state."},{"name":"farewell","file":"mirror/farewell.html","info":{"title":"Goodbye","text":"Thank you We have now placed this service in an archived state. After many years we decided to stop running it, and the loops and posts will stay up for a while longer before we turn off the servers. Thank you to everyone who watched, shared and made something here.","links":[]},"parked":null,"nf":false,"epi":"Thank you We have now placed this service in an archived state."},{"name":"404","html":"<html><head><title>404 Not Found</title></head><body><h1>Not Found</h1><p>The requested URL was not found on this server.</p></body></html>","info":{"title":"404 Not Found","text":"Not Found The requested URL was not found on this server.","links":[]},"parked":null,"nf":true,"epi":null},{"name":"oops-title","html":"<title>Oops! Something went wrong</title><p>Please try again.</p>","info":{"title":"Oops! Something went wrong","text":"Please try again.","links":[]},"parked":null,"nf":true,"epi":null},{"name":"for-sale","html":"<html><head><title>example.org</title></head><body><h1>This domain is for sale</h1><a href=\"https://www.sedo.com/search/details/?domain=example.org\">Buy this domain</a></body></html>","info":{"title":"example.org","text":"This domain is for sale Buy this domain","links":["https://www.sedo.com/search/details/?domain=example.org"]},"parked":{"signature":"for-sale-banner"},"nf":false,"epi":null},{"name":"godaddy-parked","html":"<body>Domain is parked with GoDaddy. Related searches <b>x</b> Sponsored Listings</body>","info":{"title":"","text":"Domain is parked with GoDaddy. Related searches x Sponsored Listings","links":[]},"parked":{"signature":"godaddy-parked"},"nf":false,"epi":null},{"name":"app-shell","html":"<html><head><title>App</title><script>window.__x=1</script></head><body><div id=\"root\"></div><noscript>You need to enable JavaScript to run this app.</noscript></body></html>","info":{"title":"App","text":"","links":[]},"parked":null,"nf":false,"epi":null},{"name":"meta-refresh","html":"<head><meta http-equiv=\"Refresh\" content=\"0; URL='https://new.example/page'\"><title>Moved</title></head>","info":{"title":"Moved","text":"","links":[],"metaRefresh":"https://new.example/page"},"parked":null,"nf":false,"epi":null},{"name":"base-href","html":"<base href=\"/docs/\"><a href=\"a.html\">a</a><a href=\" ../b \">b</a><a href=\"http://[bad\">c</a>","base":"https://site.example/x/y","info":{"title":"","text":"a b c","links":["https://site.example/docs/a.html","https://site.example/b"]},"parked":null,"nf":false,"epi":null},{"name":"entities","html":"<p>Tom &amp; Jerry &lt;3 &#x41; &nbsp;done</p><title>A &amp; B</title>","info":{"title":"A & B","text":"Tom & Jerry < 3 A done","links":[]},"parked":null,"nf":false,"epi":null},{"name":"skipped","html":"<p>keep</p><script>var a='<p>no</p>';</script><style>p{}</style><svg><text>svg</text></svg><template>tpl</template><noscript>ns</noscript><p>end</p>","info":{"title":"","text":"keep end","links":[]},"parked":null,"nf":false,"epi":null},{"name":"empty","html":"","info":{"title":"","text":"","links":[]},"parked":null,"nf":false,"epi":null},{"name":"unclosed","html":"<div><p>one<p>two<a href=x>link<title>late title","info":{"title":"late title","text":"one two link","links":["x"]},"parked":null,"nf":false,"epi":null},{"name":"upper","html":"<HTML><HEAD><TITLE>  Loud \n Title </TITLE></HEAD><BODY><A HREF=\"HTTP://X.EXAMPLE/Q\">q</A></BODY></HTML>","info":{"title":"Loud Title","text":"q","links":["HTTP://X.EXAMPLE/Q"]},"parked":null,"nf":false,"epi":null},{"name":"no-longer","html":"<title>Gone</title><p>This page has been removed. We have sunset the product. Thanks for all the fish.</p>","info":{"title":"Gone","text":"This page has been removed. We have sunset the product. Thanks for all the fish.","links":[]},"parked":null,"nf":true,"epi":"We have sunset the product."},{"name":"long-article","html":"<title>Postmortem</title><p>The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. </p>","info":{"title":"Postmortem","text":"The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part. The service has shut down in part.","links":[]},"parked":null,"nf":false,"epi":null}];

const EVIDENCE: Array<{ name: string; ev: Evidence; v: { cls: string; confidence: number; reasons: string[] } }> = [{"name":"sealed","ev":{"error":{"kind":"ssrf","message":"private address"}},"v":{"cls":"sealed","confidence":1,"reasons":["Refused to fetch: private address"]}},{"name":"archive","ev":{"archived":true,"status":200},"v":{"cls":"living","confidence":0.9,"reasons":["Already points at an archived copy, which is frozen in time. Nothing to resurrect."]}},{"name":"parked","ev":{"status":200,"parked":{"signature":"for-sale-banner"}},"v":{"cls":"zombie","confidence":0.9,"reasons":["Parked / for-sale page signature (for-sale-banner). Someone else controls this domain now — do not send readers there."]}},{"name":"rereg","ev":{"status":200,"rdap":{"status":"found","registered":"2020-01-01T00:00:00Z"},"citeDate":"2015-06-01"},"v":{"cls":"zombie","confidence":0.8,"reasons":["Domain registered 2020-01-01, after the link was cited (2015-06-01). It was likely dropped and re-registered by a new owner."]}},{"name":"nxdomain-rdap","ev":{"error":{"kind":"dns","code":"ENOTFOUND","message":"x"},"rdap":{"status":"not_found"}},"v":{"cls":"tombstone","confidence":0.97,"reasons":["The domain no longer resolves and is not registered (RDAP 404). Anyone could buy it — a takeover risk if left linked."]}},{"name":"dns-again","ev":{"error":{"kind":"dns","code":"EAI_AGAIN","message":"x"}},"v":{"cls":"restless","confidence":0.3,"reasons":["Could not confirm: dns (EAI_AGAIN). It may be down temporarily or blocking bots."]}},{"name":"410","ev":{"status":410},"v":{"cls":"tombstone","confidence":0.99,"reasons":["HTTP 410 Gone."]}},{"name":"429","ev":{"status":429},"v":{"cls":"restless","confidence":0.3,"reasons":["HTTP 429: the site is rate-limiting link checkers right now (we backed off and retried). Unconfirmed, not dead; re-scan later."]}},{"name":"teapot","ev":{"status":418},"v":{"cls":"restless","confidence":0.4,"reasons":["HTTP 418: unusual client error; needs a human look."]}},{"name":"3xx","ev":{"status":302},"v":{"cls":"restless","confidence":0.3,"reasons":["HTTP 302 without a usable redirect."]}},{"name":"match","ev":{"status":200,"drift":{"similarity":0.93,"snapshotTimestamp":"20120601000000"}},"v":{"cls":"living","confidence":0.98,"reasons":["Live, and 93% similar to the snapshot from when it was cited."]}},{"name":"drifted","ev":{"status":200,"drift":{"similarity":0.1,"snapshotTimestamp":"20120601000000"}},"v":{"cls":"drifted","confidence":0.86,"reasons":["Live, but only 10% similar to the snapshot from 2012-06-01, near when it was cited. The page may no longer say what you cited."]}},{"name":"soft-probe","ev":{"status":200,"title":"Home","softProbe":{"status":200,"similarity":0.97,"lengthRatio":0.99,"titleMatch":true,"liveTextLength":2000}},"v":{"cls":"ghost","confidence":0.8,"reasons":["Looks the same as a made-up URL on the same site (97% similar, same title), so the server answers 200 for pages that don't exist."]}},{"name":"app-shell","ev":{"status":200,"softProbe":{"status":200,"similarity":0.99,"lengthRatio":1,"titleMatch":true,"liveTextLength":20}},"v":{"cls":"restless","confidence":0.35,"reasons":["Every URL on this site returns the same nearly-empty page (likely a JavaScript app shell), so we can't tell from the server whether this page still exists."]}},{"name":"not-found-text","ev":{"status":200,"title":"Page not found","notFoundText":true},"v":{"cls":"ghost","confidence":0.75,"reasons":["Returns 200 but the page says it is missing (\"Page not found\")."]}},{"name":"to-root","ev":{"status":200,"redirectedToRoot":true,"redirectCount":1},"v":{"cls":"ghost","confidence":0.65,"reasons":["A deep link now redirects to the site's home page."]}},{"name":"moved-off","ev":{"status":200,"redirectCount":2,"finalUrl":"https://blog.example/post","movedOffsite":{"host":"blog.example"}},"v":{"cls":"drifted","confidence":0.6,"reasons":["Now forwards to a different site (blog.example: https://blog.example/post). Whatever you cited no longer lives at this address.","HTTP 200 after 2 redirects."]}},{"name":"epitaph","ev":{"status":200,"epitaph":"We have now placed the service in an archived state."},"v":{"cls":"ghost","confidence":0.85,"reasons":["Returns 200, but the page is an epitaph: \"We have now placed the service in an archived state.\""]}},{"name":"epitaph-long","ev":{"status":200,"epitaph":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx archived state"},"v":{"cls":"ghost","confidence":0.85,"reasons":["Returns 200, but the page is an epitaph: \"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…\""]}},{"name":"epitaph-match","ev":{"status":200,"epitaph":"The service has ended.","drift":{"similarity":0.85,"snapshotTimestamp":"20120601000000"}},"v":{"cls":"living","confidence":0.96,"reasons":["Live, and 85% similar to the snapshot from when it was cited."]}},{"name":"epitaph-shell","ev":{"status":200,"epitaph":"The service has ended.","softProbe":{"status":200,"similarity":0.99,"lengthRatio":1,"titleMatch":true,"liveTextLength":20}},"v":{"cls":"ghost","confidence":0.85,"reasons":["Returns 200, but the page is an epitaph: \"The service has ended.\""]}},{"name":"epitaph-archive","ev":{"archived":true,"status":200,"epitaph":"The service has ended."},"v":{"cls":"living","confidence":0.9,"reasons":["Already points at an archived copy, which is frozen in time. Nothing to resurrect."]}},{"name":"ok","ev":{"status":200,"redirectCount":1},"v":{"cls":"living","confidence":0.8,"reasons":["HTTP 200 after 1 redirect."]}},{"name":"ok-drift","ev":{"status":200,"drift":{"similarity":0.5,"snapshotTimestamp":"20120601000000"}},"v":{"cls":"living","confidence":0.7,"reasons":["HTTP 200.","50% similar to the snapshot from when it was cited (some change, not enough to call it drifted)."]}}];

type ParkedIn = { html?: string; finalUrl?: string; redirectUrls?: string[]; htmlRepeat?: [string, number, string] };
const PARKED_URLS: Array<{ in: ParkedIn; out: { signature: string } | null }> = [{"in":{"finalUrl":"https://www.sedoparking.com/x"},"out":{"signature":"redirects to parking host sedoparking.com"}},{"in":{"finalUrl":"https://a.dan.com/buy"},"out":{"signature":"redirects to parking host dan.com"}},{"in":{"finalUrl":"https://porkbun.com/parked/x"},"out":{"signature":"redirects to parking host porkbun.com"}},{"in":{"finalUrl":"https://porkbun.com/other"},"out":null},{"in":{"finalUrl":"not a url","redirectUrls":["https://x.hugedomains.com/"]},"out":{"signature":"redirects to parking host hugedomains.com"}},{"in":{"finalUrl":"https://example.org/"},"out":null},{"in":{},"out":null},{"in":{"html":"<p>The domain foo.example is for sale</p>"},"out":{"signature":"domain-for-sale"}},{"in":{"html":"afternic"},"out":{"signature":"afternic"}},{"in":{"htmlRepeat":["x",300000,"buy this domain"]},"out":null}];

const NF: Array<[string, string, boolean]> = [["404","",true],["Not Found","",true],["Welcome","404 error",true],["Welcome","xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx404",false],["Home","This page has been deleted",true],["Oops","",true],["","Page does not exist",true],["Blog 2014","hello",false],["Nothing was found","",true],["Product 410","",true]];
const ROOT: Array<[string, string | null, boolean]> = [["https://a.example/x","https://a.example/",true],["https://a.example/","https://a.example/",false],["https://www.a.example/x","https://a.example/",true],["https://a.example/x","https://b.example/",false],["https://a.example/?q=1","https://a.example",true],["https://a.example/x",null,false],["nope","https://a.example/",false],["https://a.example/x","https://a.example/?z",false]];
const MOVED: Array<[string, string | null, { host: string } | null]> = [["http://twitter.com/jack","https://x.com/jack",null],["https://plus.example/","https://blog.example/post",{"host":"blog.example"}],["http://a.example/x","https://www.a.example/x/",null],["https://a.example/x","https://b.example/y",{"host":"b.example"}],["https://a.example/X","https://b.example/x",null],["https://a.example/x",null,null],["bad","https://b.example/",null]];
const COS: Array<[string, string, number, string[]]> = [["","",1,[]],["hello world","",0,["hello","world"]],["hello world hello","hello world",0.9486832980505138,["hello","world","hello"]],["alpha beta gamma","delta epsilon",0,["alpha","beta","gamma"]],["Ünïcode wörds here","ünïcode wörds there",0.6666666666666667,["ünïcode","wörds","here"]],["a b","a b",1,[]]];
const LEN: Array<[number, number, number]> = [[0,0,1],[0,5,0],[3,6,0.5],[10,10,1]];
const FMT: Array<[string, string]> = [["20120601000000","2012-06-01"],["2012","2012"],["abc","abc"],["",""]];

const html = (p: PageRow) => (p.file ? fx(p.file) : (p.html as string));
const anyText = fc.oneof(fc.string(), fc.string({ unit: "binary", maxLength: 80 }), fc.string({ unit: "grapheme" }));
const tagSoup = fc.array(fc.constantFrom("<div>", "</div>", "<p>", "<a href=\"/x\">", "</a>", "<title>", "</title>", "<script>", "</script>", "<style>", "text ", "&amp;", "&#", "<", ">", "<!--", "-->", "<base href=\"/b/\">", "<meta http-equiv=refresh content=\"0;url=/z\">"), { maxLength: 40 }).map((a) => a.join(""));

describe("recorded tables", () => {
  it("have at least 12 rows where the spec asks for them", () => {
    expect(PAGES.length).toBeGreaterThanOrEqual(12);
    expect(EVIDENCE.length).toBeGreaterThanOrEqual(12);
    expect(PARKED_URLS.length).toBeGreaterThanOrEqual(8);
    expect(NF.length).toBeGreaterThanOrEqual(8);
    expect(PAGES.some((p) => p.file === "vine.html")).toBe(true);
  });
  it("parseHtml returns the recorded title, text, links and meta refresh", () => {
    for (const p of PAGES) expect(parseHtml(html(p), p.base), p.name).toEqual({ ...p.info, ...(p.info.metaRefresh === undefined ? { metaRefresh: undefined } : {}) });
  });
  it("soft-404, parked and epitaph signals agree with the recording on each page", () => {
    for (const p of PAGES) {
      const info = parseHtml(html(p), p.base);
      expect(detectParked({ html: html(p) }), p.name).toEqual(p.parked);
      expect(looksLikeNotFound(info.title, info.text), p.name).toBe(p.nf);
      expect(detectEpitaph(info.title, info.text), p.name).toBe(p.epi);
    }
  });
  it("classify returns the recorded verdict for each evidence row", () => {
    for (const e of EVIDENCE) expect(classify(e.ev), e.name).toEqual(e.v);
  });
  it("detectParked on addresses and long input", () => {
    for (const row of PARKED_URLS) {
      const i = row.in;
      const arg = i.htmlRepeat ? { html: i.htmlRepeat[0].repeat(i.htmlRepeat[1]) + i.htmlRepeat[2] } : i;
      expect(detectParked(arg)).toEqual(row.out);
    }
  });
  it("looksLikeNotFound, redirectedToRoot, movedOffsite, similarity, length ratio, fmtTs", () => {
    for (const [t, x, o] of NF) expect(looksLikeNotFound(t, x)).toBe(o);
    for (const [a, b, o] of ROOT) expect(redirectedToRoot(a, b ?? undefined)).toBe(o);
    for (const [a, b, o] of MOVED) expect(movedOffsite(a, b ?? undefined)).toEqual(o);
    for (const [a, b, s, tok] of COS) {
      expect(cosineSimilarity(a, b)).toBeCloseTo(s, 12);
      expect(tokenize(a)).toEqual(tok);
    }
    for (const [a, b, o] of LEN) expect(lengthRatio(a, b)).toBe(o);
    for (const [s, o] of FMT) expect(fmtTs(s)).toBe(o);
  });
});

describe("constants", () => {
  it("keeps the class list, thresholds, caps and phrase list", () => {
    expect([...LINK_CLASSES]).toEqual(["living", "tombstone", "ghost", "drifted", "zombie", "restless", "sealed"]);
    expect([...DEAD_CLASSES].sort()).toEqual(["ghost", "tombstone"]);
    expect([...NEEDS_RESURRECTION].sort()).toEqual(["drifted", "ghost", "tombstone", "zombie"]);
    expect(THRESHOLDS).toEqual({ contentMatch: 0.8, drift: 0.35, softProbe: 0.9, softProbeLength: 0.8, softProbeMinText: 400 });
    expect([EPITAPH_MAX_TEXT, EPITAPH_MAX_SENTENCE]).toEqual([1200, 300]);
    expect(EPITAPH_PHRASES.map((p) => p.id)).toEqual(["archived-state", "shut-down", "discontinued", "out-of-service", "sunset", "service-ended", "closed"]);
    expect(PARKED_PATTERNS.length).toBe(15);
    expect(PARKING_HOSTS.length).toBe(18);
  });
});

describe("classify properties", () => {
  const err = fc.record({ kind: fc.constantFrom("dns", "timeout", "tls", "ssrf", "network", "http", "redirect", "size") as fc.Arbitrary<never>, code: fc.option(fc.constantFrom("ENOTFOUND", "ENODATA", "EAI_AGAIN", "ECONNRESET"), { nil: undefined }), message: fc.string({ maxLength: 20 }) });
  const evidence: fc.Arbitrary<Evidence> = fc.record(
    {
      archived: fc.boolean(),
      status: fc.constantFrom(0, 200, 204, 301, 302, 401, 403, 404, 410, 418, 429, 500, 503, 999),
      error: err,
      finalUrl: fc.constantFrom("https://a.example/x", "https://b.example/"),
      redirectCount: fc.integer({ min: 0, max: 5 }),
      title: fc.string({ maxLength: 120 }),
      notFoundText: fc.boolean(),
      redirectedToRoot: fc.boolean(),
      movedOffsite: fc.record({ host: fc.constantFrom("b.example", "c.example") }),
      softProbe: fc.record({ status: fc.constantFrom(200, 404), similarity: fc.double({ min: 0, max: 1, noNaN: true }), lengthRatio: fc.double({ min: 0, max: 1, noNaN: true }), titleMatch: fc.boolean(), liveTextLength: fc.option(fc.integer({ min: 0, max: 3000 }), { nil: undefined }) }),
      parked: fc.record({ signature: fc.constantFrom("for-sale-banner", "afternic") }),
      rdap: fc.record({ status: fc.constantFrom("found", "not_found", "unknown") as fc.Arbitrary<"found">, registered: fc.option(fc.constantFrom("2010-01-01", "2024-05-05T00:00:00Z", "garbage"), { nil: undefined }) }),
      citeDate: fc.constantFrom("2012-06-01", "2020-01-01", "nope"),
      drift: fc.record({ similarity: fc.double({ min: 0, max: 1, noNaN: true }), snapshotTimestamp: fc.constantFrom("20120601000000", "2012", "x") }),
    },
    { requiredKeys: [] },
  );
  it("equals the frozen oracle when no epitaph is set", () => {
    fc.assert(fc.property(evidence, (ev) => { expect(classify(ev)).toEqual(oracle(ev)); }), { numRuns: 400 });
  });
  it("always returns a known class, a confidence in 0..1 and a reason", () => {
    fc.assert(
      fc.property(evidence, fc.option(fc.string({ maxLength: 400 }), { nil: undefined }), (ev, epitaph) => {
        const v = classify({ ...ev, epitaph });
        expect(LINK_CLASSES).toContain(v.cls);
        expect(v.confidence).toBeGreaterThanOrEqual(0);
        expect(v.confidence).toBeLessThanOrEqual(1);
        expect(v.reasons.length).toBeGreaterThan(0);
      }),
      { numRuns: 300 },
    );
  });
  it("a 2xx with an epitaph is a ghost at 0.85 unless it is an archive, parked, a drift match or an error", () => {
    const base: Evidence = { status: 200, epitaph: "The service has ended." };
    expect(classify(base)).toMatchObject({ cls: "ghost", confidence: 0.85 });
    expect(classify({ ...base, archived: true }).cls).toBe("living");
    expect(classify({ ...base, drift: { similarity: 0.8, snapshotTimestamp: "20120601000000" } }).cls).toBe("living");
    expect(classify({ ...base, drift: { similarity: 0.79, snapshotTimestamp: "20120601000000" } }).cls).toBe("ghost");
    expect(classify({ ...base, parked: { signature: "x" } }).cls).toBe("zombie");
    expect(classify({ ...base, status: 404 }).cls).toBe("tombstone");
    expect(classify({ ...base, softProbe: { status: 200, similarity: 1, lengthRatio: 1, titleMatch: true, liveTextLength: 10 } }).cls).toBe("ghost");
  });
  it("the epitaph quotation in the reason is cut at 160 characters with an ellipsis", () => {
    const long = classify({ status: 200, epitaph: "a".repeat(250) });
    expect(long.reasons[0]).toContain("a".repeat(160) + "…");
    expect(long.reasons[0]).not.toContain("a".repeat(161));
    expect(classify({ status: 200, epitaph: "b".repeat(160) }).reasons[0]).not.toContain("…");
  });
  it("a 404 or a dead resolver is never improved by a matching drift score", () => {
    fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (similarity) => { expect(classify({ status: 404, drift: { similarity, snapshotTimestamp: "20120601000000" } }).cls).toBe("tombstone"); }));
  });
  it("never labels a 2xx with a matching snapshot as dead", () => {
    fc.assert(
      fc.property(fc.double({ min: THRESHOLDS.contentMatch, max: 1, noNaN: true }), fc.boolean(), (similarity, notFoundText) => {
        const v = classify({ status: 200, notFoundText, redirectedToRoot: notFoundText, drift: { similarity, snapshotTimestamp: "20120601000000" } });
        expect(v.cls).toBe("living");
      }),
    );
  });
  it("fmtTs never throws and keeps non-dates as they are", () => {
    fc.assert(fc.property(anyText, (s) => { const o = fmtTs(s); expect(typeof o).toBe("string"); if (!/^\d{8}/.test(s)) expect(o).toBe(s); }));
  });
});

describe("detectEpitaph properties", () => {
  const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
  it("never throws and returns at most 300 characters plus an ellipsis", () => {
    fc.assert(fc.property(anyText, anyText, (t, x) => { const o = detectEpitaph(t, x); if (o !== null) expect(o.length).toBeLessThanOrEqual(EPITAPH_MAX_SENTENCE + 1); }));
  });
  it("returns a collapsed substring of the text, or of the title when the text has none", () => {
    const phrase = fc.constantFrom("has shut down", "has been discontinued", "no longer in service", "we've sunset", "service has ended", "permanently closed", "archived state");
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), phrase, fc.string({ maxLength: 60 }), (a, p, b) => {
        const text = `${a.replace(/[.!?]/g, "")} ${p} ${b.replace(/[.!?]/g, "")}`;
        const o = detectEpitaph("", text);
        expect(o).not.toBeNull();
        expect(collapse(text)).toContain((o as string).replace(/…$/, ""));
      }),
    );
  });
  it("is null for any text of 1,200 characters or more", () => {
    fc.assert(fc.property(fc.string({ maxLength: 40 }), (pad) => { expect(detectEpitaph("service has ended", "The service has ended. " + pad + "x".repeat(EPITAPH_MAX_TEXT))).toBeNull(); }));
    expect(detectEpitaph("", "x ".repeat(599) + "archived state")).toBeNull();
  });
  it("looks at the text before the title", () => {
    expect(detectEpitaph("The service has ended.", "Welcome home.")).toBe("The service has ended.");
    expect(detectEpitaph("It has been discontinued.", "The shop is permanently closed.")).toBe("The shop is permanently closed.");
  });
  it("finds each of the seven phrases and no others", () => {
    for (const s of ["We are in an archived state.", "The forum has shut down.", "It has been shut down.", "This product has been discontinued.", "The line is no longer in service.", "We've sunset the app.", "We have sunset it.", "The service has ended.", "The shop is permanently closed."]) expect(detectEpitaph("", s), s).toBe(s);
    for (const s of ["Archived.", "We may shut down the server for upgrades.", "The service will end soon.", "Closed for lunch."]) expect(detectEpitaph("", s), s).toBeNull();
  });
  it("cuts a long sentence at 300 characters", () => {
    const o = detectEpitaph("", "a ".repeat(160) + "has shut down");
    expect(o).not.toBeNull();
    expect((o as string).endsWith("…")).toBe(true);
    expect((o as string).length).toBe(EPITAPH_MAX_SENTENCE + 1);
  });
});

describe("parseHtml properties", () => {
  it("never throws and returns strings with collapsed whitespace", () => {
    fc.assert(
      fc.property(fc.oneof(anyText, tagSoup), fc.option(fc.constantFrom("https://x.example/a/b", "nope"), { nil: undefined }), (s, base) => {
        const r = parseHtml(s, base);
        expect(typeof r.title).toBe("string");
        expect(r.text).toBe(r.text.replace(/\s+/g, " ").trim());
        expect(r.title).toBe(r.title.replace(/\s+/g, " ").trim());
        expect(Array.isArray(r.links)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
  it("resolved links are absolute when a base is given", () => {
    fc.assert(fc.property(fc.array(fc.constantFrom("a", "b/c", "../d", "/e", "?q=1", "https://z.example/"), { maxLength: 6 }), (hs) => {
      const r = parseHtml(hs.map((h) => `<a href="${h}">x</a>`).join(""), "https://x.example/p/q");
      expect(r.links.length).toBe(hs.length);
      for (const l of r.links) expect(() => new URL(l)).not.toThrow();
    }));
  });
  it("tokenize keeps words of three letters or more and caps at 20,000", () => {
    fc.assert(fc.property(anyText, (s) => { for (const t of tokenize(s)) expect(t.length).toBeGreaterThanOrEqual(1); expect(tokenize(s).length).toBeLessThanOrEqual(20_000); }));
    expect(tokenize("ab abc ABCD 12 123").sort()).toEqual(["123", "abc", "abcd"]);
    expect(tokenize("abc ".repeat(25_000)).length).toBe(20_000);
  });
  it("cosineSimilarity stays in 0..1, is symmetric and is 1 for equal text", () => {
    fc.assert(fc.property(anyText, anyText, (a, b) => {
      const s = cosineSimilarity(a, b);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
      expect(cosineSimilarity(b, a)).toBeCloseTo(s, 9);
    }));
    fc.assert(fc.property(anyText, (a) => { expect(cosineSimilarity(a, a)).toBeCloseTo(1, 9); }));
  });
  it("lengthRatio stays in 0..1 and is symmetric", () => {
    fc.assert(fc.property(fc.nat(5000), fc.nat(5000), (a, b) => { const r = lengthRatio(a, b); expect(r).toBeGreaterThanOrEqual(0); expect(r).toBeLessThanOrEqual(1); expect(lengthRatio(b, a)).toBe(r); }));
  });
});

describe("hostile input stays fast (under 1,000 ms)", () => {
  const SIZE = 512 * 1024;
  const timed = (f: () => unknown) => { const t = Date.now(); f(); return Date.now() - t; };
  it("parseHtml on 512 KB of nested tags", () => {
    expect(timed(() => parseHtml("<div>".repeat(Math.floor(SIZE / 5))))).toBeLessThan(1000);
    expect(timed(() => parseHtml("<a href=x><b>".repeat(Math.floor(SIZE / 13))))).toBeLessThan(1000);
  });
  it("parseHtml on 512 KB of one repeated character", () => {
    for (const c of ["a", "<", " ", "&", "\n"]) expect(timed(() => parseHtml(c.repeat(SIZE)))).toBeLessThan(1000);
  });
  it("the page signals on 512 KB of one repeated character or phrase piece", () => {
    for (const c of ["a", " ", "the domain a.", "related searches ", "dan.com ", "parked "]) {
      const s = c.repeat(Math.ceil(SIZE / c.length));
      expect(timed(() => detectParked({ html: s }))).toBeLessThan(1000);
      expect(timed(() => looksLikeNotFound(s, s))).toBeLessThan(1000);
      expect(timed(() => detectEpitaph(s, s))).toBeLessThan(1000);
    }
  });
  it("cosineSimilarity on large text", () => {
    const s = "word ".repeat(100_000);
    expect(timed(() => cosineSimilarity(s, s))).toBeLessThan(1000);
  });
});

describe("signal properties", () => {
  it("detectParked, looksLikeNotFound, redirectedToRoot and movedOffsite never throw", () => {
    fc.assert(fc.property(anyText, anyText, fc.array(anyText, { maxLength: 3 }), (a, b, urls) => {
      detectParked({ html: a, finalUrl: b, redirectUrls: urls });
      looksLikeNotFound(a, b);
      redirectedToRoot(a, b);
      movedOffsite(a, b);
      redirectedToRoot(a, undefined);
      movedOffsite(a, undefined);
    }));
  });
  it("a same-host or same-path move is never off-site", () => {
    fc.assert(fc.property(fc.constantFrom("a.example", "b.example"), fc.constantFrom("/x", "/y/", "/"), (host, path) => {
      expect(movedOffsite(`https://${host}${path}`, `http://www.${host}${path}`)).toBeNull();
      expect(movedOffsite(`https://a.example${path}`, `https://b.example${path}`)).toBeNull();
    }));
  });
  it("a deep link sent to the site root is flagged, the root itself is not", () => {
    fc.assert(fc.property(fc.constantFrom("a.example", "www.a.example"), fc.constantFrom("/x", "/x/y", "/x/"), (host, path) => {
      expect(redirectedToRoot(`https://${host}${path}`, "https://a.example/")).toBe(true);
      expect(redirectedToRoot(`https://${host}/`, "https://a.example/")).toBe(false);
    }));
  });
});

describe("lib/classify names no host that a test owns", () => {
  it("has no mention of the retired services in any file", () => {
    const dir = new URL("../lib/classify/", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    expect(files.sort()).toEqual(["classify.ts", "html.ts", "signals.ts"]);
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), "utf8").toLowerCase();
      for (const h of ["vine", "plus.google", "geocities", "del.icio.us", "wikipedia"]) expect(src, `${f} names ${h}`).not.toContain(h);
    }
  });
});
