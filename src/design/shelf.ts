/** The user's own blocks beside the program's (src/design/own.ts puts them here): kept apart, as the Konium service's Worker reads the catalogue without them. */
import type { Block } from './block';
const own = new Map<string, Block>();
export const ownBlock = (id: string): Block | undefined => own.get(id);
export const ownBlockList = (): Block[] => [...own.values()];
export function setOwnBlockList(l: Block[]): void { own.clear(); for (const b of l) own.set(b.id, b); }
