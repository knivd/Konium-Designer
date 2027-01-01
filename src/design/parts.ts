/**
 * The library parts the circuit blocks are made of, which the program carries (so that a sheet is made without a connection):
 * their symbols and their footprints as two library files, taken from the parts library by tests/tools/blockParts.ts and packed
 * into the page at build time (vite.config.ts, virtual:blockparts). Unpacked once, when they are first needed.
 */
import { inflateRawSync } from '../formats/inflate';
import type { PropertyBag } from '../formats/altium/props';
import { readPcbLib, type FootprintDef, type PcbLibrary } from '../formats/altium/pcblib';
import { readSchLib } from '../formats/altium/schlib';

export const BLOCK_LIB = 'Circuit Blocks';
export interface LibSymbol { libRef: string; bags: PropertyBag[] }
let symbols: Map<string, LibSymbol> | null = null, pcb: PcbLibrary | null = null;

/** Gets the parts ready. The sheet drawing (src/design/draw.ts) needs it done once. */
export async function loadBlockParts(): Promise<void> {
  if (symbols) return;
  const packed = await import('virtual:blockparts'), open = (t: string): Uint8Array => inflateRawSync(Uint8Array.from(atob(t), (c) => c.charCodeAt(0)));
  pcb = readPcbLib(open(packed.pcblib), `${BLOCK_LIB}.PcbLib`);
  symbols = new Map((readSchLib(open(packed.schlib), `${BLOCK_LIB}.SchLib`).symbols as unknown as LibSymbol[]).map((s) => [s.libRef, s]));
}
/** The parts of blocks of one's own (src/design/own.ts), beside those the program carries. */
export interface OwnPart { mpn: string; symbol: LibSymbol; footprint: FootprintDef }
let ownParts = new Map<string, OwnPart>();
export const setOwnParts = (l: OwnPart[]): void => { ownParts = new Map(l.map((p) => [p.mpn, p])); };
export const ownPartOf = (mpn: string): OwnPart | undefined => ownParts.get(mpn);
export const ownFootprintOf = (name: string): FootprintDef | undefined => [...ownParts.values()].find((p) => p.footprint.name === name)?.footprint;
const ready = <T>(v: T | null): T => { if (!v) throw new Error('The blocks\' parts are not unpacked yet'); return v; };
export const blockSymbol = (mpn: string): LibSymbol | undefined => ready(symbols).get(mpn);
/** The symbols of all of them, each naming its footprint. */
export const blockSymbols = (): LibSymbol[] => [...ready(symbols).values()];
export const blockFootprints = (): PcbLibrary => ready(pcb);
