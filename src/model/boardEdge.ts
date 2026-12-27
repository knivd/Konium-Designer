/** The board's edge and its cutouts, for copper put down by the program. */
import { distToSegment, type Vec2 } from '../core/geom';
import type { PcbDocument } from './pcb';
import { ruleEnabled, ruleKind, ruleLength } from '../formats/altium/rules';

/** Whether a via's copper is nearer the board's edge or a cutout than the Board Outline Clearance lets it (off the board's own edge, where no rule says more). */
export function atBoardEdge(doc: PcbDocument): (v: { at: Vec2; diameter: number }) => boolean {
  const gaps = doc.rules.filter((r) => ruleKind(r) === 'BoardOutlineClearance' && ruleEnabled(r)).map((r) => ruleLength(r, 'GAP', '0mil')), edgeGap = Math.max(0, ...gaps);
  const rims = [doc.board.outline, ...doc.prims.flatMap((p) => (p.kind === 'region' && p.boardCutout ? [p.outline] : []))].filter((o) => o.length >= 3);
  return (v) => rims.some((o) => o.some((p, i) => distToSegment(v.at, p, o[(i + 1) % o.length]!) < v.diameter / 2 + edgeGap));
}
