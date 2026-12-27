/**
 * How each circuit block is laid out: which of its parts the others gather round, which stand at the board's edge, and which
 * must be close to which pin, the closest first (mm). What the makers ask of a layout is in here, so that a board made of
 * blocks needs nobody to plan it: src/design/board.ts joins these to a plan for the whole board.
 */
import type { Values } from './block';

/** The side of a board a part looks out from: where supplies come in, where loads and wires go out, headers and buttons, the sky (an antenna). */
export type Side = 'in' | 'out' | 'io' | 'sky';
export interface BlockLayout {
  main: string;
  edges?: { parts: string[]; side: Side; /** The rest of the block stands where it is drawn to, not at the edge with them. */ loose?: boolean };
  /** A part, the pin ("U1.3") or part ("Y1") it stands by, and how near. */
  near: [string, string, number][];
  /** Millimetres kept free round the main part, for the vias of its many fine pins. */
  room?: number;
  /** Millimetres between the main part and the block's own connectors, where parts stand between them. */
  off?: number;
  /** Nets that carry a supply's amperes under a name of their own: the net, and the rail whose amperes they are ('@out': what the block gives; '@amps': its own choice of that name). */
  carries?: Record<string, string>;
  /** Nets to be routed first, short and on the parts' own side. */
  short?: string[];
  /** What is written on the board beside a contact ("J1.1") or a part ("SW1"); '@title' is the block's title, '@net' the net's name. */
  marks?: Record<string, string>;
  /** It heats or disturbs what is beside it; it feels heat. */
  hot?: string; feels?: string;
}
type Near = [string, string, number];
type Of = BlockLayout | ((v: Values, refs: Set<string>) => BlockLayout);
/** Every connector of a header, in their order. */
const connectors = (refs: Set<string>): string[] => [...refs].filter((r) => /^J\d/.test(r));

export const LAYOUTS: Record<string, Of> = {
  'usb-c': { main: 'J1', edges: { parts: ['J1'], side: 'in' }, near: [['D1', 'J1', 3], ['R1', 'J1.A5', 4], ['R2', 'J1.B5', 4], ['C1', 'J1.A4B9', 5]] },
  'dc-in': (_v, refs) => ({ main: refs.has('Q1') ? 'Q1' : 'D1', edges: { parts: ['J1'], side: 'in' }, near: [['F1', 'J1.1', 6], ['D2', refs.has('Q1') ? 'Q1.2' : 'D1.1', 5], ['C1', 'D2.1', 6], ...(refs.has('Q1') ? [['R1', 'Q1.1', 4] as [string, string, number]] : [])], carries: { INPUT: '@out', FUSED: '@out' }, marks: { 'J1.1': '+', 'J1.2': 'GND', J1: '@supply' } }),
  'ldo-3v3': { main: 'U1', near: [['C1', 'U1.1', 2], ['C2', 'U1.5', 2]], hot: 'U1' },
  'buck-28v': { main: 'U1', near: [['C3', 'U1.3', 1.5], ['C4', 'U1.6', 2], ['L1', 'U1.2', 4], ['C2', 'U1.3', 3.5], ['C1', 'U1.3', 6], ['R2', 'U1.4', 3], ['R1', 'U1.4', 4], ['C5', 'R1', 1], ['C6', 'L1.2', 4], ['C7', 'L1.2', 6]], carries: { SW: '@out' }, short: ['SW', 'BOOT', 'FB'], hot: 'L1' },
  'buck-40v': { main: 'U1', near: [['C3', 'U1.2', 2], ['C4', 'U1.1', 2], ['D1', 'U1.8', 4], ['L1', 'U1.8', 7], ['C2', 'U1.2', 4], ['C1', 'U1.2', 7], ['R2', 'U1.5', 3], ['R1', 'U1.5', 4], ['R3', 'U1.4', 3], ['C8', 'U1.6', 3], ['C6', 'L1.2', 4], ['C7', 'L1.2', 7]], carries: { SW: '@out' }, short: ['SW', 'BOOT', 'FB'], hot: 'L1' },
  'buck-5v': { main: 'U1', near: [['C1', 'U1.4', 2], ['L1', 'U1.3', 3], ['R2', 'U1.5', 3], ['R1', 'U1.5', 3], ['C3', 'R1', 1], ['C2', 'L1.2', 3]], carries: { SW: '@out' }, short: ['SW', 'FB'], hot: 'L1' },
  'charger-li': { main: 'U1', edges: { parts: ['J1'], side: 'in', loose: true }, near: [['C1', 'U1.1', 2.5], ['C2', 'U1.10', 2.5], ['R1', 'U1.2', 4], ['R2', 'U1.4', 4], ['R3', 'U1.9', 4], ['R4', 'U1.8', 6], ['R5', 'U1.5', 6], ['D1', 'R4', 1], ['D2', 'R5', 1]], hot: 'U1', marks: { 'J1.1': '+', 'J1.2': '-' } },
  'mcu-stm32g431': (_v, refs) => ({ main: 'U1', edges: refs.has('J1') ? { parts: ['J1'], side: 'io', loose: true } : undefined,
    near: ([['C1', 'U1.24', 2], ['C2', 'U1.36', 2], ['C3', 'U1.48', 2], ['C5', 'U1.1', 2], ['C7', 'U1.21', 2], ['C9', 'U1.20', 2], ['C6', 'U1.21', 4], ['C8', 'U1.20', 4], ['Y1', 'U1.5', 4], ['C11', 'Y1.1', 1.5], ['C12', 'Y1.3', 1.5]] as [string, string, number][]).filter(([r]) => refs.has(r)), short: ['OSC_IN', 'OSC_OUT'], marks: refs.has('J1') ? Object.fromEntries([1, 2, 3, 4, 5].map((k) => [`J1.${k}`, '@net'])) : {} }),
  'mcu-esp32-s3': { main: 'U1', edges: { parts: ['U1'], side: 'sky' }, near: [['C2', 'U1.2', 2.5], ['C1', 'U1.2', 4.5], ['C3', 'U1.3', 4], ['R1', 'U1.3', 5], ['R2', 'U1.27', 6]], hot: 'U1', marks: { SW1: 'RESET', SW2: 'BOOT' } },
  'bus-can': (_v, refs) => ({ main: 'U1', near: ([['C1', 'U1.3', 2], ['C2', 'U1.5', 2], ['D1', 'U1.7', 6], ['R1', 'U1.7', 5], ['R2', 'U1.6', 5], ['C3', 'R1', 1.5]] as [string, string, number][]).filter(([r]) => refs.has(r)) }),
  'bus-rs485': (_v, refs) => ({ main: 'U1', near: ([['C1', 'U1.8', 2], ['R1', 'U1.2', 4], ['R2', 'U1.6', 5], ['R3', 'U1.6', 5], ['R4', 'U1.7', 5], ['D1', 'U1.6', 8]] as [string, string, number][]).filter(([r]) => refs.has(r)) }),
  'sensor-sht40': (_v, refs) => ({ main: 'U1', near: ([['C1', 'U1.3', 2], ['R1', 'U1.2', 5], ['R2', 'U1.1', 5]] as [string, string, number][]).filter(([r]) => refs.has(r)), feels: 'U1' }),
  'out-low-side': (_v, refs) => ({ main: 'Q1', edges: { parts: ['J1'], side: 'out' }, near: ([['D1', 'J1', 3], ['R1', 'Q1.1', 3], ['R2', 'Q1.1', 3]] as [string, string, number][]).filter(([r]) => refs.has(r)), carries: { LOAD: 'VLOAD' }, marks: { J1: '@title', 'J1.1': '+', 'J1.2': '-' } }),
  header: (v, refs) => ({ main: 'J1', edges: { parts: connectors(refs), side: v.kind === 'pin header' ? 'io' : 'out' }, near: [], marks: Object.fromEntries([...refs].filter((r) => /^J\d/.test(r)).flatMap((r) => (v.kind === 'pin header' ? Array.from({ length: String(v.pins).trim().split(/\s+/).length }, (_, k) => `${r}.${k + 1}`) : [`${r}.1`, `${r}.2`]).map((x) => [x, '@net']))) }),
  lamp: (v) => ({ main: 'D1', near: [['R1', 'D1', 1]], marks: { D1: v.on === 'pin' ? '@title' : String(v.net) } }),
  button: (_v, refs) => ({ main: 'SW1', edges: { parts: ['SW1'], side: 'io' }, near: refs.has('R1') ? [['R1', 'SW1', 2]] : [], marks: { SW1: '@title' } }),
  'power-share': (_v, refs) => ({ main: 'U1', near: ([['C1', 'U1.1', 2.5], ['R1', 'C1', 2], ['U2', 'U1', 3], ['C2', 'U2.1', 2.5], ['C3', 'U1.6', 4], ['R2', 'U2', 6], ['R3', 'R2', 1.5], ['C4', 'R3', 1.5]] as Near[]).filter(([r]) => refs.has(r)), carries: { VSYS: '@out' } }),
  'boost-5v': { main: 'U1', near: [['C2', 'U1.6', 2], ['C1', 'U1.3', 2.5], ['L1', 'U1.5', 3], ['R2', 'U1.1', 3], ['R1', 'U1.1', 3], ['C3', 'U1.6', 4.5]], carries: { SW: 'VIN' }, short: ['SW', 'FB'], hot: 'U1' },
  'mcu-rp2040': (_v, refs) => ({ main: 'U1', room: 0.7, edges: refs.has('J1') ? { parts: ['J1'], side: 'io', loose: true } : undefined,
    near: ([['C9', 'U1.45', 1.5], ['C8', 'U1.44', 1.5], ['C7', 'U1.43', 2], ['C6', 'U1.49', 2], ['C1', 'U1.1', 2], ['C2', 'U1.10', 2], ['C3', 'U1.22', 2], ['C4', 'U1.33', 2], ['C5', 'U1.42', 2], ['C10', 'U1.23', 2], ['C11', 'U1.50', 2], ['R4', 'U1.47', 4], ['R5', 'U1.46', 4], ['U2', 'U1.54', 5], ['C12', 'U2.8', 2], ['R1', 'U2.1', 3], ['Y1', 'U1.20', 4.5], ['C13', 'Y1.1', 1.5], ['C14', 'Y1.3', 1.5], ['R3', 'U1.21', 3], ['R2', 'U1.26', 5]] as Near[]).filter(([r]) => refs.has(r)),
    short: ['XIN', 'XTAL', 'XOUT', 'QSPI_SCLK', 'QSPI_SD0', 'QSPI_SD1', 'QSPI_SD2', 'QSPI_SD3', 'QSPI_SS'], marks: { SW1: 'BOOT', SW2: 'RESET', ...(refs.has('J1') ? { 'J1.1': '@net', 'J1.2': '@net', 'J1.3': '@net' } : {}) } }),
  'usb-serial': (_v, refs) => ({ main: 'U1', near: ([['C4', 'U1.6', 2], ['C2', 'U1.7', 2], ['C3', 'U1.6', 3.5], ['C1', 'U1.7', 3.5], ['R1', 'U1.8', 4], ['R2', 'U1.8', 4], ['R3', 'U1.9', 4], ['D1', 'U1.19', 8], ['R4', 'D1', 1.5], ['D2', 'U1.18', 8], ['R5', 'D2', 1.5]] as Near[]).filter(([r]) => refs.has(r)), marks: (refs.has('D1') ? { D1: 'TX', D2: 'RX' } : {}) as Record<string, string> }),
  'motor-bridge': { main: 'U1', edges: { parts: ['J1'], side: 'out' }, near: [['C1', 'U1.5', 2], ['C2', 'U1.5', 6], ['R1', 'U1.4', 3]], carries: { MOTOR_A: 'VLOAD', MOTOR_B: 'VLOAD' }, hot: 'U1', marks: { J1: '@title', 'J1.1': 'A', 'J1.2': 'B' } },
  stepper: { main: 'U1', off: 7, edges: { parts: ['J1', 'J2'], side: 'out' }, near: [['C1', 'U1.4', 2], ['C2', 'U1.11', 2], ['C5', 'U1.1', 2.5], ['C6', 'U1.3', 2.5], ['R3', 'U1.3', 3.5], ['R1', 'U1.6', 1.8], ['R2', 'U1.9', 1.8], ['C7', 'U1.15', 2.5], ['R4', 'U1.12', 4], ['R5', 'U1.12', 4], ['C3', 'U1.4', 9], ['C4', 'U1.11', 9]],
    carries: { COIL_A1: 'VLOAD', COIL_A2: 'VLOAD', COIL_B1: 'VLOAD', COIL_B2: 'VLOAD', ISEN_A: 'VLOAD', ISEN_B: 'VLOAD' }, hot: 'U1', marks: { J1: '@title', 'J1.1': 'A1', 'J1.2': 'A2', 'J2.1': 'B1', 'J2.2': 'B2' } },
  'led-strip': (_v, refs) => ({ main: 'U1', edges: { parts: refs.has('J2') ? ['J2', 'J1'] : ['J1'], side: 'out' }, near: ([['C1', 'U1.1', 2], ['C2', 'U1.6', 2], ['R1', 'U1.4', 2.5], ['C3', 'J2', 5]] as Near[]).filter(([r]) => refs.has(r)), marks: { J1: '@title', 'J1.1': 'DATA', 'J1.2': 'GND', ...(refs.has('J2') ? { 'J2.1': '5V', 'J2.2': 'GND' } : {}) } }),
  'speaker-amp': (_v, refs) => ({ main: 'U1', edges: { parts: ['J1'], side: 'out' }, near: ([['C1', 'U1.7', 2], ['C2', 'U1.7', 3.5], ['R1', 'U1.4', 4], ['R2', 'U1.2', 4]] as Near[]).filter(([r]) => refs.has(r)), carries: { SPEAKER_A: '5V', SPEAKER_B: '5V' }, marks: { J1: '@title', 'J1.1': '+', 'J1.2': '-' } }),
  'i2c-clock': (_v, refs) => ({ main: 'U1', edges: { parts: ['J1'], side: 'io', loose: true }, near: ([['C1', 'U1.2', 2.5], ['R1', 'U1.16', 5], ['R2', 'U1.15', 5], ['R3', 'U1.3', 5]] as Near[]).filter(([r]) => refs.has(r)), marks: { 'J1.1': '+', 'J1.2': '-' } }),
  'i2c-memory': (_v, refs) => ({ main: 'U1', near: ([['C1', 'U1.8', 2.5], ['R1', 'U1.6', 5], ['R2', 'U1.5', 5]] as Near[]).filter(([r]) => refs.has(r)) }),
  'i2c-thermometer': (_v, refs) => ({ main: 'U1', near: ([['C1', 'U1.5', 2], ['R1', 'U1.1', 6], ['R2', 'U1.6', 6]] as Near[]).filter(([r]) => refs.has(r)), feels: 'U1' }),
  'i2c-analogue': (_v, refs) => ({ main: 'U1', near: ([['C1', 'U1.8', 2], ['R1', 'U1.10', 5], ['R2', 'U1.9', 5]] as Near[]).filter(([r]) => refs.has(r)) }),
  'supply-meter': (_v, refs) => ({ main: 'R3', edges: { parts: ['J1', 'J2'], side: 'in' }, near: ([['U1', 'R3', 8], ['R4', 'R3.1', 4], ['R5', 'R3.2', 4], ['C2', 'U1.10', 3], ['C1', 'U1.6', 2], ['R1', 'U1.5', 5], ['R2', 'U1.4', 5]] as Near[]).filter(([r]) => refs.has(r)), carries: { METER_IN: '@amps', METER_OUT: '@amps' }, marks: { J1: 'SUPPLY', 'J1.1': '+', 'J1.2': '-', J2: 'LOAD', 'J2.1': '+', 'J2.2': '-' } }),
  'switch-in': { main: 'D1', near: [['C1', 'D1.3', 2.5], ['R2', 'D1.3', 3.5], ['R1', 'D1.3', 5]] },
  'analogue-in': { main: 'D1', near: [['C1', 'D1.3', 2.5], ['R1', 'D1.3', 3.5]] },
};
export const layoutOf = (id: string, v: Values, refs: Set<string>): BlockLayout => { const l = LAYOUTS[id]!; return typeof l === 'function' ? l(v, refs) : l; };
