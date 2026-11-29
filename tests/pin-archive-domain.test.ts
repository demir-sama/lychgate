import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { __clearArchiveCaches, fetchSnapshotHtml, findSnapshot, fromWaybackTimestamp, parseCdx, pickSnapshot, toWaybackTimestamp } from "@/lib/archive/wayback";
import type { Snapshot } from "@/lib/archive/wayback";
import { __clearDohCache, confirmViaDoh, parseDohAnswer } from "@/lib/domain/doh";
import { lookupRdap, parseRdapRegistration, registrableDomain, serverForTld } from "@/lib/domain/rdap";
import { mockResolver, mockTransport } from "./helpers";

// core-rebuild task 4 pin test for lib/archive/wayback.ts, lib/domain/rdap.ts, lib/domain/doh.ts.
// Every characterisation table below (PICKS, CDX, TS, FROM, DOHP, REGS, TLDS, DOMS, DOH, RDAP, FIND, HTML)
// was recorded from the OLD code on 29 Nov 2026 with a throwaway script (not committed), then pasted.
// Three properties marked "R9.2 (required of the new code...)" fail on the old code, which throws on a malformed
// CDX header or bootstrap entry; R9.2 requires the new code to return "no snapshot" or null instead. Everything else is green on the old code.
// Engine-specific JSON.parse messages are normalised (see norm) so the table does not depend on the Node version.

type Resp = { status: number; body: string };
type Call = { url: string; method: string };
const R = (r: Resp) => new Response(r.status === 204 ? null : r.body, { status: r.status });
const snap = (timestamp: string, status = "200"): Snapshot => ({ timestamp, status, original: "https://example.com/a", url: "" });
const norm = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "string" && /JSON|Cannot read|is not valid/.test(x) ? "<engine message>" : x)));
const normMsg = (s: string) => (s.split("; ").map((p) => (/JSON|Cannot read|is not valid|Unexpected|Expected|Unterminated/.test(p) ? "<engine message>" : p)).join("; "));
const normResult = (v: Record<string, unknown>) => {
  const o = { ...v };
  for (const k of ["error", "note"]) if (typeof o[k] === "string") o[k] = normMsg(o[k] as string);
  return o;
};
const BOOT = { services: [[["com", "net"], ["https://rdap.registry.test/com/"]], [["org"], ["http://rdap.org.test/", "https://rdap.org.test"]]] };
const CDXH = ["timestamp", "statuscode", "original"];
const ALLOWED_HOSTS = new Set(["web.archive.org", "archive.org", "dns.google", "data.iana.org", "rdap.registry.test", "rdap.org.test"]);
const deps = (transport: ReturnType<typeof mockTransport>) => ({ transport, resolver: mockResolver() });
const stamp = fc.date({ min: new Date("1996-01-01T00:00:00Z"), max: new Date("2030-12-31T23:59:59Z"), noInvalidDate: true }).map((d) => toWaybackTimestamp(d));
const anyJson = fc.oneof(fc.jsonValue(), fc.string(), fc.string({ unit: "binary", maxLength: 80 }));
const urlsAreSafe = (calls: Call[]) => calls.every((c) => { const u = new URL(c.url); return u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname); });


// --- recorded tables (old code, 29 Nov 2026) ---

const PICKS: any[] = [
 {
  "name": "empty list, cite",
  "snaps": [],
  "cite": "2012-06-01",
  "expected": null
 },
 {
  "name": "empty list, no cite",
  "snaps": [],
  "cite": null,
  "expected": null
 },
 {
  "name": "one before cite",
  "snaps": [
   [
    "20100101000000",
    "200"
   ]
  ],
  "cite": "2012-06-01",
  "expected": "20100101000000"
 },
 {
  "name": "one after cite",
  "snaps": [
   [
    "20150101000000",
    "200"
   ]
  ],
  "cite": "2012-06-01",
  "expected": null
 },
 {
  "name": "latest before cite of three",
  "snaps": [
   [
    "20090101000000",
    "200"
   ],
   [
    "20110101000000",
    "200"
   ],
   [
    "20130101000000",
    "200"
   ]
  ],
  "cite": "2012-06-01",
  "expected": "20110101000000"
 },
 {
  "name": "exact second of cite",
  "snaps": [
   [
    "20120601000000",
    "200"
   ],
   [
    "20120601000001",
    "200"
   ]
  ],
  "cite": "2012-06-01",
  "expected": "20120601000000"
 },
 {
  "name": "cite day: noon cite keeps midnight capture",
  "snaps": [
   [
    "20120601000000",
    "200"
   ]
  ],
  "cite": "2012-06-01T12:00:00Z",
  "expected": "20120601000000"
 },
 {
  "name": "redirect and error ignored",
  "snaps": [
   [
    "20110101000000",
    "301"
   ],
   [
    "20111201000000",
    "404"
   ],
   [
    "20100101000000",
    "200"
   ]
  ],
  "cite": "2012-06-01",
  "expected": "20100101000000"
 },
 {
  "name": "no cite takes the latest 200",
  "snaps": [
   [
    "20090101000000",
    "200"
   ],
   [
    "20210101000000",
    "200"
   ],
   [
    "20230101000000",
    "404"
   ]
  ],
  "cite": null,
  "expected": "20210101000000"
 },
 {
  "name": "short timestamp ignored",
  "snaps": [
   [
    "2012",
    "200"
   ],
   [
    "20110101000000",
    "200"
   ]
  ],
  "cite": "2012-06-01",
  "expected": "20110101000000"
 },
 {
  "name": "unordered input",
  "snaps": [
   [
    "20130101000000",
    "200"
   ],
   [
    "20080101000000",
    "200"
   ],
   [
    "20111111111111",
    "200"
   ]
  ],
  "cite": "2012-06-01",
  "expected": "20111111111111"
 },
 {
  "name": "only non-200",
  "snaps": [
   [
    "20110101000000",
    "302"
   ]
  ],
  "cite": null,
  "expected": null
 },
 {
  "name": "cite far in the past",
  "snaps": [
   [
    "20110101000000",
    "200"
   ]
  ],
  "cite": "1999-12-31",
  "expected": null
 }
];

const CDX: any[] = [
 {
  "name": "null",
  "input": null,
  "expected": []
 },
 {
  "name": "empty array",
  "input": [],
  "expected": []
 },
 {
  "name": "header only",
  "input": [
   [
    "timestamp",
    "statuscode",
    "original"
   ]
  ],
  "expected": []
 },
 {
  "name": "two rows",
  "input": [
   [
    "timestamp",
    "statuscode",
    "original"
   ],
   [
    "20120101000000",
    "200",
    "https://example.com/a"
   ],
   [
    "20130101000000",
    "200",
    "https://example.com/a"
   ]
  ],
  "expected": [
   {
    "timestamp": "20120101000000",
    "status": "200",
    "original": "https://example.com/a",
    "url": "https://web.archive.org/web/20120101000000/https://example.com/a"
   },
   {
    "timestamp": "20130101000000",
    "status": "200",
    "original": "https://example.com/a",
    "url": "https://web.archive.org/web/20130101000000/https://example.com/a"
   }
  ]
 },
 {
  "name": "no status column",
  "input": [
   [
    "timestamp",
    "original"
   ],
   [
    "20120101000000",
    "https://example.com/a"
   ]
  ],
  "expected": [
   {
    "timestamp": "20120101000000",
    "status": "200",
    "original": "https://example.com/a",
    "url": "https://web.archive.org/web/20120101000000/https://example.com/a"
   }
  ]
 },
 {
  "name": "no timestamp column",
  "input": [
   [
    "original"
   ],
   [
    "https://example.com/a"
   ]
  ],
  "expected": []
 },
 {
  "name": "no original column",
  "input": [
   [
    "timestamp",
    "statuscode"
   ],
   [
    "20120101000000",
    "200"
   ]
  ],
  "expected": []
 },
 {
  "name": "non-string timestamp",
  "input": [
   [
    "timestamp",
    "statuscode",
    "original"
   ],
   [
    20120101000000,
    "200",
    "https://example.com/a"
   ]
  ],
  "expected": []
 },
 {
  "name": "row not an array",
  "input": [
   [
    "timestamp",
    "statuscode",
    "original"
   ],
   "junk",
   [
    "20120101000000",
    "200",
    "https://example.com/a"
   ]
  ],
  "expected": [
   {
    "timestamp": "20120101000000",
    "status": "200",
    "original": "https://example.com/a",
    "url": "https://web.archive.org/web/20120101000000/https://example.com/a"
   }
  ]
 },
 {
  "name": "object",
  "input": {
   "a": 1
  },
  "expected": []
 },
 {
  "name": "string",
  "input": "timestamp",
  "expected": []
 },
 {
  "name": "number",
  "input": 5,
  "expected": []
 },
 {
  "name": "reordered columns",
  "input": [
   [
    "original",
    "timestamp",
    "statuscode"
   ],
   [
    "https://example.com/a",
    "20120101000000",
    "200"
   ]
  ],
  "expected": [
   {
    "timestamp": "20120101000000",
    "status": "200",
    "original": "https://example.com/a",
    "url": "https://web.archive.org/web/20120101000000/https://example.com/a"
   }
  ]
 }
];

const TS: any[] = [
 {
  "date": "2012-06-01T00:00:00Z",
  "expected": "20120601000000"
 },
 {
  "date": "1999-12-31T23:59:59Z",
  "expected": "19991231235959"
 },
 {
  "date": "2026-11-29T15:43:40Z",
  "expected": "20261129154340"
 },
 {
  "date": "0099-01-01T00:00:00Z",
  "expected": "00990101000000"
 },
 {
  "date": "2000-02-29T12:30:45Z",
  "expected": "20000229123045"
 }
];

const FROM: any[] = [
 {
  "input": "20120601",
  "expected": "2012-06-01T00:00:00.000Z"
 },
 {
  "input": "20120601123045",
  "expected": "2012-06-01T12:30:45.000Z"
 },
 {
  "input": "2012060112",
  "expected": "2012-06-01T12:00:00.000Z"
 },
 {
  "input": "201206011230",
  "expected": "2012-06-01T12:30:00.000Z"
 },
 {
  "input": "2012",
  "expected": null
 },
 {
  "input": "abc",
  "expected": null
 },
 {
  "input": "",
  "expected": null
 },
 {
  "input": "20121301000000",
  "expected": "2013-01-01T00:00:00.000Z"
 },
 {
  "input": "201206011230451",
  "expected": null
 },
 {
  "input": "20120601 ",
  "expected": null
 },
 {
  "input": "99999999",
  "expected": "+010007-06-07T00:00:00.000Z"
 }
];

const DOHP: any[] = [
 {
  "input": {
   "Status": 3
  },
  "expected": "nxdomain"
 },
 {
  "input": {
   "Status": 0,
   "Answer": [
    {
     "type": 1,
     "data": "1.2.3.4"
    }
   ]
  },
  "expected": "resolves"
 },
 {
  "input": {
   "Status": 0,
   "Answer": [
    {
     "type": 28,
     "data": "::1"
    }
   ]
  },
  "expected": "resolves"
 },
 {
  "input": {
   "Status": 0,
   "Answer": [
    {
     "type": 5,
     "data": "x."
    }
   ]
  },
  "expected": "resolves"
 },
 {
  "input": {
   "Status": 0,
   "Answer": [
    {
     "type": 16,
     "data": "txt"
    }
   ]
  },
  "expected": "nxdomain"
 },
 {
  "input": {
   "Status": 0,
   "Answer": []
  },
  "expected": "nxdomain"
 },
 {
  "input": {
   "Status": 0
  },
  "expected": "nxdomain"
 },
 {
  "input": {
   "Status": 2
  },
  "expected": "unknown"
 },
 {
  "input": {
   "Status": 5
  },
  "expected": "unknown"
 },
 {
  "input": {
   "Status": "3"
  },
  "expected": "unknown"
 },
 {
  "input": {},
  "expected": "unknown"
 },
 {
  "input": null,
  "expected": "unknown"
 },
 {
  "input": "junk",
  "expected": "unknown"
 },
 {
  "input": [],
  "expected": "unknown"
 },
 {
  "input": 3,
  "expected": "unknown"
 },
 {
  "input": {
   "Status": 0,
   "Answer": "x"
  },
  "expected": "nxdomain"
 },
 {
  "input": {
   "Status": 0,
   "Answer": [
    null
   ]
  },
  "expected": "nxdomain"
 }
];

const REGS: any[] = [
 {
  "input": {
   "events": [
    {
     "eventAction": "registration",
     "eventDate": "1997-09-15T04:00:00Z"
    }
   ]
  },
  "expected": "1997-09-15T04:00:00.000Z"
 },
 {
  "input": {
   "events": [
    {
     "eventAction": "expiration",
     "eventDate": "2030-01-01T00:00:00Z"
    },
    {
     "eventAction": "registration",
     "eventDate": "2020-05-05T05:05:05Z"
    }
   ]
  },
  "expected": "2020-05-05T05:05:05.000Z"
 },
 {
  "input": {
   "events": [
    {
     "eventAction": "registration",
     "eventDate": "bad"
    }
   ]
  },
  "expected": null
 },
 {
  "input": {
   "events": []
  },
  "expected": null
 },
 {
  "input": {},
  "expected": null
 },
 {
  "input": null,
  "expected": null
 },
 {
  "input": [],
  "expected": null
 },
 {
  "input": "x",
  "expected": null
 },
 {
  "input": {
   "events": "x"
  },
  "expected": null
 },
 {
  "input": {
   "events": [
    null,
    {
     "eventAction": "registration",
     "eventDate": "2001-02-03"
    }
   ]
  },
  "expected": "2001-02-03T00:00:00.000Z"
 },
 {
  "input": {
   "events": [
    {
     "eventAction": "registration",
     "eventDate": 5
    }
   ]
  },
  "expected": null
 },
 {
  "input": {
   "events": [
    {
     "eventAction": "registration",
     "eventDate": "2001-02-03T04:05:06+02:00"
    }
   ]
  },
  "expected": "2001-02-03T02:05:06.000Z"
 }
];

const TLDS: any[] = [
 {
  "bootstrap": {
   "services": [
    [
     [
      "com",
      "net"
     ],
     [
      "https://rdap.registry.test/com/"
     ]
    ],
    [
     [
      "org"
     ],
     [
      "http://rdap.org.test/",
      "https://rdap.org.test"
     ]
    ]
   ]
  },
  "tld": "com",
  "expected": "https://rdap.registry.test/com/"
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com",
      "net"
     ],
     [
      "https://rdap.registry.test/com/"
     ]
    ],
    [
     [
      "org"
     ],
     [
      "http://rdap.org.test/",
      "https://rdap.org.test"
     ]
    ]
   ]
  },
  "tld": "COM",
  "expected": "https://rdap.registry.test/com/"
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com",
      "net"
     ],
     [
      "https://rdap.registry.test/com/"
     ]
    ],
    [
     [
      "org"
     ],
     [
      "http://rdap.org.test/",
      "https://rdap.org.test"
     ]
    ]
   ]
  },
  "tld": "net",
  "expected": "https://rdap.registry.test/com/"
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com",
      "net"
     ],
     [
      "https://rdap.registry.test/com/"
     ]
    ],
    [
     [
      "org"
     ],
     [
      "http://rdap.org.test/",
      "https://rdap.org.test"
     ]
    ]
   ]
  },
  "tld": "org",
  "expected": "https://rdap.org.test/"
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com",
      "net"
     ],
     [
      "https://rdap.registry.test/com/"
     ]
    ],
    [
     [
      "org"
     ],
     [
      "http://rdap.org.test/",
      "https://rdap.org.test"
     ]
    ]
   ]
  },
  "tld": "xyz",
  "expected": null
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com",
      "net"
     ],
     [
      "https://rdap.registry.test/com/"
     ]
    ],
    [
     [
      "org"
     ],
     [
      "http://rdap.org.test/",
      "https://rdap.org.test"
     ]
    ]
   ]
  },
  "tld": "",
  "expected": null
 },
 {
  "bootstrap": {},
  "tld": "com",
  "expected": null
 },
 {
  "bootstrap": null,
  "tld": "com",
  "expected": null
 },
 {
  "bootstrap": {
   "services": "x"
  },
  "tld": "com",
  "expected": null
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com"
     ],
     []
    ]
   ]
  },
  "tld": "com",
  "expected": null
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com"
     ],
     [
      "https://r.test/x"
     ]
    ]
   ]
  },
  "tld": "com",
  "expected": "https://r.test/x/"
 },
 {
  "bootstrap": {
   "services": [
    [
     [
      "com"
     ],
     [
      "http://r.test/"
     ]
    ]
   ]
  },
  "tld": "com",
  "expected": "http://r.test/"
 }
];

const DOMS: any[] = [
 {
  "host": "www.blog.example.co.uk",
  "expected": "example.co.uk"
 },
 {
  "host": "a.b.github.io",
  "expected": "github.io"
 },
 {
  "host": "localhost",
  "expected": null
 },
 {
  "host": "example.com",
  "expected": "example.com"
 },
 {
  "host": "EXAMPLE.COM",
  "expected": "example.com"
 },
 {
  "host": "",
  "expected": null
 },
 {
  "host": "192.168.0.1",
  "expected": null
 },
 {
  "host": "sub.example.org",
  "expected": "example.org"
 },
 {
  "host": "xn--bcher-kva.example",
  "expected": "xn--bcher-kva.example"
 },
 {
  "host": "com",
  "expected": null
 },
 {
  "host": "a.b.c.d.example.net",
  "expected": "example.net"
 },
 {
  "host": "foo.invalid",
  "expected": "foo.invalid"
 }
];

const DOH: any[] = [
 {
  "name": "NXDOMAIN on both",
  "host": "gone-1.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "nxdomain",
   "urls": [
    "https://dns.google/resolve?name=gone-1.example&type=A",
    "https://dns.google/resolve?name=gone-1.example&type=AAAA"
   ]
  }
 },
 {
  "name": "A resolves",
  "host": "live-1.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":0,\"Answer\":[{\"type\":1,\"data\":\"93.184.216.34\"}]}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":0,\"Answer\":[{\"type\":1,\"data\":\"93.184.216.34\"}]}"
  },
  "expected": {
   "verdict": "resolves",
   "urls": [
    "https://dns.google/resolve?name=live-1.example&type=A"
   ]
  }
 },
 {
  "name": "A NXDOMAIN, AAAA resolves",
  "host": "mixed-1.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":0,\"Answer\":[{\"type\":1,\"data\":\"93.184.216.34\"}]}"
  },
  "expected": {
   "verdict": "resolves",
   "urls": [
    "https://dns.google/resolve?name=mixed-1.example&type=A",
    "https://dns.google/resolve?name=mixed-1.example&type=AAAA"
   ]
  }
 },
 {
  "name": "A resolves, AAAA NXDOMAIN",
  "host": "mixed-2.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":0,\"Answer\":[{\"type\":1,\"data\":\"93.184.216.34\"}]}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "resolves",
   "urls": [
    "https://dns.google/resolve?name=mixed-2.example&type=A"
   ]
  }
 },
 {
  "name": "SERVFAIL",
  "host": "fail-1.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":2}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":2}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=fail-1.example&type=A"
   ]
  }
 },
 {
  "name": "A NXDOMAIN, AAAA SERVFAIL",
  "host": "fail-2.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":2}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=fail-2.example&type=A",
    "https://dns.google/resolve?name=fail-2.example&type=AAAA"
   ]
  }
 },
 {
  "name": "truncated body",
  "host": "trunc-1.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":3,\"Ans"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=trunc-1.example&type=A"
   ]
  }
 },
 {
  "name": "not JSON",
  "host": "junk-1.example",
  "a": {
   "status": 200,
   "body": "<html>nope</html>"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=junk-1.example&type=A"
   ]
  }
 },
 {
  "name": "empty body",
  "host": "empty-1.example",
  "a": {
   "status": 200,
   "body": ""
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=empty-1.example&type=A"
   ]
  }
 },
 {
  "name": "HTTP 500",
  "host": "http-500.example",
  "a": {
   "status": 500,
   "body": "oops"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=http-500.example&type=A"
   ]
  }
 },
 {
  "name": "HTTP 429",
  "host": "http-429.example",
  "a": {
   "status": 429,
   "body": "slow down"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=http-429.example&type=A"
   ]
  }
 },
 {
  "name": "status 0 without answers",
  "host": "noans-1.example",
  "a": {
   "status": 200,
   "body": "{\"Status\":0}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":0}"
  },
  "expected": {
   "verdict": "nxdomain",
   "urls": [
    "https://dns.google/resolve?name=noans-1.example&type=A",
    "https://dns.google/resolve?name=noans-1.example&type=AAAA"
   ]
  }
 },
 {
  "name": "upper case and trailing dot",
  "host": "GONE-2.Example.",
  "a": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "nxdomain",
   "urls": [
    "https://dns.google/resolve?name=gone-2.example&type=A",
    "https://dns.google/resolve?name=gone-2.example&type=AAAA"
   ]
  }
 },
 {
  "name": "JSON null",
  "host": "null-1.example",
  "a": {
   "status": 200,
   "body": "null"
  },
  "aaaa": {
   "status": 200,
   "body": "{\"Status\":3}"
  },
  "expected": {
   "verdict": "unknown",
   "urls": [
    "https://dns.google/resolve?name=null-1.example&type=A"
   ]
  }
 }
];

const RDAP: any[] = [
 {
  "name": "registered long ago",
  "host": "old-1.com",
  "rdap": {
   "status": 200,
   "body": "{\"events\":[{\"eventAction\":\"registration\",\"eventDate\":\"1997-09-15T04:00:00Z\"}]}"
  },
  "expected": {
   "result": {
    "status": "found",
    "domain": "old-1.com",
    "server": "https://rdap.registry.test/com/",
    "registered": "1997-09-15T04:00:00.000Z"
   },
   "urls": [
    "https://data.iana.org/rdap/dns.json",
    "https://rdap.registry.test/com/domain/old-1.com"
   ]
  }
 },
 {
  "name": "registered recently",
  "host": "new-1.com",
  "rdap": {
   "status": 200,
   "body": "{\"events\":[{\"eventAction\":\"registration\",\"eventDate\":\"2026-10-01T00:00:00Z\"}]}"
  },
  "expected": {
   "result": {
    "status": "found",
    "domain": "new-1.com",
    "server": "https://rdap.registry.test/com/",
    "registered": "2026-10-01T00:00:00.000Z"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/new-1.com"
   ]
  }
 },
 {
  "name": "no events",
  "host": "noev-1.com",
  "rdap": {
   "status": 200,
   "body": "{\"ldhName\":\"noev-1.com\"}"
  },
  "expected": {
   "result": {
    "status": "found",
    "domain": "noev-1.com",
    "server": "https://rdap.registry.test/com/"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/noev-1.com"
   ]
  }
 },
 {
  "name": "events without registration",
  "host": "noreg-1.com",
  "rdap": {
   "status": 200,
   "body": "{\"events\":[{\"eventAction\":\"expiration\",\"eventDate\":\"2030-01-01T00:00:00Z\"}]}"
  },
  "expected": {
   "result": {
    "status": "found",
    "domain": "noreg-1.com",
    "server": "https://rdap.registry.test/com/"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/noreg-1.com"
   ]
  }
 },
 {
  "name": "malformed JSON",
  "host": "bad-1.com",
  "rdap": {
   "status": 200,
   "body": "{not json"
  },
  "expected": {
   "result": {
    "status": "unknown",
    "domain": "bad-1.com",
    "note": "Expected property name or '}' in JSON at position 1 (line 1 column 2)"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/bad-1.com"
   ]
  }
 },
 {
  "name": "truncated JSON",
  "host": "trunc-1.com",
  "rdap": {
   "status": 200,
   "body": "{\"events\":[{\"eventAction\":\"regis"
  },
  "expected": {
   "result": {
    "status": "unknown",
    "domain": "trunc-1.com",
    "note": "Unterminated string in JSON at position 32 (line 1 column 33)"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/trunc-1.com"
   ]
  }
 },
 {
  "name": "not found",
  "host": "free-1.com",
  "rdap": {
   "status": 404,
   "body": ""
  },
  "expected": {
   "result": {
    "status": "not_found",
    "domain": "free-1.com",
    "server": "https://rdap.registry.test/com/"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/free-1.com"
   ]
  }
 },
 {
  "name": "server error",
  "host": "err-1.com",
  "rdap": {
   "status": 503,
   "body": ""
  },
  "expected": {
   "result": {
    "status": "unknown",
    "domain": "err-1.com",
    "server": "https://rdap.registry.test/com/",
    "note": "RDAP HTTP 503"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/err-1.com"
   ]
  }
 },
 {
  "name": "rate limited",
  "host": "rate-1.com",
  "rdap": {
   "status": 429,
   "body": ""
  },
  "expected": {
   "result": {
    "status": "unknown",
    "domain": "rate-1.com",
    "server": "https://rdap.registry.test/com/",
    "note": "RDAP HTTP 429"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/rate-1.com"
   ]
  }
 },
 {
  "name": "org uses https entry",
  "host": "old-1.org",
  "rdap": {
   "status": 200,
   "body": "{\"events\":[{\"eventAction\":\"registration\",\"eventDate\":\"2005-01-01T00:00:00Z\"}]}"
  },
  "expected": {
   "result": {
    "status": "found",
    "domain": "old-1.org",
    "server": "https://rdap.org.test/",
    "registered": "2005-01-01T00:00:00.000Z"
   },
   "urls": [
    "https://rdap.org.test/domain/old-1.org"
   ]
  }
 },
 {
  "name": "subdomain maps to registrable domain",
  "host": "www.sub-1.com",
  "rdap": {
   "status": 200,
   "body": "{\"events\":[{\"eventAction\":\"registration\",\"eventDate\":\"2010-01-01T00:00:00Z\"}]}"
  },
  "expected": {
   "result": {
    "status": "found",
    "domain": "sub-1.com",
    "server": "https://rdap.registry.test/com/",
    "registered": "2010-01-01T00:00:00.000Z"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/sub-1.com"
   ]
  }
 },
 {
  "name": "TLD without RDAP service",
  "host": "thing-1.xyz",
  "rdap": {
   "status": 200,
   "body": "{}"
  },
  "expected": {
   "result": {
    "status": "unknown",
    "domain": "thing-1.xyz",
    "note": "no RDAP service for .xyz"
   },
   "urls": []
  }
 },
 {
  "name": "no registrable domain",
  "host": "localhost",
  "rdap": {
   "status": 200,
   "body": "{}"
  },
  "expected": {
   "result": {
    "status": "unknown",
    "note": "no registrable domain"
   },
   "urls": []
  }
 },
 {
  "name": "JSON null body",
  "host": "nullbody-1.com",
  "rdap": {
   "status": 200,
   "body": "null"
  },
  "expected": {
   "result": {
    "status": "found",
    "domain": "nullbody-1.com",
    "server": "https://rdap.registry.test/com/"
   },
   "urls": [
    "https://rdap.registry.test/com/domain/nullbody-1.com"
   ]
  }
 }
];

const FIND: any[] = [
 {
  "name": "cdx has a snapshot before the cite date",
  "url": "https://example.com/a",
  "cite": "2012-06-01",
  "cdx": {
   "status": 200,
   "body": "[[\"timestamp\",\"statuscode\",\"original\"],[\"20110101000000\",\"200\",\"https://example.com/a\"],[\"20120101000000\",\"200\",\"https://example.com/a\"]]"
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{}}"
  },
  "expected": {
   "snapshot": {
    "timestamp": "20120101000000",
    "status": "200",
    "original": "https://example.com/a",
    "url": "https://web.archive.org/web/20120101000000/https://example.com/a"
   },
   "source": "cdx",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fa&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3"
   ]
  }
 },
 {
  "name": "cdx only has later snapshots",
  "url": "https://example.com/b",
  "cite": "2012-06-01",
  "cdx": {
   "status": 200,
   "body": "[[\"timestamp\",\"statuscode\",\"original\"],[\"20150101000000\",\"200\",\"https://example.com/a\"]]"
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20150101000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": null,
   "source": "none",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fb&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3"
   ]
  }
 },
 {
  "name": "cdx empty array with cite date",
  "url": "https://example.com/c",
  "cite": "2012-06-01",
  "cdx": {
   "status": 200,
   "body": "[]"
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20150101000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": null,
   "source": "none",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fc&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3"
   ]
  }
 },
 {
  "name": "cdx empty body with cite date",
  "url": "https://example.com/d",
  "cite": "2012-06-01",
  "cdx": {
   "status": 200,
   "body": ""
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20150101000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": null,
   "source": "none",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fd&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3"
   ]
  }
 },
 {
  "name": "no cite date takes the latest",
  "url": "https://example.com/e",
  "cite": null,
  "cdx": {
   "status": 200,
   "body": "[[\"timestamp\",\"statuscode\",\"original\"],[\"20090101000000\",\"200\",\"https://example.com/a\"],[\"20190101000000\",\"200\",\"https://example.com/a\"]]"
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{}}"
  },
  "expected": {
   "snapshot": {
    "timestamp": "20190101000000",
    "status": "200",
    "original": "https://example.com/a",
    "url": "https://web.archive.org/web/20190101000000/https://example.com/a"
   },
   "source": "cdx",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fe&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&limit=-3"
   ]
  }
 },
 {
  "name": "no cite date and nothing in cdx falls through",
  "url": "https://example.com/f",
  "cite": null,
  "cdx": {
   "status": 200,
   "body": "[]"
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20190101000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": null,
   "source": "none",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Ff&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&limit=-3"
   ]
  }
 },
 {
  "name": "cdx 500 and availability answers",
  "url": "https://example.com/g",
  "cite": "2012-06-01",
  "cdx": {
   "status": 500,
   "body": ""
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20110505000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": {
    "timestamp": "20110505000000",
    "status": "200",
    "original": "https://example.com/g",
    "url": "https://web.archive.org/web/20110505000000/https://example.com/g"
   },
   "source": "availability",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fg&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3",
    "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fg&timestamp=20120601000000"
   ]
  }
 },
 {
  "name": "cdx 500 and availability has nothing",
  "url": "https://example.com/h",
  "cite": "2012-06-01",
  "cdx": {
   "status": 500,
   "body": ""
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{}}"
  },
  "expected": {
   "snapshot": null,
   "source": "none",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fh&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3",
    "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fh&timestamp=20120601000000"
   ]
  }
 },
 {
  "name": "cdx 500 and availability 500",
  "url": "https://example.com/i",
  "cite": "2012-06-01",
  "cdx": {
   "status": 500,
   "body": ""
  },
  "avail": {
   "status": 500,
   "body": ""
  },
  "expected": {
   "snapshot": null,
   "source": "none",
   "error": "CDX HTTP 500; availability HTTP 500",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fi&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3",
    "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fi&timestamp=20120601000000"
   ]
  }
 },
 {
  "name": "cdx malformed JSON and availability answers",
  "url": "https://example.com/j",
  "cite": "2012-06-01",
  "cdx": {
   "status": 200,
   "body": "{oops"
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20110505000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": {
    "timestamp": "20110505000000",
    "status": "200",
    "original": "https://example.com/j",
    "url": "https://web.archive.org/web/20110505000000/https://example.com/j"
   },
   "source": "availability",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fj&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3",
    "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fj&timestamp=20120601000000"
   ]
  }
 },
 {
  "name": "cdx malformed and availability malformed",
  "url": "https://example.com/k",
  "cite": null,
  "cdx": {
   "status": 200,
   "body": "{oops"
  },
  "avail": {
   "status": 200,
   "body": "<html>"
  },
  "expected": {
   "snapshot": null,
   "source": "none",
   "error": "Expected property name or '}' in JSON at position 1 (line 1 column 2); Unexpected token '<', \"<html>\" is not valid JSON",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fk&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&limit=-3",
    "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fk"
   ]
  }
 },
 {
  "name": "availability closest after cite date",
  "url": "https://example.com/l",
  "cite": "2012-06-01",
  "cdx": {
   "status": 500,
   "body": ""
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20180101000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": null,
   "source": "availability",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fl&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3",
    "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fl&timestamp=20120601000000"
   ]
  }
 },
 {
  "name": "cdx 429",
  "url": "https://example.com/m",
  "cite": "2012-06-01",
  "cdx": {
   "status": 429,
   "body": ""
  },
  "avail": {
   "status": 200,
   "body": "{\"archived_snapshots\":{\"closest\":{\"status\":\"200\",\"timestamp\":\"20110101000000\",\"available\":true}}}"
  },
  "expected": {
   "snapshot": {
    "timestamp": "20110101000000",
    "status": "200",
    "original": "https://example.com/m",
    "url": "https://web.archive.org/web/20110101000000/https://example.com/m"
   },
   "source": "availability",
   "urls": [
    "https://web.archive.org/cdx/search/cdx?url=https%3A%2F%2Fexample.com%2Fm&output=json&fl=timestamp%2Cstatuscode%2Coriginal&filter=statuscode%3A200&to=20120601000000&limit=-3",
    "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fm&timestamp=20120601000000"
   ]
  }
 }
];

const HTML: any[] = [
 {
  "name": "ok",
  "original": "https://example.com/ok",
  "r": {
   "status": 200,
   "body": "<p>hi</p>"
  },
  "expected": {
   "html": "<p>hi</p>",
   "urls": [
    "https://web.archive.org/web/20120101000000id_/https://example.com/ok"
   ]
  }
 },
 {
  "name": "404",
  "original": "https://example.com/404",
  "r": {
   "status": 404,
   "body": ""
  },
  "expected": {
   "html": null,
   "urls": [
    "https://web.archive.org/web/20120101000000id_/https://example.com/404"
   ]
  }
 },
 {
  "name": "500",
  "original": "https://example.com/500",
  "r": {
   "status": 500,
   "body": "x"
  },
  "expected": {
   "html": null,
   "urls": [
    "https://web.archive.org/web/20120101000000id_/https://example.com/500"
   ]
  }
 },
 {
  "name": "empty ok",
  "original": "https://example.com/empty-ok",
  "r": {
   "status": 200,
   "body": ""
  },
  "expected": {
   "html": "",
   "urls": [
    "https://web.archive.org/web/20120101000000id_/https://example.com/empty-ok"
   ]
  }
 }
];

describe("snapshot picker and timestamps (properties)", () => {
  it("pickSnapshot returns the latest 200 at or before the cite date, or none", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ ts: stamp, status: fc.constantFrom("200", "200", "301", "404", "503") }), { maxLength: 12 }),
        fc.option(fc.date({ min: new Date("1996-01-01T00:00:00Z"), max: new Date("2030-12-31T23:59:59Z"), noInvalidDate: true }), { nil: null }),
        (rows, cite) => {
          const snaps = rows.map((r) => snap(r.ts, r.status));
          const got = pickSnapshot(snaps, cite);
          const limit = cite ? toWaybackTimestamp(cite) : "99999999999999";
          const eligible = snaps.filter((s) => s.status === "200" && s.timestamp <= limit).map((s) => s.timestamp).sort();
          expect(got?.timestamp ?? null).toBe(eligible.length ? eligible[eligible.length - 1] : null);
          if (got && cite) expect(got.timestamp <= toWaybackTimestamp(cite)).toBe(true);
        },
      ),
      // Counterexamples from the old unbounded generator (Invalid Date); kept so they run every time.
      { seed: -393495506, numRuns: 200 },
    );
    for (const seed of [410802609, -1571981718, -341633272]) {
      fc.assert(
        fc.property(fc.array(fc.record({ ts: stamp, status: fc.constantFrom("200", "301") }), { maxLength: 12 }), (rows) => {
          const snaps = rows.map((r) => snap(r.ts, r.status));
          const got = pickSnapshot(snaps, null);
          expect(got === null || /^\d{14}$/.test(got.timestamp)).toBe(true);
        }),
        { seed, numRuns: 200 },
      );
    }
  });
  it("pickSnapshot skips a snapshot whose timestamp cannot be parsed", () => {
    const bad = toWaybackTimestamp(new Date(NaN));
    const good = "20120601000000";
    const got = pickSnapshot([snap(bad), snap(good)], new Date("2013-01-01T00:00:00Z"));
    expect(got?.timestamp).toBe(good);
    expect(pickSnapshot([snap(bad)], null)).toBeNull();
  });
  it("pickSnapshot never throws on junk timestamps and statuses", () => {
    fc.assert(fc.property(fc.array(fc.record({ timestamp: fc.string(), status: fc.string(), original: fc.string(), url: fc.string() }), { maxLength: 8 }), fc.option(fc.date({ noInvalidDate: true }), { nil: null }), (snaps, cite) => {
      const got = pickSnapshot(snaps, cite);
      expect(got === null || /^\d{14}$/.test(got.timestamp)).toBe(true);
    }));
  });
  it("toWaybackTimestamp and fromWaybackTimestamp round-trip at second precision", () => {
    fc.assert(fc.property(fc.date({ min: new Date("1000-01-01T00:00:00Z"), max: new Date("9999-12-31T23:59:59Z"), noInvalidDate: true }), (d) => {
      const ts = toWaybackTimestamp(d);
      expect(ts).toMatch(/^\d{14}$/);
      expect(fromWaybackTimestamp(ts)?.getTime()).toBe(Math.floor(d.getTime() / 1000) * 1000);
    }));
  });
  it("fromWaybackTimestamp never throws for any string", () => {
    fc.assert(fc.property(fc.oneof(fc.string(), fc.string({ unit: "binary" }), fc.stringMatching(/^\d{0,16}$/)), (s) => {
      const d = fromWaybackTimestamp(s);
      expect(d === null || d instanceof Date).toBe(true);
    }));
  });
});

describe("parsers never throw (properties)", () => {
  it("R9.2 (required of the new code, the old code throws on null and on a non-array header): parseCdx returns a list for any JSON value or string, and only well-formed rows", () => {
    fc.assert(fc.property(anyJson, (v) => {
      const out = parseCdx(v);
      expect(Array.isArray(out)).toBe(true);
      for (const s of out) expect(typeof s.timestamp).toBe("string");
    }));
  });
  it("R9.2 (required of the new code, the old code throws): parseCdx copes with a header of the wrong shape and rows of the wrong shape", () => {
    fc.assert(fc.property(fc.array(fc.jsonValue(), { maxLength: 6 }), (v) => { expect(Array.isArray(parseCdx(v))).toBe(true); }));
    fc.assert(fc.property(fc.jsonValue(), fc.array(fc.jsonValue(), { maxLength: 4 }), (header, rest) => { expect(Array.isArray(parseCdx([header, ...rest]))).toBe(true); }));
    expect(parseCdx([[], []])).toEqual([]);
  });
  it("parseDohAnswer maps any JSON value to one of three verdicts", () => {
    fc.assert(fc.property(anyJson, (v) => { expect(["nxdomain", "resolves", "unknown"]).toContain(parseDohAnswer(v)); }));
    fc.assert(fc.property(fc.record({ Status: fc.integer({ min: -2, max: 20 }), Answer: fc.array(fc.jsonValue(), { maxLength: 4 }) }), (v) => { expect(["nxdomain", "resolves", "unknown"]).toContain(parseDohAnswer(v)); }));
  });
  it("parseRdapRegistration gives an ISO date or undefined for any JSON value", () => {
    fc.assert(fc.property(anyJson, (v) => { const r = parseRdapRegistration(v); expect(r === undefined || !Number.isNaN(Date.parse(r))).toBe(true); }));
    fc.assert(fc.property(fc.array(fc.jsonValue(), { maxLength: 4 }), (events) => { const r = parseRdapRegistration({ events }); expect(r === undefined || typeof r === "string").toBe(true); }));
  });
  it("R9.2 (required of the new code, the old code throws on a malformed services entry): serverForTld gives null or a URL ending in a slash, for any bootstrap", () => {
    fc.assert(fc.property(anyJson, fc.string(), (b, tld) => { const r = serverForTld(b, tld); expect(r === null || r.endsWith("/")).toBe(true); }));
    fc.assert(fc.property(fc.array(fc.jsonValue(), { maxLength: 5 }), fc.string(), (services, tld) => { const r = serverForTld({ services }, tld); expect(r === null || r.endsWith("/")).toBe(true); }));
  });
  it("registrableDomain never throws for any string", () => {
    fc.assert(fc.property(fc.oneof(fc.string(), fc.domain(), fc.string({ unit: "binary" })), (h) => { const r = registrableDomain(h); expect(r === null || typeof r === "string").toBe(true); }));
  });
});

describe("network paths go through the injected transport (properties)", () => {
  beforeEach(() => { __clearArchiveCaches(); __clearDohCache(); });
  const body = fc.oneof(fc.string(), fc.string({ unit: "binary", maxLength: 60 }), fc.jsonValue().map((v) => JSON.stringify(v)));
  const status = fc.constantFrom(200, 200, 200, 204, 301, 404, 429, 500, 503);

  it("findSnapshot never throws, only calls the two archive hosts, and agrees with pickSnapshot when CDX answers", async () => {
    await fc.assert(fc.asyncProperty(fc.webUrl(), fc.option(fc.date({ min: new Date("1999-01-01T00:00:00Z"), max: new Date("2030-01-01T00:00:00Z"), noInvalidDate: true }), { nil: null }), status, body, status, body, async (url, cite, cs, cb, as, ab) => {
      __clearArchiveCaches();
      const calls: Call[] = [];
      const t = mockTransport({ "https://web.archive.org/cdx/*": () => R({ status: cs, body: cb }), "https://archive.org/wayback/available*": () => R({ status: as, body: ab }) }, calls);
      const r = await findSnapshot(url, cite, deps(t));
      expect(["cdx", "availability", "none"]).toContain(r.source);
      expect(r.snapshot === null || /^\d{14}$/.test(r.snapshot.timestamp)).toBe(true);
      expect(urlsAreSafe(calls)).toBe(true);
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.length).toBeLessThanOrEqual(2);
      if (r.snapshot && cite && r.source === "cdx") expect(r.snapshot.timestamp <= toWaybackTimestamp(cite)).toBe(true);
    }), { numRuns: 60 });
  });
  it("findSnapshot picks the latest CDX row at or before the cite date for generated rows", async () => {
    await fc.assert(fc.asyncProperty(fc.array(stamp, { minLength: 1, maxLength: 5 }), fc.date({ min: new Date("1999-01-01T00:00:00Z"), max: new Date("2030-01-01T00:00:00Z"), noInvalidDate: true }), async (stamps, cite) => {
      __clearArchiveCaches();
      const rows = stamps.map((s) => [s, "200", "https://example.com/p"]);
      const t = mockTransport({ "https://web.archive.org/cdx/*": () => R({ status: 200, body: JSON.stringify([CDXH, ...rows]) }) });
      const r = await findSnapshot("https://example.com/p", cite, deps(t));
      const want = stamps.filter((s) => s <= toWaybackTimestamp(cite)).sort().pop() ?? null;
      expect(r.snapshot?.timestamp ?? null).toBe(want);
      expect(r.source).toBe(want ? "cdx" : "none");
    }), { numRuns: 60 });
  });
  it("fetchSnapshotHtml never throws and returns a string or null", async () => {
    await fc.assert(fc.asyncProperty(fc.webUrl(), status, body, async (original, st, b) => {
      __clearArchiveCaches();
      const calls: Call[] = [];
      const t = mockTransport({ "https://web.archive.org/*": () => R({ status: st, body: b }) }, calls);
      const r = await fetchSnapshotHtml({ timestamp: "20120101000000", status: "200", original, url: "" }, deps(t));
      expect(r === null || typeof r === "string").toBe(true);
      expect(urlsAreSafe(calls)).toBe(true);
    }), { numRuns: 40 });
  });
  it("confirmViaDoh never throws, answers one of three verdicts, and confirms NXDOMAIN only from NXDOMAIN answers", async () => {
    await fc.assert(fc.asyncProperty(fc.domain(), status, body, status, body, async (host, as, ab, qs, qb) => {
      __clearDohCache();
      const calls: Call[] = [];
      const t = mockTransport({ "https://dns.google/resolve*": (u) => (u.searchParams.get("type") === "A" ? R({ status: as, body: ab }) : R({ status: qs, body: qb })) }, calls);
      const v = await confirmViaDoh(host, deps(t));
      expect(["nxdomain", "resolves", "unknown"]).toContain(v);
      expect(urlsAreSafe(calls)).toBe(true);
      if (v === "nxdomain") {
        // every query that was made carried a parseable NXDOMAIN-class answer from the second resolver
        expect(calls.length).toBe(2);
        expect(as).toBe(200);
        expect(qs).toBe(200);
      }
    }), { numRuns: 80 });
  });
  it("confirmViaDoh does not confirm NXDOMAIN when the answer is an HTTP error, SERVFAIL or malformed", async () => {
    for (const [st, b] of [[500, JSON.stringify({ Status: 3 })], [200, JSON.stringify({ Status: 2 })], [200, "{"], [200, ""], [200, "null"], [200, "[]"]] as Array<[number, string]>) {
      __clearDohCache();
      const t = mockTransport({ "https://dns.google/resolve*": () => R({ status: st, body: b }) });
      expect(await confirmViaDoh(`probe-${st}-${b.length}.example`, deps(t))).toBe("unknown");
    }
  });
  it("lookupRdap never throws and returns a status of three kinds", async () => {
    let n = 0;
    await fc.assert(fc.asyncProperty(status, body, async (st, b) => {
      const calls: Call[] = [];
      const t = mockTransport({ "https://data.iana.org/rdap/dns.json": Response.json(BOOT), "https://rdap.registry.test/*": () => R({ status: st, body: b }) }, calls);
      const r = await lookupRdap(`prop-${n++}.com`, deps(t));
      expect(["found", "not_found", "unknown"]).toContain(r.status);
      expect(urlsAreSafe(calls)).toBe(true);
      if (r.registered !== undefined) expect(Number.isNaN(Date.parse(r.registered))).toBe(false);
    }), { numRuns: 60 });
  });
  it("lookupRdap returns unknown, with no request, for a host with no registrable domain", async () => {
    const calls: Call[] = [];
    const r = await lookupRdap("localhost", deps(mockTransport({}, calls)));
    expect(r.status).toBe("unknown");
    expect(calls).toEqual([]);
  });
});

describe("characterisation tables (recorded from the old code)", () => {
  beforeEach(() => { __clearArchiveCaches(); __clearDohCache(); });

  it("pickSnapshot", () => {
    for (const r of PICKS) expect(pickSnapshot(r.snaps.map(([t, s]: [string, string]) => snap(t, s)), r.cite ? new Date(r.cite) : null)?.timestamp ?? null, r.name).toBe(r.expected);
  });
  it("parseCdx", () => {
    for (const r of CDX) expect(parseCdx(r.input), r.name).toEqual(r.expected);
  });
  it("toWaybackTimestamp and fromWaybackTimestamp", () => {
    for (const r of TS) expect(toWaybackTimestamp(new Date(r.date)), r.date).toBe(r.expected);
    for (const r of FROM) expect(fromWaybackTimestamp(r.input)?.toISOString() ?? null, JSON.stringify(r.input)).toBe(r.expected);
  });
  it("parseDohAnswer", () => {
    for (const r of DOHP) expect(parseDohAnswer(r.input), JSON.stringify(r.input)).toBe(r.expected);
  });
  it("parseRdapRegistration, serverForTld and registrableDomain", () => {
    for (const r of REGS) expect(parseRdapRegistration(r.input) ?? null, JSON.stringify(r.input)).toEqual(r.expected);
    for (const r of TLDS) expect(serverForTld(r.bootstrap, r.tld), JSON.stringify(r)).toBe(r.expected);
    for (const r of DOMS) expect(registrableDomain(r.host), r.host).toBe(r.expected);
  });
  it("confirmViaDoh answers and queries", async () => {
    for (const r of DOH) {
      __clearDohCache();
      const calls: Call[] = [];
      const t = mockTransport({ "https://dns.google/resolve*": (u) => R(u.searchParams.get("type") === "A" ? r.a : r.aaaa) }, calls);
      const verdict = await confirmViaDoh(r.host, deps(t));
      expect({ verdict, urls: calls.map((c) => c.url) }, r.name).toEqual(r.expected);
      expect(calls.every((c) => c.method === "GET"), r.name).toBe(true);
    }
  });
  it("lookupRdap answers and queries (one shared bootstrap)", async () => {
    for (const r of RDAP) {
      const calls: Call[] = [];
      const t = mockTransport({ "https://data.iana.org/rdap/dns.json": Response.json(BOOT), "https://rdap.registry.test/*": () => R(r.rdap), "https://rdap.org.test/*": () => R(r.rdap) }, calls);
      const result = normResult(await lookupRdap(r.host, deps(t)) as Record<string, unknown>);
      // the bootstrap is fetched once per module, so only the first row shows that request
      const urls = calls.map((c) => c.url).filter((u) => !u.includes("data.iana.org"));
      expect({ result, urls }, r.name).toEqual({ result: normResult(r.expected.result), urls: r.expected.urls.filter((u: string) => !u.includes("data.iana.org")) });
    }
  });
  it("findSnapshot answers, sources and queries", async () => {
    for (const r of FIND) {
      __clearArchiveCaches();
      const calls: Call[] = [];
      const t = mockTransport({ "https://web.archive.org/cdx/*": () => R(r.cdx), "https://archive.org/wayback/available*": () => R(r.avail) }, calls);
      const got = normResult({ ...(await findSnapshot(r.url, r.cite ? new Date(r.cite) : null, deps(t))) });
      expect({ ...got, urls: calls.map((c) => c.url) }, r.name).toEqual({ ...normResult(r.expected), urls: r.expected.urls });
    }
  });
  it("fetchSnapshotHtml answers and queries the raw (id_) capture", async () => {
    for (const r of HTML) {
      __clearArchiveCaches();
      const calls: Call[] = [];
      const t = mockTransport({ "https://web.archive.org/*": () => R(r.r) }, calls);
      const html = await fetchSnapshotHtml({ timestamp: "20120101000000", status: "200", original: r.original, url: "" }, deps(t));
      expect({ html, urls: calls.map((c) => c.url) }, r.name).toEqual(r.expected);
    }
  });
  it("findSnapshot caches per url and cite day", async () => {
    __clearArchiveCaches();
    const calls: Call[] = [];
    const t = mockTransport({ "https://web.archive.org/cdx/*": () => R({ status: 200, body: JSON.stringify([CDXH, ["20110101000000", "200", "https://example.com/cache"]]) }) }, calls);
    const a = await findSnapshot("https://example.com/cache", new Date("2012-06-01T01:00:00Z"), deps(t));
    const b = await findSnapshot("https://example.com/cache", new Date("2012-06-01T23:00:00Z"), deps(t));
    expect(calls.length).toBe(1);
    expect(b).toEqual(a);
    await findSnapshot("https://example.com/cache", new Date("2012-06-02T00:00:00Z"), deps(t));
    expect(calls.length).toBe(2);
    __clearArchiveCaches();
    await findSnapshot("https://example.com/cache", new Date("2012-06-01T01:00:00Z"), deps(t));
    expect(calls.length).toBe(3);
  });
});
