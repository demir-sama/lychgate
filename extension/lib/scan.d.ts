export const SHOW_LIVING_KEY: string;
export type LensState = {
  status: "checking" | "done" | "empty" | "unreadable" | "error";
  counts: Record<string, number>;
  dead: { url: string; cls: string; reason: string; snapshotHref: string | null }[];
  total: number;
  checked: number;
  sent: number;
  error?: string;
};
export type CheckedResult = { url: string; cls: string; reason: string; snapshot?: { url: string; timestamp: string } };
export function validateResponse(body: unknown): CheckedResult[] | null;
export function runLens(deps: {
  chrome: any;
  fetch: (input: any, init?: any) => Promise<any>;
  now: number;
  tabId: number;
  showLiving?: boolean;
}): Promise<LensState>;
export function createMessageHandler(deps: {
  chrome: any;
  fetch: (input: any, init?: any) => Promise<any>;
  now: () => number;
}): (message: any, sender: any, respond: (response: unknown) => void) => boolean;
