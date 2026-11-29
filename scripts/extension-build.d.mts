export function zipPath(): string;
export function collectFiles(): { name: string; data: Uint8Array }[];
export function buildExtensionZip(): Uint8Array;
export function ensureIcons(): void;
export function writeExtensionZip(): string;
export function buildFirefoxManifest<T extends Record<string, unknown>>(chrome: T): Record<string, unknown>;
export function firefoxZipPath(): string;
export function buildFirefoxZip(): Uint8Array;
export function writeFirefoxZip(): string;
