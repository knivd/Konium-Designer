/**
 * Schematics and symbols in gEDA's format, of this project's own, for the tests of reading them: a clock
 * from a package of gates with its supplies by name, a second page, a filter as a block, a symbol kept in
 * the schematic itself.
 */
const T = (x: number, y: number, text: string, o: { size?: number; shown?: boolean; show?: number; angle?: number; align?: number } = {}): string => `T ${x} ${y} 5 ${o.size ?? 10} ${o.shown === false ? 0 : 1} ${o.show ?? 1} ${o.angle ?? 0} ${o.align ?? 0} ${text.split('\n').length}\n${text}`;
const C = (x: number, y: number, angle: number, mirror: number, symbol: string, attrs: string[] = [], own = ''): string => [`C ${x} ${y} 1 ${angle} ${mirror} ${symbol}`, ...(own ? ['[', own, ']'] : []), ...(attrs.length ? ['{', ...attrs, '}'] : [])].join('\n');
const N = (...p: number[]): string => Array.from({ length: p.length / 2 - 1 }, (_, i) => `N ${p.slice(2 * i, 2 * i + 4).join(' ')} 4`).join('\n');
const called = (net: string, x: number, y: number, name: string): string => `${net}\n{\n${T(x, y, `netname=${name}`)}\n}`;
const sch = (...l: string[]): string => ['v 20130925 2', ...l, ''].join('\n');

/** Two gates of one 7400 round a capacitor, one of them turned over; its supplies are nets by name. */
export const clock = (): string => sch(
  C(2000, 2000, 0, 0, '7400-1.sym', [T(2300, 2900, 'refdes=U1'), T(2300, 3100, 'device=7400', { shown: false }), T(2000, 2000, 'slot=1', { shown: false }), T(2000, 2000, 'footprint=DIP14', { shown: false })]),
  C(5000, 2000, 0, 0, '7400-1.sym', [T(5300, 2900, 'refdes=U1'), T(5000, 2000, 'slot=3', { shown: false })]),
  N(3300, 2500, 4500, 2500), N(4500, 2700, 5000, 2700), N(4500, 2300, 5000, 2300), N(4500, 2300, 4500, 2500), N(4500, 2500, 4500, 2700),
  C(3400, 3900, 0, 0, 'resistor-1.sym', [T(3600, 4200, 'refdes=R1'), T(3600, 3700, 'value=10k'), T(3400, 3900, 'footprint=0805.fp', { shown: false })]),
  N(2000, 2700, 1500, 2700, 1500, 4000, 3400, 4000), N(4300, 4000, 4500, 4000, 4500, 2700),
  C(1700, 1500, 90, 0, 'capacitor-1.sym', [T(1200, 1700, 'refdes=C1', { angle: 90 }), T(1800, 1700, 'value=100n', { angle: 90 })]),
  N(2000, 2300, 1500, 2300), C(1400, 1000, 0, 0, 'gnd-1.sym'), N(1500, 1300, 1500, 1500), N(1500, 2300, 1500, 2400),
  called(N(6300, 2500, 7000, 2500), 6500, 2550, 'CLK'),
  C(6900, 4900, 0, 1, 'vcc-1.sym'), C(6800, 3500, 90, 1, 'led-2.sym', [T(7000, 3900, 'refdes=D1')]), N(6700, 4900, 6700, 3500), N(6700, 2600, 6700, 2500),
  T(1000, 5500, 'A clock\nof two gates', { size: 20 }),
  'B 800 800 6800 5200 15 10 1 0 -1 -1 0 -1 -1 -1 -1 -1', 'H 3 20 0 0 -1 -1 1 -1 -1 -1 -1 -1 5\nM 7000,1000\nL 7300,1000\nC 7400,1000 7400,1200 7300,1200\nL 7000,1200\nz');
/** The second page: the clock's net again by its name, and a symbol that is in the schematic itself, turned. */
export const driver = (): string => sch(
  called(N(1000, 2000, 2000, 2000), 1200, 2050, 'CLK'),
  C(2000, 2300, 270, 0, 'EMBEDDEDdriver-1.sym', [T(2600, 2300, 'refdes=U2')], [
    'P 2000 2000 2300 2000 1 0 0', '{', T(2200, 2050, 'pinnumber=1'), T(2400, 2000, 'pinlabel=IN', { align: 1 }), T(2000, 2000, 'pinseq=1', { shown: false }), T(2000, 2000, 'pintype=in', { shown: false }), '}',
    'P 3400 2000 3100 2000 1 0 0', '{', T(3200, 2050, 'pinnumber=2'), T(3000, 2000, 'pinlabel=\\_OUT\\_', { align: 7 }), T(3400, 2000, 'pinseq=2', { shown: false }), T(3400, 2000, 'pintype=out', { shown: false }), '}',
    'B 2300 1700 800 600 3 10 0 0 -1 -1 0 -1 -1 -1 -1 -1', T(2300, 1500, 'net=GND:4', { shown: false }), T(2300, 1500, 'net=Vcc:3', { shown: false }), T(2300, 1500, 'refdes=U?'),
  ].join('\n')),
  N(3400, 2000, 4000, 2000), C(4000, 1900, 0, 0, 'resistor-2.sym', [T(4200, 2200, 'refdes=R2'), T(4200, 1700, 'value=1k')]), C(5200, 1500, 0, 0, 'gnd-1.sym'), N(4900, 2000, 5300, 2000, 5300, 1800));
/** gsch2pcb's file of the two. */
export const project = 'schematics clock.sch driver.sch\noutput-name clock\n';

/** A block of a resistor and a capacitor, its symbol, and a sheet with two of them. */
export const filterSymbol = (): string => ['v 20130925 2', 'B 200 0 1000 600 3 10 0 0 -1 -1 0 -1 -1 -1 -1 -1',
  'P 0 300 200 300 1 0 0', '{', T(100, 350, 'pinnumber=1', { shown: false }), T(0, 300, 'pinseq=1', { shown: false }), T(250, 300, 'pinlabel=A', { align: 1 }), '}',
  'P 1400 300 1200 300 1 0 0', '{', T(1300, 350, 'pinnumber=2', { shown: false }), T(1400, 300, 'pinseq=2', { shown: false }), T(1150, 300, 'pinlabel=B', { align: 7 }), '}',
  T(300, 700, 'refdes=F?'), T(300, 700, 'source=filter.sch', { shown: false }), ''].join('\n');
export const filterSheet = (): string => sch(
  C(1000, 2000, 0, 0, 'in-1.sym', [T(1000, 2300, 'refdes=A')]), N(1600, 2100, 2000, 2100), C(2000, 2000, 0, 0, 'resistor-1.sym', [T(2200, 2300, 'refdes=R1')]), N(2900, 2100, 3300, 2100, 4000, 2100),
  C(3500, 1200, 90, 0, 'capacitor-1.sym', [T(3000, 1400, 'refdes=C1', { angle: 90 })]), C(3200, 700, 0, 0, 'gnd-1.sym'), N(3300, 1000, 3300, 1200), C(4000, 2000, 0, 0, 'out-1.sym', [T(4000, 2300, 'refdes=B')]));
export const twoFilters = (): string => sch(
  C(2000, 2000, 0, 0, 'filter.sym', [T(2300, 2700, 'refdes=F1')]), C(4000, 2000, 0, 0, 'filter.sym', [T(4300, 2700, 'refdes=F2')]), N(3400, 2300, 4000, 2300),
  C(1000, 1000, 0, 0, 'vdc-1.sym', [T(1700, 1600, 'refdes=V1')]), N(1300, 2200, 1300, 2300, 2000, 2300), C(1200, 700, 0, 0, 'gnd-1.sym'), N(5400, 2300, 5800, 2300), C(5800, 2200, 0, 0, 'resistor-1.sym', [T(6000, 2500, 'refdes=R9')]));
export const bytesOf = (s: string): Uint8Array => new TextEncoder().encode(s);
