export const MIN_TARGET_PX: number;
export const PALETTE: {
  background: string;
  text: string;
  ringInner: string;
  ringOuter: string;
  focus: string;
};
export type BadgeModel = {
  cls: string;
  label: string;
  glyph: string;
  aria: string;
  tip: string;
  snapshotHref: string | null;
};
export function snapshotHrefOf(snapshot: { url?: unknown } | null | undefined): string | null;
export function badgeModel(result: any, opts?: { showLiving?: boolean }): BadgeModel | null;
