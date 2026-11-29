import type { ReactElement } from "react";

// 1200 x 630 preview scene. Shapes and text only: no network, no external font.
// Colours are the haunted-design.md tokens.
const SKY_TOP = "#090b14";
const SKY_BOTTOM = "#171d33";
const INK = "#ece7dc";
const LANTERN = "#f5b94a";

const abs = (o: Record<string, string | number>) => ({ position: "absolute" as const, display: "flex", ...o });

function Tombstone({ left, height, width }: { left: number; height: number; width: number }) {
  return <div style={abs({ left, bottom: 110, width, height, background: INK, opacity: 0.75, borderTopLeftRadius: width / 2, borderTopRightRadius: width / 2 })} />;
}

export function SiteImage(): ReactElement {
  return (
    <div style={{ width: 1200, height: 630, display: "flex", position: "relative", background: `linear-gradient(180deg, ${SKY_TOP}, ${SKY_BOTTOM})`, color: INK }}>
      {/* moon */}
      <div style={abs({ left: 940, top: 70, width: 110, height: 110, borderRadius: 55, background: INK, opacity: 0.9 })} />
      {/* lantern glow */}
      <div style={abs({ left: 770, top: 215, width: 260, height: 260, borderRadius: 130, background: LANTERN, opacity: 0.18 })} />
      {/* gate: posts, roof, lantern */}
      <div style={abs({ left: 830, top: 300, width: 24, height: 220, background: INK, opacity: 0.85 })} />
      <div style={abs({ left: 946, top: 300, width: 24, height: 220, background: INK, opacity: 0.85 })} />
      <div style={abs({ left: 810, top: 270, width: 180, height: 34, background: INK, opacity: 0.95, borderRadius: 4 })} />
      <div style={abs({ left: 872, top: 330, width: 56, height: 80, background: LANTERN, borderRadius: 10 })} />
      <div style={abs({ left: 898, top: 305, width: 4, height: 25, background: INK })} />
      {/* tombstones */}
      <Tombstone left={650} height={110} width={70} />
      <Tombstone left={1040} height={140} width={80} />
      <Tombstone left={1130} height={90} width={56} />
      {/* ground */}
      <div style={abs({ left: 0, bottom: 0, width: 1200, height: 110, background: SKY_TOP })} />
      {/* text */}
      <div style={abs({ left: 70, top: 130, flexDirection: "column", width: 640 })}>
        <div style={{ display: "flex", fontSize: 84, fontWeight: 700, color: LANTERN }}>Lychgate</div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 52, lineHeight: 1.2 }}>Every dead link, and how it died.</div>
      </div>
    </div>
  );
}
