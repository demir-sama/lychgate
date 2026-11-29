export const SIZES: number[];
export function encodePng(width: number, height: number, rgba: Buffer): Buffer;
export function drawIcon(size: number): Buffer;
export function iconsSource(): Record<string, string>;
