/**
 * The starter library's files (R22), made on the spot from the table of packages and the symbols:
 * the symbol libraries by kind of part, and one footprint library. Nothing of it is stored: the
 * same table gives the same libraries at every start.
 */
import { writeSchLib } from '../../formats/altium/schlib';
import { writePcbLib } from '../../formats/altium/pcblib';
import type { SymbolStyle } from '../../formats/synthetic/simLib';
import { starterFootprints } from './footprints';
import { STARTER_ANALOGUE_LIB, STARTER_CONNECTORS_LIB, STARTER_DEFAULTS, STARTER_DIODES_LIB, STARTER_LOGIC_LIB, STARTER_PASSIVES_LIB, STARTER_PCB_LIB, STARTER_SWITCHES_LIB, STARTER_TRANSISTORS_LIB, analogueSymbols, connectorSymbols, diodeSymbols, logicSymbols, passiveSymbols, switchSymbols, transistorSymbols, type StarterDefaults, type StarterSymbol } from './symbols';

export interface LibraryFile { name: string; bytes: Uint8Array }
export const STARTER_SCH_LIBS = [STARTER_PASSIVES_LIB, STARTER_DIODES_LIB, STARTER_TRANSISTORS_LIB, STARTER_ANALOGUE_LIB, STARTER_LOGIC_LIB, STARTER_SWITCHES_LIB, STARTER_CONNECTORS_LIB];
export const isStarterLibrary = (name: string): boolean => name === STARTER_PCB_LIB || STARTER_SCH_LIBS.includes(name);

const sch = (symbols: StarterSymbol[]): Uint8Array => writeSchLib(symbols.map((s) => ({ libRef: s.libRef, description: s.description, parts: s.parts, bags: s.bags })));

/** The symbol libraries, in the style and with the packages a new part comes with. */
export function starterSchLibs(style: SymbolStyle = 'european', d: StarterDefaults = STARTER_DEFAULTS): LibraryFile[] {
  return [
    { name: STARTER_PASSIVES_LIB, bytes: sch(passiveSymbols(style, d)) }, { name: STARTER_DIODES_LIB, bytes: sch(diodeSymbols(d)) }, { name: STARTER_TRANSISTORS_LIB, bytes: sch(transistorSymbols(style, d)) },
    { name: STARTER_ANALOGUE_LIB, bytes: sch(analogueSymbols(style)) }, { name: STARTER_LOGIC_LIB, bytes: sch(logicSymbols(style)) },
    { name: STARTER_SWITCHES_LIB, bytes: sch(switchSymbols(style)) }, { name: STARTER_CONNECTORS_LIB, bytes: sch(connectorSymbols(style)) },
  ];
}
/** The footprint library: every package's footprint, with its 3D body. */
export const starterPcbLib = (): LibraryFile => ({ name: STARTER_PCB_LIB, bytes: writePcbLib(starterFootprints(), STARTER_PCB_LIB) });
