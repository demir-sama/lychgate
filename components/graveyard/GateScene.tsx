/**
 * The lychgate at night, an original SVG drawn for this project.
 * - `open` swings the doors apart while a scan runs.
 * - Fog density comes from the CSS variable --fog, set from the health score (see `fogFor`).
 * It is decorative (aria-hidden); every state it shows is also written as text elsewhere.
 */

// Fixed seed, so the server and the browser draw the same stars and flies.
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const rand = lcg(1031);
const STARS = Array.from({ length: 46 }, () => ({ x: Math.round(rand() * 1200), y: Math.round(rand() * 210), r: +(0.5 + rand() * 1.3).toFixed(2), d: +(rand() * 6).toFixed(2) }));
const FLIES = Array.from({ length: 11 }, () => ({ x: Math.round(80 + rand() * 1040), y: Math.round(300 + rand() * 110), d: +(rand() * 7).toFixed(2) }));
const fencePosts = (from: number) => Array.from({ length: 15 }, (_, i) => from + i * 24);
const POSTS = [...fencePosts(120), ...fencePosts(744)];
const RAILS = [
  { x: 112, y: 356 },
  { x: 112, y: 384 },
  { x: 710, y: 356 },
  { x: 710, y: 384 },
];
const HEADSTONES = ["M268 404 V372 a16 16 0 0 1 32 0 V404z", "M330 404 V382 h22 V404z", "M384 404 V368 h4 v-10 h4 v10 h4 v36z", "M1046 404 V376 a13 13 0 0 1 26 0 V404z", "M1104 404 V364 a18 18 0 0 1 36 0 V404z", "M1160 404 V384 h18 V404z"];

function Stop({ offset, color, opacity }: { offset: string; color: string; opacity?: string }) {
  return <stop offset={offset} stopColor={color} stopOpacity={opacity} />;
}

function Defs() {
  return (
    <defs>
      <linearGradient id="lg-sky" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" color="var(--sky-top)" />
        <Stop offset=".62" color="var(--sky-mid)" />
        <Stop offset="1" color="var(--sky-low)" />
      </linearGradient>
      <radialGradient id="lg-moon-glow">
        <Stop offset="0" color="var(--moon)" opacity=".35" />
        <Stop offset="1" color="var(--moon)" opacity="0" />
      </radialGradient>
      <radialGradient id="lg-lantern-glow">
        <Stop offset="0" color="var(--lantern)" opacity=".55" />
        <Stop offset=".45" color="var(--lantern)" opacity=".16" />
        <Stop offset="1" color="var(--lantern)" opacity="0" />
      </radialGradient>
      <radialGradient id="lg-beyond" cx=".5" cy="1" r=".9">
        <Stop offset="0" color="var(--lantern)" opacity=".55" />
        <Stop offset="1" color="var(--lantern)" opacity="0" />
      </radialGradient>
      <pattern id="lg-slats" width="12" height="132" patternUnits="userSpaceOnUse">
        <rect width="12" height="132" fill="var(--wood)" />
        <path d="M11.5 0v132" stroke="var(--wood-line)" strokeWidth="1" />
      </pattern>
    </defs>
  );
}

function Sky() {
  return (
    <>
      <rect width="1200" height="440" fill="url(#lg-sky)" />
      <g className="stars">
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} style={{ animationDelay: `${s.d}s` }} />
        ))}
      </g>
      <circle cx="960" cy="92" r="140" fill="url(#lg-moon-glow)" />
      <g className="moon">
        <circle cx="960" cy="92" r="38" fill="var(--moon)" />
        <circle cx="948" cy="83" r="6" fill="var(--moon-shade)" opacity=".5" />
        <circle cx="970" cy="104" r="9" fill="var(--moon-shade)" opacity=".4" />
        <circle cx="969" cy="78" r="3.5" fill="var(--moon-shade)" opacity=".45" />
      </g>
      <path className="bat" d="M0 0c4-5 8-5 10-2 2-3 4-4 6-1 2-3 4-2 6 1 2-3 6-3 10 2-5-2-8 0-10 3-2-2-4-2-6 0-2-2-4-2-6 0-2-3-5-5-10-3z" fill="var(--silhouette)" />
    </>
  );
}

function Land() {
  return (
    <>
      <path d="M0 300 C140 250 260 268 380 282 S620 236 760 262 1010 240 1200 270 V440 H0Z" fill="var(--hill-far)" />
      <path d="M0 352 C180 318 330 340 470 344 S760 320 900 334 1100 322 1200 336 V440 H0Z" fill="var(--hill-near)" />
      <g stroke="var(--silhouette)" strokeLinecap="round" fill="none">
        <path d="M150 360 C152 320 146 290 156 250" strokeWidth="9" />
        <path d="M155 285 C130 270 116 250 104 226" strokeWidth="5" />
        <path d="M152 262 C176 244 190 224 196 196" strokeWidth="5" />
        <path d="M110 238 l-18 -10 M118 250 l-6 -22 M190 210 l16 -12 M184 226 l22 2 M156 252 c4-20 0-34 -6-48" strokeWidth="3" />
      </g>
    </>
  );
}

function Door({ side, x, bars }: { side: "l" | "r"; x: number; bars: string }) {
  return (
    <g className={`door door-${side}`}>
      <rect x={x} y="272" width="84" height="132" fill="url(#lg-slats)" />
      <path d={`M${x} 296h84M${x} 380h84`} stroke="var(--wood-line)" strokeWidth="3" />
      <path d={bars} stroke="var(--wood-line)" strokeWidth="3" />
    </g>
  );
}

function Gate() {
  return (
    <g transform="translate(200 0)">
      <ellipse className="beyond" cx="600" cy="400" rx="140" ry="150" fill="url(#lg-beyond)" />
      <g fill="var(--iron)">
        {RAILS.map((p) => (
          <rect key={`${p.x}-${p.y}`} x={p.x} y={p.y} width="378" height="4" />
        ))}
        {POSTS.map((x) => (
          <path key={x} d={`M${x} 404 V346 l3 -7 3 7 V404z`} />
        ))}
      </g>
      <g className="gate-house">
        <rect x="500" y="250" width="16" height="154" fill="var(--wood-dark)" />
        <rect x="684" y="250" width="16" height="154" fill="var(--wood-dark)" />
        <Door side="l" x={516} bars="M518 380 L598 296" />
        <Door side="r" x={600} bars="M602 296 L682 380" />
        <rect x="482" y="236" width="236" height="14" rx="2" fill="var(--wood-dark)" />
        <path d="M430 244 Q520 232 600 156 Q680 232 770 244 L758 256 Q684 246 600 176 Q516 246 442 256Z" fill="var(--roof)" stroke="var(--rim)" strokeWidth="1.5" />
        <path d="M470 240 Q540 222 600 168 M730 240 Q660 222 600 168 M505 236 Q556 214 600 176 M695 236 Q644 214 600 176" stroke="var(--rim)" strokeWidth="1" fill="none" opacity=".55" />
        <path d="M596 150 h8 l-4 -10z" fill="var(--roof)" stroke="var(--rim)" />
        <circle className="lantern-glow" cx="600" cy="276" r="110" fill="url(#lg-lantern-glow)" />
        <g className="lantern">
          <path d="M600 178 V256" stroke="var(--iron)" strokeWidth="1.5" />
          <path d="M590 256h20l3 6h-26z" fill="var(--iron)" />
          <rect className="lantern-body" x="589" y="262" width="22" height="26" rx="4" fill="var(--lantern)" />
          <path d="M589 270h22M589 280h22M596 262v26M604 262v26" stroke="var(--iron)" strokeWidth="1" opacity=".7" />
          <path d="M587 288h26l-3 5h-20z" fill="var(--iron)" />
        </g>
      </g>
    </g>
  );
}

function Ground() {
  return (
    <>
      <g fill="var(--stone)" stroke="var(--rim)" strokeWidth="1">
        {HEADSTONES.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <rect y="402" width="1200" height="38" fill="var(--ground)" />
      <g className="flies">
        {FLIES.map((f, i) => (
          <circle key={i} cx={f.x} cy={f.y} r="2" style={{ animationDelay: `${f.d}s` }} />
        ))}
      </g>
    </>
  );
}

export function GateScene({ open }: { open: boolean }) {
  return (
    <div className="scene" data-open={open ? "true" : "false"} aria-hidden="true">
      <svg className="scene-svg" viewBox="0 0 1200 440" preserveAspectRatio="xMidYMax slice" focusable="false">
        <Defs />
        <Sky />
        <Land />
        <Gate />
        <Ground />
      </svg>
      <div className="fog fog-a" />
      <div className="fog fog-b" />
      <div className="fog fog-c" />
    </div>
  );
}

/** The `--fog` value: `max(0.12, (100 - health) / 100)` once a scan has started, a light mist before. */
export function fogFor(health: number, started: boolean): string {
  return (started ? Math.max(0.12, (100 - health) / 100) : 0.35).toFixed(2);
}
