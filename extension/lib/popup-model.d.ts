export function chipModel(counts: Record<string, number> | null | undefined): { cls: string; label: string; count: number }[];
export function deadList<T extends { url: string; cls: string }>(dead: T[]): T[];
export function mirrorHref(origin: string, timestamp: string, url: string): string;
export function truncate(s: unknown, n: number): string;
export function parseTabId(search: unknown): number | null;
export function mirrorButton(
  item: { url: string; snapshotHref?: string | null },
  available?: boolean,
): { label: string; href: string } | null;
