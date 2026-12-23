/**
 * A board in gEDA PCB's format, of this project's own, for the clock of samples.ts: a package of pins, resistors
 * of one footprint lying both ways, a capacitor on the lower side, a ground polygon that some pins have a thermal
 * in, an inner layer, a drawn outline with a hole in it. In today's way of writing and in that of 2003.
 */
const mil = (v: number): string => (Math.round(v * 100)).toString();
export interface Spot { x: number; y: number; /** Quarters turned, anticlockwise as seen. */ turn: number; low?: boolean }
type Pin = { x: number; y: number; n: string; flags: string };

/** From the mark, Y down as in the file: turned anticlockwise as seen, then turned over (top to bottom) on the lower side. */
const turn = (p: { x: number; y: number }, s: Spot): { x: number; y: number } => {
  let q = p;
  for (let i = 0; i < s.turn; i++) q = { x: q.y, y: -q.x };
  return s.low ? { x: q.x, y: -q.y } : q;
};
const fl = (...f: (string | false | undefined)[]): string => `"${f.filter(Boolean).join(',')}"`;

export function smd(ref: string, value: string, s: Spot, desc = '0805.fp'): string {
  const side = s.low ? 'onsolder' : '', pad = (x: number, n: string): string => { const a = turn({ x, y: -10 }, s), b = turn({ x, y: 10 }, s); return `\tPad[${mil(a.x)} ${mil(a.y)} ${mil(b.x)} ${mil(b.y)} ${mil(35)} ${mil(20)} ${mil(41)} "" "${n}" ${fl(side, 'square')}]`; };
  const line = (x1: number, y1: number, x2: number, y2: number): string => { const a = turn({ x: x1, y: y1 }, s), b = turn({ x: x2, y: y2 }, s); return `\tElementLine [${mil(a.x)} ${mil(a.y)} ${mil(b.x)} ${mil(b.y)} 800]`; };
  const t = turn({ x: -40, y: -80 }, s);
  return [`Element[${fl(side)} "${desc}" "${ref}" "${value}" ${mil(s.x)} ${mil(s.y)} ${mil(t.x)} ${mil(t.y)} ${s.turn} 100 ${fl(side)}]`, '(', pad(-37, '1'), pad(37, '2'), line(-10, -30, 10, -30), line(-10, 30, 10, 30), line(-60, -30, -60, 30), ')'].join('\n');
}
export function dip(ref: string, value: string, s: Spot, count: number, therm: Record<string, string> = {}): string {
  const rows = count / 2, pins: Pin[] = Array.from({ length: count }, (_, i) => ({ x: i < rows ? 0 : 300, y: i < rows ? i * 100 : (count - 1 - i) * 100, n: String(i + 1), flags: i ? '' : 'square' }));
  const line = (x1: number, y1: number, x2: number, y2: number): string => { const a = turn({ x: x1, y: y1 }, s), b = turn({ x: x2, y: y2 }, s); return `\tElementLine [${mil(a.x)} ${mil(a.y)} ${mil(b.x)} ${mil(b.y)} 1000]`; };
  const t = turn({ x: 0, y: -140 }, s), c = turn({ x: 150, y: -50 }, s);
  return [`Element["" "DIP${count}" "${ref}" "${value}" ${mil(s.x)} ${mil(s.y)} ${mil(t.x)} ${mil(t.y)} ${s.turn} 100 ""]`, '(', ...pins.map((p) => { const q = turn(p, s); return `\tPin[${mil(q.x)} ${mil(q.y)} 6000 2000 6600 2800 "" "${p.n}" ${fl('edge2', p.flags, therm[p.n] && `thermal(${therm[p.n]})`)}]`; }),
    line(-50, -50, -50, rows * 100 - 50), line(-50, rows * 100 - 50, 350, rows * 100 - 50), line(350, rows * 100 - 50, 350, -50), line(-50, -50, 100, -50), line(200, -50, 350, -50), `\tElementArc [${mil(c.x)} ${mil(c.y)} 5000 5000 ${s.turn * 90} 180 1000]`, ')'].join('\n');
}
const L = (x1: number, y1: number, x2: number, y2: number, w = 10, flags = 'clearline', gap = 20): string => `\tLine[${mil(x1)} ${mil(y1)} ${mil(x2)} ${mil(y2)} ${mil(w)} ${mil(gap)} "${flags}"]`;
const V = (x: number, y: number, flags = '', extra = ''): string => `Via[${mil(x)} ${mil(y)} 3600 2000 0 2000 ${extra}"" "${flags}"]`;

/**
 * The clock's board, 2000 by 1400 thousandths, a corner cut round, without the clock's LED. Its nets are the
 * sheets' (samples.ts): GND is the lower side's polygon, joined by a thermal at U1-7, a solid one at U2-4 and
 * the via of R2-2, and C1-1's line; Vcc runs on an inner layer and up a buried via.
 */
export function clockBoard(o: { netlist?: boolean; /** With no buried via, for programs that read files up to 2009's. */ plain?: boolean } = {}): string {
  const head = ['# release: pcb 4.2.0', '', '# To read pcb files, the pcb version (or the git source date) must be >= the file version', `FileVersion[${o.plain ? 20091103 : 20170218}]`, '', 'PCB["Clock" 200000 140000]', '', 'Grid[2500.0 0 0 1]', 'PolyArea[3100.006200]', 'Thermal[0.500000]', 'DRC[800 700 800 700 1500 1000]',
    'Flags("nameonpcb,uniquename,clearnew,snappin")', 'Groups("1,c:2:3:4,s:5:6:7")', 'Styles["Signal,1000,3600,2000,1000:Power,2500,6000,3500,1000:Fat,8000,6000,3500,1000:Sig-tight,1000,2900,1200,900"]', '', "Symbol[' ' 1800]", '(', ')', "Symbol['\"' 1200]", '(', '\tSymbolLine[0 1000 0 2000 800]', ')', "Symbol['(' 1200]", '(', '\tSymbolLine[0 1500 500 1000 800]', ')'];
  const net = (n: string, style: string, ...p: string[]): string => [`\tNet("${n}" "${style}")`, '\t(', ...p.map((q) => `\t\tConnect("${q}")`), '\t)'].join('\n');
  return [...head,
    'Attribute("PCB::grid::unit" "mil")',
    V(1200, 1000, 'thermal(3S)'), V(1400, 500, '', o.plain ? '' : '0 1 '), `Via[${mil(1850)} ${mil(1250)} 12500 5000 13100 12500 "" "hole"]`,
    dip('U1', '7400', { x: 300, y: 300, turn: 0 }, 14, { 7: '3X' }), dip('U2', 'driver', { x: 1200, y: 300, turn: 0 }, 4, { 4: '3S' }),
    smd('R1', '10k', { x: 900, y: 600, turn: 0 }), smd('R2', '1k', { x: 1200, y: 700, turn: 3 }), smd('C1', '100n', { x: 150, y: 1150, turn: 3, low: true }),
    'Rat[1000 1000 1 2000 2000 0 ""]',
    'Layer(1 "component" "copper")', '(',
    L(300, 300, 300, 200), L(300, 200, 750, 200), L(750, 200, 750, 600), L(750, 600, 863, 600),
    L(300, 500, 450, 500), L(450, 500, 450, 700), L(450, 700, 600, 700), L(600, 700, 600, 800), L(600, 800, 1000, 800), L(1000, 800, 1000, 600), L(1000, 600, 937, 600),
    L(600, 900, 1050, 900), `\tArc[${mil(1050)} ${mil(850)} 5000 5000 1000 2000 90 90 "clearline"]`, L(1100, 850, 1100, 300), L(1100, 300, 1200, 300),
    L(1200, 400, 1200, 663), L(1200, 737, 1200, 1000), L(1400, 500, 1500, 400, 25), ')',
    'Layer(2 "Vcc-plane" "copper")', '(', L(600, 300, 750, 300, 25), L(750, 300, 750, 500, 25), L(750, 500, 1400, 500, 25), ')',
    'Layer(3 "unused" "copper")', '(', ')',
    'Layer(4 "solder" "copper")', '(',
    L(300, 400, 150, 400), L(150, 400, 150, 1113), L(150, 1187, 300, 1187, 25, ''),
    '\tPolygon("clearpoly")', '\t(', '\t\t[10000 10000] [190000 10000] [190000 120000] [180000 130000] [10000 130000]', '\t\tHole (', '\t\t\t[150000 100000] [170000 100000] [170000 120000] [150000 120000]', '\t\t)', '\t)',
    '\tText[60000 115000 0 100 "LOWER" "clearline,onsolder"]', ')',
    'Layer(5 "outline" "outline")', '(', L(0, 0, 2000, 0), L(2000, 0, 2000, 1400), L(2000, 1400, 100, 1400), '\tArc[10000 130000 10000 10000 1000 2000 0 90 "clearline"]', L(0, 1300, 0, 0),
    '\tArc[180000 20000 5000 5000 1000 2000 0 360 "clearline"]', ')',
    'Layer(6 "bottom side" "silk")', '(', ')',
    'Layer(7 "top side" "silk")', '(', '\tText[100000 5000 0 150 "Clock \\"A\\"" "clearline"]', L(1000, 200, 1300, 200, 8), ')',
    ...(o.netlist === false ? [] : ['NetList()', '(', net('GND', 'Power', 'U1-7', 'U2-4', 'C1-1', 'R2-2'), net('Vcc', 'Power', 'U1-14', 'U2-3'), net('CLK', 'Signal', 'U1-8', 'U2-1'), net('unnamed_net1', '(unknown)', 'U1-1', 'R1-1'), net('unnamed_net2', '(unknown)', 'C1-2', 'U1-2'), net('unnamed_net3', '(unknown)', 'U1-3', 'U1-9', 'U1-10', 'R1-2'), net('unnamed_net4', '(unknown)', 'R2-1', 'U2-2'), ')']), ''].join('\n');
}

/** As PCB of 2003 wrote it: thousandths of an inch, flags as numbers, pins from the board's corner. */
export const oldBoard = (): string => ['# release: pcb-bin 1.99j', 'PCB("Old" 1000 800)', 'Grid(25 0 0 0)', 'Cursor(10 270 0)', 'Flags(0x000000d0)', 'Groups("1,s:2,c:3:4")', 'Styles("Signal,10,40,20:Power,25,60,35")', '',
  'Via(500 400 40 20 0 20 "" 0x00000002)', 'Element(0x00 "TO92" "Q1" "BC547" 200 200 0 100 0x00)', '(', '\tPin(300 300 72 25 "" "1" 0x00000101)', '\tPin(400 300 72 25 "" "2" 0x00000001)', '\tPin(500 300 72 25 "" "3" 0x00020001)', '\tElementLine(250 250 550 250 10)', '\tElementArc(400 300 100 100 0 180 10)', '\tMark(400 300)', ')',
  'Layer(1 "solder")', '(', '\tLine(500 300 500 400 25 20 0x00000020)', ')', 'Layer(2 "component")', '(', '\tLine(500 400 700 400 10 20 0x00000020)', '\tPolygon(0x00000010)', '\t(', '\t\t(600 500) (900 500) (900 700) (600 700)', '\t)', ')', 'Layer(3 "silk")', '(', ')', 'Layer(4 "silk")', '(', '\tText(100 700 0 100 "OLD" 0x00000000)', ')',
  'NetList()', '(', '\tNet("E" "(unknown)")', '\t(', '\t\tConnect("Q1-3")', '\t)', ')', ''].join('\n');
