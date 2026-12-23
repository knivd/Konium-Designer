/**
 * A board as Allegro's Fabmaster export writes it: this project's own small design, 40 × 25 mm on three layers of
 * copper, written record by record. Lengths are given in millimetres and written in the unit asked for.
 */
type Unit = 'millimeters' | 'mils' | 'inches';
const PER: Record<Unit, [number, number]> = { millimeters: [1, 4], mils: [1 / 0.0254, 2], inches: [1 / 25.4, 6] };
const COPPER = ['TOP', 'GND_IN1', 'BOTTOM'];

const PARTS = 'REFDES!COMP_CLASS!COMP_PART_NUMBER!COMP_HEIGHT!COMP_DEVICE_LABEL!COMP_INSERTION_CODE!SYM_TYPE!SYM_NAME!SYM_MIRROR!SYM_ROTATE!SYM_X!SYM_Y!COMP_VALUE!COMP_TOL!COMP_VOLTAGE!';
const NETS = 'NET_NAME!REFDES!PIN_NUMBER!PIN_NAME!PIN_GROUND!PIN_POWER!';
const PADS = 'PAD_NAME!REC_NUMBER!LAYER!FIXFLAG!VIAFLAG!PADSHAPE1!PADWIDTH!PADHGHT!PADXOFF!PADYOFF!PADFLASH!PADSHAPENAME!TRELSHAPE1!TRELWIDTH!TRELHGHT!TRELXOFF!TRELYOFF!TRELFLASH!TRELSHAPENAME!APADSHAPE1!APADWIDTH!APADHGHT!APADXOFF!APADYOFF!APADFLASH!APADSHAPENAME!';
const DATA = 'GRAPHIC_DATA_NAME!GRAPHIC_DATA_NUMBER!RECORD_TAG!GRAPHIC_DATA_1!GRAPHIC_DATA_2!GRAPHIC_DATA_3!GRAPHIC_DATA_4!GRAPHIC_DATA_5!GRAPHIC_DATA_6!GRAPHIC_DATA_7!GRAPHIC_DATA_8!GRAPHIC_DATA_9!';

export function fab(o: { unit?: Unit; crlf?: boolean } = {}): string {
  const unit = o.unit ?? 'millimeters', [k, places] = PER[unit], n = (v: number): string => (v * k).toFixed(places), out: string[] = []; let seq = 100;
  const list = (fields: string): void => { out.push(`A!${fields}`, `J!C:/work/lamp.brd!Tue Dec 22 10:00:00 2026!${n(0)}!${n(0)}!${n(60)}!${n(40)}!0.0001!${unit}!LAMP!62.000000 mil!3!UP TO DATE!`); };
  const rec = (...v: (string | number)[]): void => { out.push(`S!${v.join('!')}!`); };
  type P = [number, number]; type Step = P | { c: P; to: P; cw?: boolean };
  /** A shape's edge or a line of corners: `ring` numbers a shape's edge (0) and its voids. */
  const path = (before: string[], after: string[], from: P, steps: Step[], width: number, ring?: number, id = ++seq): number => {
    let at = from, i = 0;
    for (const s of steps) {
      const tag = `${id} ${++i + (ring ?? 0) * 50}${ring === undefined ? '' : ` ${ring}`}`, to = Array.isArray(s) ? s : s.to;
      if (Array.isArray(s)) rec(...before, 'LINE', 257, tag, n(at[0]), n(at[1]), n(to[0]), n(to[1]), n(width), '', '', '', '', ...after);
      else rec(...before, 'ARC', 256, tag, n(at[0]), n(at[1]), n(to[0]), n(to[1]), n(s.c[0]), n(s.c[1]), n(Math.hypot(at[0] - s.c[0], at[1] - s.c[1])), n(width), s.cw ? 'CLOCKWISE' : 'COUNTERCLOCKWISE', ...after);
      at = to;
    }
    return id;
  };
  const box = (x0: number, y0: number, x1: number, y1: number): [P, Step[]] => [[x0, y0], [[x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
  const text = (before: string[], after: string[], at: P, turn: number, mirror: boolean, just: string, words: string): void => rec(...before, 'TEXT', 260, `${++seq} 1`, n(at[0]), n(at[1]), turn.toFixed(3), mirror ? 'YES' : 'NO', just, `2 0 ${n(1)} ${n(0.75)} 0.000 ${n(0.25)} ${n(1.25)} ${n(0.15)}`, words, '', '', ...after);

  /* parts */
  list(PARTS);
  rec('R1', 'DISCRETE', '', '', 'RES-10K', '', 'PACKAGE', 'RES0805', 'NO', '90.000', n(10), n(10), '10k', '', '');
  rec('U1', 'IC', 'LM555', '', '', '', 'PACKAGE', 'SO4', 'YES', '30.000', n(24), n(12), 'LM555', '', '');
  rec('J1', 'IO', '', '', '', '', 'PACKAGE', 'JACK2', 'NO', '0.000', n(4), n(18), 'DC 5V', '', '');
  list(NETS);
  for (const [net, ref, pin] of [['VCC', 'J1', '1'], ['GND', 'J1', '2'], ['VCC', 'R1', '1'], ['OUT', 'R1', '2'], ['OUT', 'U1', '1'], ['GND', 'U1', '2'], ['VCC', 'U1', '3']]) rec(net!, ref!, pin!, pin!, '', '');
  list('CLASS!SUBCLASS!');
  for (const s of COPPER) rec('ETCH', s);

  /* pads: name, hole, plated, copper, mask, paste */
  list(PADS);
  const none = `!${n(0)}!${n(0)}!${n(0)}!${n(0)}!!`;
  const pad = (name: string, hole: { d: number; w?: number; h?: number; plated?: boolean } | undefined, on: Partial<Record<string, [string, number, number, number?, number?]>>): void => {
    let i = 0;
    for (const l of ['TOP', 'internal_pad_def', 'GND_IN1', 'BOTTOM', '~TSM', '~BSM', '~TPM', '~BPM']) { const s = on[l]; rec(name, String(++i).padStart(5, '0'), l, 'f', hole ? '' : 'v', s ? `${s[0]}!${n(s[1])}!${n(s[2])}!${n(s[3] ?? 0)}!${n(s[4] ?? 0)}!!` : none, ...(l.startsWith('~') ? ['', '', '', '', '', '', '', '', '', '', '', '', '', ''] : [none, none])); }
    rec(name, String(++i).padStart(5, '0'), '~DRILL', 'f', '', n(hole?.d ?? 0), n(hole?.w ?? hole?.d ?? 0), n(hole?.h ?? hole?.d ?? 0), n(0), n(0), 'CIRCLE', hole?.plated === false ? 'N' : 'P', '', 'n', '', '', '', '', '', hole ? (hole.w ? 'OVAL SLOT' : 'CIRCLE_DRILL') : 'NONE', '', n(0), n(0), '', '', '');
  };
  const through = (shape: string, w: number, h: number): Record<string, [string, number, number]> => ({ TOP: [shape, w, h], internal_pad_def: [shape, w, h], GND_IN1: [shape, w, h], BOTTOM: [shape, w, h], '~TSM': [shape, w + 0.1, h + 0.1], '~BSM': [shape, w + 0.1, h + 0.1] });
  pad('SMD_1X1.2', undefined, { TOP: ['RECTANGLE', 1, 1.2], '~TSM': ['RECTANGLE', 1.1, 1.3], '~TPM': ['RECTANGLE', 0.9, 1.1] });
  pad('RR_2X0.6', undefined, { TOP: ['ROUNDED_RECT', 2, 0.6], '~TSM': ['ROUNDED_RECT', 2.1, 0.7], '~TPM': ['ROUNDED_RECT', 2, 0.6] });
  pad('TAB', undefined, { TOP: ['SHAPE', 3, 2], '~TSM': ['SHAPE', 3, 2], '~TPM': ['SHAPE', 3, 2] });
  pad('SLOT_1X2.5', { d: 1, w: 1, h: 2.5 }, through('OBLONG_Y', 2, 3.5));
  pad('NPTH3', { d: 3, plated: false }, {});
  pad('VIA_0.6', { d: 0.3 }, { TOP: ['CIRCLE', 0.6, 0.6], internal_pad_def: ['CIRCLE', 0.6, 0.6], GND_IN1: ['CIRCLE', 0.6, 0.6], BOTTOM: ['CIRCLE', 0.6, 0.6] });

  /* the parts' drawings, as they lie on the board: U1 turned over from left to right first and then turned */
  const back = (x: number, y: number): P => { const g = Math.PI / 6; return [24 - x * Math.cos(g) - y * Math.sin(g), 12 - x * Math.sin(g) + y * Math.cos(g)]; };
  list(`${DATA}SUBCLASS!SYM_NAME!REFDES!`);
  for (const sub of ['SILKSCREEN_TOP', 'ASSEMBLY_TOP']) path([], [sub, 'RES0805', 'R1'], ...box(9.2, 8.4, 10.8, 11.6), sub === 'ASSEMBLY_TOP' ? 0 : 0.15);
  rec('RECTANGLE', 259, `${++seq} 1`, n(9), n(8), n(11), n(12), 1, '', '', '', '', 'PLACE_BOUND_TOP', 'RES0805', 'R1');
  path([], ['SILKSCREEN_BOTTOM', 'SO4', 'U1'], back(-1.5, -2), [back(1.5, -2), back(1.5, 2), back(-1.5, 2), back(-1.5, -2)], 0.15);
  path([], ['PASTEMASK_BOTTOM', 'SO4', 'U1'], back(-0.5, -0.5), [back(0.5, -0.5), back(0.5, 0.5), back(-0.5, 0.5), back(-0.5, -0.5)], 0, 0);
  path([], ['SILKSCREEN_TOP', 'JACK2', 'J1'], ...box(1, 14.5, 7, 23), 0.15);
  text([], ['PIN_NUMBER', 'JACK2', 'J1'], [4, 18], 0, false, 'CENTER', '1');

  /* pins */
  list('SYM_NAME!SYM_MIRROR!PIN_NAME!PIN_NUMBER!PIN_X!PIN_Y!PAD_STACK_NAME!REFDES!PIN_ROTATION!TEST_POINT!');
  const pin = (sym: string, ref: string, m: string, des: string, at: P, stack: string, turn: number): void => rec(sym, m, des, des, n(at[0]), n(at[1]), stack, ref, turn.toFixed(3), '');
  pin('RES0805', 'R1', 'NO', '1', [10, 9], 'SMD_1X1.2', 0); pin('RES0805', 'R1', 'NO', '2', [10, 11], 'SMD_1X1.2', 0);
  pin('SO4', 'U1', 'YES', '1', back(-2.7, 1.27), 'RR_2X0.6', 0); pin('SO4', 'U1', 'YES', '2', back(-2.7, -1.27), 'RR_2X0.6', 0); pin('SO4', 'U1', 'YES', '3', back(2.7, 0), 'TAB', 90);
  pin('JACK2', 'J1', 'NO', '1', [4, 18], 'SLOT_1X2.5', 0); pin('JACK2', 'J1', 'NO', '2', [4, 22], 'SLOT_1X2.5', 90);
  pin('HOLE3', '', 'NO', '', [36, 21], 'NPTH3', 0);
  list('VIA_X!VIA_Y!PAD_STACK_NAME!NET_NAME!TEST_POINT!VIA_MIRROR!');
  rec(n(14), n(11), 'VIA_0.6', 'OUT', '', 'NO'); rec(n(30), n(5), 'VIA_0.6', 'GND', '', 'NO');

  /* the board */
  list(`CLASS!SUBCLASS!${DATA}NET_NAME!`);
  const on = (cls: string, sub: string, net: string, from: P, steps: Step[], width: number, ring?: number, id?: number): number => path([cls, sub], [net], from, steps, width, ring, id);
  on('ETCH', 'TOP', 'OUT', [10, 11], [[13, 11], { c: [13, 11.5], to: [13.5, 11.5] }], 0.25);
  on('ETCH', 'TOP', 'VCC', [4, 18], [[4, 9], [10, 9]], 0.4);
  on('ETCH', 'BOTTOM', 'OUT', [14, 11], [[14, 15], back(-2.7, 1.27)], 0.25);
  // A dynamic shape with a cut-out made by hand; the copper it is poured with, holes for the via, the cut-out and the socket's other pin
  const edge = on('BOUNDARY', 'GND_IN1', '', ...box(1, 1, 39, 24), 0, 0), hole: [P, Step[]] = [[14.6, 11], [{ c: [14, 11], to: [13.4, 11], cw: true }, { c: [14, 11], to: [14.6, 11], cw: true }]];
  on('BOUNDARY', 'GND_IN1', '', ...box(20, 18, 24, 21), 0, 1, edge);
  const poured = on('ETCH', 'GND_IN1', 'GND', ...box(1, 1, 39, 24), 0, 0);
  on('ETCH', 'GND_IN1', 'GND', ...hole, 0, 1, poured); on('ETCH', 'GND_IN1', 'GND', ...box(20, 18, 24, 21), 0, 2, poured); on('ETCH', 'GND_IN1', 'GND', ...box(2.6, 15.8, 5.4, 20.2), 0, 3, poured);
  // A shape of its own
  on('ETCH', 'TOP', 'GND', ...box(28, 3, 33, 7), 0, 0);
  on('BOARD GEOMETRY', 'DESIGN_OUTLINE', '', [0, 0], [[40, 0], [40, 22], { c: [37, 22], to: [37, 25] }, [0, 25], [0, 0]], 0, 0);
  on('BOARD GEOMETRY', 'OUTLINE', '', ...box(0, 0, 40, 25), 0);
  on('BOARD GEOMETRY', 'CUTOUT', '', ...box(30, 14, 34, 17), 0, 0);
  on('ROUTE KEEPOUT', 'TOP', '', ...box(35, 1, 39, 5), 0, 0); on('VIA KEEPOUT', 'ALL', '', ...box(35, 6, 39, 9), 0, 0); on('PACKAGE KEEPOUT', 'ALL', '', ...box(35, 10, 39, 13), 0, 0);
  rec('ROUTE KEEPOUT', 'BOTTOM', 'RECTANGLE', 259, `${++seq} 1`, n(1), n(1), n(3), n(3), 1, '', '', '', '', '');
  text(['BOARD GEOMETRY', 'SILKSCREEN_TOP'], [''], [15, 22], 0, false, 'CENTER', 'LAMP 1');
  text(['REF DES', 'SILKSCREEN_TOP'], [''], [8, 10], 90, false, 'LEFT', 'R1'); text(['REF DES', 'ASSEMBLY_TOP'], [''], [10, 10], 0, false, 'CENTER', 'R1');
  text(['REF DES', 'SILKSCREEN_BOTTOM'], [''], [24, 16], 0, true, 'LEFT', 'U1'); text(['REF DES', 'SILKSCREEN_TOP'], [''], [1, 13], 0, false, 'LEFT', 'J1');
  text(['COMPONENT VALUE', 'ASSEMBLY_TOP'], [''], [10, 7], 0, false, 'LEFT', '10k');
  path(['MANUFACTURING', 'NCLEGEND-1-3'], [''], [2, 30], [[20, 30]], 0.1); rec('MANUFACTURING', 'NCLEGEND-1-3', 'OCTAGON', 3, `${++seq} 1`, n(4), n(32), n(2), n(2), 0, '', '', '', '', '');
  rec('DRAWING FORMAT', 'DRAWING_ORIGIN', 'CROSS', 4, `${++seq} 1`, n(0), n(0), n(1), n(1), 0, '', '', '', '', '');

  /* pads with a shape of their own, for each pin that has one */
  list(`SUBCLASS!PAD_SHAPE_NAME!${DATA}PAD_STACK_NAME!REFDES!PIN_NUMBER!`);
  const shape = (sub: string, stack: string, des: string, l: P[]): void => { path([sub, 'FIG_SHAPE'], [stack, 'U1', des], l[0]!, [...l.slice(1), l[0]!], 0, 0); };
  // (the tab's corner is cut off: turned by 90° in its part, then as the part lies)
  const tab: P[] = [[-1.5, -1], [1.5, -1], [1.5, 0.4], [0.9, 1], [-1.5, 1]];
  for (const sub of ['BOTTOM', 'SOLDERMASK_BOTTOM', 'PASTEMASK_BOTTOM']) shape(sub, 'TAB', '3', tab.map(([x, y]) => back(2.7 - y, x)));
  for (const [des, y0] of [['1', 1.27], ['2', -1.27]] as const) {
    // A rounded rectangle, 2 × 0.6 with corners of 0.2
    const at = (x: number, y: number): P => back(-2.7 + x, y0 + y), q = (sx: number, sy: number, ex: number, ey: number, cx: number, cy: number): [P, Step] => [at(sx, sy), { c: at(cx, cy), to: at(ex, ey), cw: true }], [p0, a0] = q(-0.8, -0.3, -0.8, -0.3, 0, 0);
    void a0;
    path(['BOTTOM', 'FIG_SHAPE'], ['RR_2X0.6', 'U1', des], p0, [at(0.8, -0.3), q(0, 0, 1, -0.1, 0.8, -0.1)[1], at(1, 0.1), q(0, 0, 0.8, 0.3, 0.8, 0.1)[1], at(-0.8, 0.3), q(0, 0, -1, 0.1, -0.8, 0.1)[1], at(-1, -0.1), q(0, 0, -0.8, -0.3, -0.8, -0.1)[1]], 0, 0);
  }
  return out.join(o.crlf ? '\r\n' : '\n') + '\n';
}
