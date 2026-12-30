/**
 * 26.280: an example of Prompt to Gerbers says that it is one, in the panel, in the guide and at the foot of its sheet: the
 * line stands clear of the circuits, is no part of them, and a design made from somebody's own words has none.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { EXAMPLES, EXAMPLE_FOOT } from '../src/design/examples';
import { compose } from '../src/design/compose';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { compiled } from '../src/design/check';
import { loadBlockParts } from '../src/design/parts';
import { SCH_UNIT } from '../src/core/units';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';

beforeAll(() => loadBlockParts());
const nets = (file: Uint8Array) => compiled(file, 'A.SchDoc').nets.map((n) => `${n.name}: ${n.pins.map((p) => `${p.designator}-${p.pin}`).sort().join(' ')}`).sort();

describe('the examples say what they are (26.280)', () => {
  it.each(EXAMPLES.map((e) => [e.name, e] as const))('%s: once, at the foot of the sheet, under every frame', (_, e) => {
    const c = compose(e.asks, { foot: EXAMPLE_FOOT }), plain = compose(e.asks); expect(c.faults).toEqual([]);
    const doc = readSchDoc(c.file!, 'A.SchDoc'), of = (d: typeof doc) => d.objects.filter((o) => o.kind === 'text' && o.text === EXAMPLE_FOOT) as { at: { x: number; y: number } }[], foot = of(doc);
    expect(foot).toHaveLength(1); expect(of(readSchDoc(plain.file!, 'A.SchDoc'))).toHaveLength(0);
    const frames = doc.objects.filter((o) => o.kind === 'rect' && o.transparent) as { a: { y: number }; b: { y: number } }[]; expect(frames.length).toBe(c.placed.length);
    const lowest = Math.min(...frames.map((r) => Math.min(r.a.y, r.b.y))) / SCH_UNIT, y = foot[0]!.at.y / SCH_UNIT;
    expect(y).toBeGreaterThan(5); expect(lowest - y).toBeGreaterThanOrEqual(12);
    expect(c.size).toEqual([plain.size[0], plain.size[1] + 20]); expect(c.size[0]).toBeGreaterThan(20 + EXAMPLE_FOOT.length * 5);
    expect(nets(c.file!)).toEqual(nets(plain.file!));
  });
  it('the guide says it too, in the same words', () => {
    expect(EXAMPLE_FOOT).toMatch(/^An example from Konium Designer\. Please check it against your own needs/);
    expect(JSON.stringify(GUIDE)).toContain('The examples are there to learn from and build on. Check that one suits your own needs before you have it made');
  });
});
