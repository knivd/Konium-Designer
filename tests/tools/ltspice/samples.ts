/**
 * LTspice schematics and symbols of this project's own, for the tests of reading them: a one-transistor
 * amplifier, a chain of two blocks, and a gate with a latch and an amplifier.
 */
const asc = (...lines: string[]): string => ['Version 4', 'SHEET 1 880 680', ...lines, ''].join('\r\n');
type W = [number, string];
/** A part: its symbol, place, turn, name and value, then more of its attributes. */
const part = (symbol: string, x: number, y: number, turn: string, name: string, value?: string, more: Record<string, string> = {}, windows: W[] = []): string[] =>
  [`SYMBOL ${symbol} ${x} ${y} ${turn}`, ...windows.map(([n, w]) => `WINDOW ${n} ${w}`), `SYMATTR InstName ${name}`, ...(value ? [`SYMATTR Value ${value}`] : []), ...Object.entries(more).map(([k, v]) => `SYMATTR ${k} ${v}`)];
const wire = (...p: number[]): string[] => Array.from({ length: p.length / 2 - 1 }, (_, i) => `WIRE ${p.slice(2 * i, 2 * i + 4).join(' ')}`);
const flag = (x: number, y: number, name: string, io?: string): string[] => [`FLAG ${x} ${y} ${name}`, ...(io ? [`IOPIN ${x} ${y} ${io}`] : [])];

/** An emitter-degenerated amplifier: parts turned each way, a parameter, a model of its own. */
export const preamp = (): string => asc(
  ...wire(128, 256, 192, 256), ...wire(256, 256, 320, 256), ...wire(256, 192, 256, 256), ...wire(256, 256, 256, 272), ...wire(384, 192, 384, 208), ...wire(384, 304, 384, 336), ...wire(384, 336, 464, 336), ...wire(464, 400, 464, 416), ...wire(448, 208, 512, 208), ...wire(512, 208, 512, 224),
  ...flag(0, 192, '0'), ...flag(0, 112, 'VCC'), ...flag(128, 336, '0'), ...flag(256, 112, 'VCC'), ...flag(256, 352, '0'), ...flag(384, 112, 'VCC'), ...flag(384, 416, '0'), ...flag(464, 416, '0'), ...flag(512, 208, 'OUT', 'Out'), ...flag(512, 304, '0'),
  ...part('voltage', 0, 96, 'R0', 'V1', '9', {}, [[123, '0 0 Left 0'], [39, '0 0 Left 0']]),
  ...part('voltage', 128, 240, 'R0', 'V2', 'SINE(0 10m 1k)', { Value2: 'AC 1' }, [[123, '24 124 Left 2'], [39, '0 0 Left 0']]),
  ...part('cap', 256, 240, 'R90', 'C1', '1\u00b5', {}, [[0, '0 32 VBottom 2'], [3, '32 32 VTop 2']]),
  ...part('npn', 320, 208, 'R0', 'Q1', 'KQ'),
  ...part('res', 240, 96, 'R0', 'R1', '100k'), ...part('res', 240, 256, 'R0', 'R2', '22k'), ...part('res', 368, 96, 'R0', 'R3', '{RC}'), ...part('res', 400, 432, 'R180', 'R4', '1k', {}, [[0, '36 76 Left 2'], [3, '36 40 Left 2']]),
  ...part('cap', 448, 336, 'R0', 'C3', '100\u00b5', { SpiceLine: 'Rser=0.1' }), ...part('cap', 384, 192, 'M90', 'C2', '1\u00b5'), ...part('res', 496, 208, 'R0', 'R5', '100k'),
  'TEXT 0 480 Left 2 !.tran 0 5m 0 5u\\n.ac dec 20 10 1Meg', 'TEXT 0 544 Left 2 !.param RC=4.7k', 'TEXT 0 576 Left 2 !.model KQ NPN(BF=200 IS=1e-14)', 'TEXT 320 480 Left 3 ;One transistor,\\nits emitter by-passed',
  'LINE Normal 304 464 304 592 1', 'RECTANGLE Normal 640 592 -32 448 2');

/** A block of one pole, and two of them one after the other. */
export const poleSymbol = (): string => ['Version 4', 'SymbolType BLOCK', 'RECTANGLE Normal 64 32 -64 -32', 'WINDOW 0 0 -48 Center 2', 'PIN -64 0 LEFT 8', 'PINATTR PinName IN', 'PINATTR SpiceOrder 1', 'PIN 64 0 RIGHT 8', 'PINATTR PinName OUT', 'PINATTR SpiceOrder 2', ''].join('\r\n');
export const poleSheet = (): string => asc(...wire(0, 0, 48, 0), ...wire(128, 0, 192, 0, 256, 0), ...flag(0, 0, 'IN', 'In'), ...flag(256, 0, 'OUT', 'Out'), ...flag(192, 64, '0'),
  ...part('res', 144, -16, 'R90', 'R1', '1k'), ...part('cap', 176, 0, 'R0', 'C1', '100n'));
export const chain = (): string => asc(...wire(0, 80, 0, 0, 64, 0), ...wire(192, 0, 256, 0), ...wire(384, 0, 448, 0),
  ...flag(0, 160, '0'), ...flag(448, 0, 'VO'),
  ...part('voltage', 0, 64, 'R0', 'V1', '0', { Value2: 'AC 1' }), 'SYMBOL pole 128 0 R0', 'SYMATTR InstName X1', 'SYMBOL pole 320 0 R0', 'SYMATTR InstName X2', 'TEXT 0 224 Left 2 !.ac dec 50 10 100k');

/** LTspice's own logic and universal amplifier, by the names it has for them. */
export const logicSheet = (): string => asc(
  ...flag(0, 96, '0'), ...flag(0, 16, 'A'), ...flag(96, 96, '0'), ...flag(96, 16, 'B'), ...flag(208, 32, 'A'), ...flag(208, 48, 'B'), ...flag(272, 48, 'Y'), ...flag(272, 80, 'YN'),
  ...flag(400, 48, 'A'), ...flag(400, 96, 'B'), ...flag(496, 48, 'Q'),
  ...part('voltage', 0, 0, 'R0', 'V1', 'PULSE(0 5 1m 1u 1u 1m 4m)'), ...part('voltage', 96, 0, 'R0', 'V2', 'PULSE(0 5 1.5m 1u 1u 1m 4m)'),
  ...part('Digital\\\\and', 240, 0, 'R0', 'A1', undefined, { SpiceLine: 'Vhigh=5 Td=10n' }), ...part('Digital\\\\srflop', 448, 0, 'R0', 'A2', undefined, { Value2: 'Vhigh=5' }),
  // A follower on supplies of its own
  ...flag(608, 192, '0'), ...flag(608, 112, 'P'), ...flag(608, 304, '0'), ...flag(608, 384, 'N'), ...part('voltage', 608, 96, 'R0', 'V3', '5'), ...part('voltage', 608, 288, 'R0', 'V4', '5'),
  ...wire(752, 224, 752, 304, 848, 304, 848, 240, 832, 240), ...wire(752, 224, 768, 224), ...flag(768, 256, 'Q'), ...flag(800, 208, 'P'), ...flag(800, 272, 'N'), ...flag(848, 240, 'F'),
  ...part('OpAmps\\\\UniversalOpamp2', 800, 240, 'R0', 'U1'),
  'TEXT 0 400 Left 2 !.tran 4m', 'TEXT 0 432 Left 2 !.meas tran big MAX V(Q)');
/** A maker's part, its symbol with a letter for the netlist, its model in a file. */
export const makersSymbol = (): string => ['Version 4', 'SymbolType CELL', 'LINE Normal 0 0 32 0', 'RECTANGLE Normal 96 32 32 -32', 'ARC Normal 48 -16 80 16 80 0 48 0', 'WINDOW 0 64 -40 Bottom 2', 'WINDOW 3 64 40 Top 2', 'SYMATTR Value KTEN', 'SYMATTR Prefix X', 'SYMATTR SpiceModel kten.lib', 'SYMATTR Value2 KTEN', 'SYMATTR Description A tenth of what goes in', 'PIN 0 0 NONE 0', 'PINATTR PinName _IN', 'PINATTR SpiceOrder 1', 'PIN 96 0 RIGHT 8', 'PINATTR PinName OUT', 'PINATTR SpiceOrder 2', ''].join('\n');
export const makersModel = '* a divider\n.subckt KTEN a b\nE1 b 0 a 0 0.1\n.ends\n';
export const makersSheet = (): string => asc(...flag(0, 80, '0'), ...flag(224, 80, '0'), ...wire(0, 0, 64, 0), ...wire(160, 0, 224, 0), ...flag(224, 0, 'OUT'), ...part('voltage', 0, -16, 'R0', 'V1', '10'), ...part('KTEN', 64, 0, 'R0', 'U1'), ...part('res', 208, -16, 'R0', 'R1', '1k'), 'TEXT 0 160 Left 2 !.op');

export const bytesOf = (s: string, as: 'utf-8' | 'latin1' | 'utf-16' = 'utf-8'): Uint8Array => {
  if (as === 'utf-8') return new TextEncoder().encode(s);
  if (as === 'latin1') return Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 255));
  const out = new Uint8Array(s.length * 2);
  [...s].forEach((c, i) => { out[2 * i] = c.charCodeAt(0) & 255; out[2 * i + 1] = c.charCodeAt(0) >> 8; });
  return out;
};
