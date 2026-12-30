/** The user's own circuit blocks, made from datasheets: kept in this browser, and known to Prompt to Gerbers from the moment they are asked for. */
import { signal } from '@preact/signals';
import type { OwnBlock } from '../design/own';
import { dropBlock, loadBlocks, storeBlock } from '../platform/blockStore';

export const ownBlocks = signal<OwnBlock[]>([]);
const sorted = (l: OwnBlock[]): OwnBlock[] => [...l].sort((a, b) => a.data.title.localeCompare(b.data.title, 'en', { sensitivity: 'base' }));
const use = async (l: OwnBlock[]): Promise<void> => { await (await import('../design/own')).useOwnBlocks(l); ownBlocks.value = sorted(l); };
let started: Promise<void> | null = null;
/** What was kept in earlier sessions, once. */
export const restoreBlocks = (): Promise<void> => (started ??= loadBlocks().then((l) => (l.length ? use([...l, ...ownBlocks.value.filter((b) => !l.some((x) => x.data.id === b.data.id))]) : undefined)));
/** A block of its id there already is replaced. */
export async function keepBlock(b: OwnBlock): Promise<void> { await restoreBlocks(); await use([...ownBlocks.value.filter((x) => x.data.id !== b.data.id), b]); void storeBlock(b).catch(() => { /* a browser that keeps nothing: it stays for the session */ }); }
export async function removeBlock(id: string): Promise<void> { await use(ownBlocks.value.filter((x) => x.data.id !== id)); void dropBlock(id).catch(() => { /* nothing kept */ }); }
/** The parts being worked on made known to the drawing beside those of the kept blocks. */
export async function readyParts(part?: OwnBlock['part']): Promise<void> { await restoreBlocks(); const own = await import('../design/own'); await own.withParts([...ownBlocks.value.map((b) => b.part).filter((p) => p.record.mpn !== part?.record.mpn), ...(part ? [part] : [])]); }
