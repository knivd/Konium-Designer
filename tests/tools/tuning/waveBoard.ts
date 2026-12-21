/**
 * A board of this program's own with a length tuning in the form the desktop software keeps its
 * Rounded tunings in: a wave about the track's line, in a union with its record. The tests read
 * it (tests/tuningWave233.test.ts) and the browser check opens it, written to a file by main.ts
 * beside this.
 */
import { readPcbDoc } from '../../../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../../../src/formats/altium/newBoard';
import { addNet, addPrimRecords, addTracks } from '../../../src/model/pcbEdit';
import { L } from '../../../src/model/layers';
import type { PcbDocument } from '../../../src/model/pcb';
import { setUnionMeta } from '../../../src/model/unions';
import { pieceRecords } from '../../../src/model/tuning';
import { wavePieces, writeSmartTuning } from '../../../src/model/tuningWave';
import { mil } from '../../../src/core/units';

const M = (x: number, y: number) => ({ x: mil(x), y: mil(y) });
export const W = mil(10), GAP = mil(20), PITCH = GAP + W;

/** A tuning's record in the desktop software's form, before its pieces and its box are written into it. */
export const waveRecord = (u: number, style = 2, clip = true) => `|SELECTION=FALSE|LAYER=TOP|LOCKED=TRUE|POLYGONOUTLINE=FALSE|USERROUTED=TRUE|KEEPOUT=FALSE|UNIONINDEX=${u}|X1=0mil|Y1=0mil|X2=0.0001mil|Y2=0.0001mil`
  + `|ROTATION= 0.00000000000000E+0000|UNIONTYPE=4|FUNIONINDEX=${u}|X1=0mil|Y1=0mil|PLACEHOLDERX=0mil|PLACEHOLDERY=0mil|PRIMITIVESLOCKED=TRUE|ALIGNMENT=0|MIRROR=FALSE`
  + '|LINE0.X1=0mil|LINE0.Y1=0mil|LINE0.X2=0mil|LINE0.Y2=0mil|LINE0.WIDTH=10mil|SX=0mil|SY=0mil|EX=0mil|EY=0mil|ACCORDIONLENGTH=0mil|NETNAME=A'
  + `|GAP=20mil|STYLE=${style}|AMPLITUDE=100mil|TOLERANCE=100mil|TARGETLENGTHMODE=2|AMPLITUDEINCREMENT=10mil|GAPINCREMENT=10mil|CLIPTOTARGETLENGTH=${clip ? 'TRUE' : 'FALSE'}`
  + '|MITTERRADIUSRATIO=0.000000|TUNEDOBJECT=A|TARGETLENGTH=999990000|ISSHAPEBASED=TRUE|MAINCONTOURVERTEXCOUNT=4';

/**
 * A board with a net A whose straight track from (1000, 2000) to (5000, 2000) has a wave tuning
 * from 2000 to 3500 in it, as the desktop software leaves one: the wave in a union with its
 * record, the straight track going on at both ends outside it.
 */
export function wavedBoard(o: { clip?: boolean; lead?: number } = {}): { doc: PcbDocument; u: number } {
  const doc = readPcbDoc(newPcbDocBytes('Wave.PcbDoc'), 'Wave.PcbDoc');
  for (const name of ['A', 'B', 'C']) addNet(doc, name).apply();
  addTracks(doc, [{ layer: L.TOP, a: M(1000, 2000), b: M(2000, 2000), width: W, net: 0 }, { layer: L.TOP, a: M(3500, 2000), b: M(5000, 2000), width: W, net: 0 }]).apply();
  const u = 7, s = M(2000, 2000), e = M(3500, 2000);
  const { pieces } = wavePieces(s, e, PITCH, { anchor: 'start', keep: o.lead ?? PITCH, side: -1 });
  addPrimRecords(doc, pieceRecords(doc, { layer: L.TOP, width: W, net: 0 }, pieces, u)).apply();
  const rec = writeSmartTuning(waveRecord(u, 2, o.clip ?? true), { s, e, width: W, pieces, gap: GAP, amplitude: mil(100), netLength: 0 });
  setUnionMeta(doc, [{ index: u, name: 'Interactive Length Tunings' }], [rec]).apply();
  return { doc, u };
}
