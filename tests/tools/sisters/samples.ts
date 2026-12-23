/**
 * Boards as CircuitStudio, CircuitMaker and SOLIDWORKS PCB save them: this project's own demo board with
 * each storage under a name of 30 hexadecimal figures (made up here: the reader asks what is in a storage,
 * not what it is called) and the program's name in the header.
 */
import { binToBytes } from '../../../src/formats/text';
import { BinWriter } from '../../../src/formats/bin';
import { cfbPut, readCfb, writeCfb } from '../../../src/formats/cfb/cfb';

export type Sister = 'CircuitStudio' | 'CircuitMaker' | 'PCBWorks';

/** A name for a storage, the same one each time: other figures for each program. */
export function madeUp(program: string, storage: string): string {
  let a = 0x811c9dc5, out = '';
  for (let k = 0; out.length < 30; k++) { for (const c of `${program}/${storage}/${k}`) a = Math.imul(a ^ c.charCodeAt(0), 0x01000193) >>> 0; out += a.toString(16).padStart(8, '0'); }
  return out.slice(0, 30).toUpperCase();
}

export function asSister(board: Uint8Array, program: Sister): Uint8Array {
  const cfb = readCfb(board), head = binToBytes(`${program} PCB 6.0 Binary File`);
  for (const c of cfb.root.children) if (c.kind === 'storage' && !/Violation/.test(c.name)) c.name = madeUp(program, c.name);
  cfbPut(cfb.root, 'FileHeaderSix', new BinWriter(64).u32(head.length).u8(head.length).bytes(head).f64(5.01).finish());
  return writeCfb(cfb);
}
