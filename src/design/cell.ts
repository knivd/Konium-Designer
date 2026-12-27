/** Blocks 18 and 19: a board that runs from its own cell: the cell and USB sharing the load, and 5 V made from either. */
import { amps, load, num, volts, type Block, type Port, type Why } from './block';
const RULE = 'rule', w = (text: string, from: string): Why => ({ text, from }), GND: Port = { net: 'GND', kind: 'ground', about: 'Ground' };
const gnd = (l: string[]): [string, string][] => l.map((p) => ['GND', p]), ti = (n: string): string => `https://www.ti.com/lit/ds/symlink/${n}.pdf`;

/** What the LM66100 loses on the way at the worst: 140 mOhm hot from a cell, 120 mOhm from 5 V. */
const LOST = 0.14, EMPTY = 3.6;
export const SHARE: Block = {
  id: 'power-share', title: 'USB and cell sharing the load', does: 'Feeds the board from USB while it is plugged in and from the lithium cell when it is not, with no gap between; the cell charges in peace meanwhile. Its output VSYS falls with the cell.',
  sources: { lm66100: { title: 'TI, LM66100, SLVSEZ8A, June 2019', url: ti('lm66100') } },
  params: [{ name: 'low', label: 'The cell is taken for empty at', unit: 'V', default: EMPTY, min: 3, max: 3.9 }, { name: 'peak', label: 'What the board takes at its peak', unit: 'A', default: 0.5, auto: { net: 'VSYS', what: 'peak' } }, { name: 'sense', label: 'The microcontroller can read the cell\'s voltage (halved)', default: true }],
  refuse: (v) => (num(v, 'peak') > 1.5 ? [w(`Its switches carry 1.5 A, and the board takes ${amps(num(v, 'peak'))}.`, 'lm66100, 6.1')] : []),
  mind: [
    w('Below the voltage it is taken for empty at, a 3.3 V rail made from VSYS is no longer held: the program reads the cell and stops in time. Most of a cell\'s charge is gone at 3.6 V.', RULE), w('It has no protection of its own against draining the cell flat: take a cell with a protection board.', RULE),
    w('A peak above what USB gives pulls its voltage down until the cell helps out. With no cell plugged in the board may restart at such a peak.', 'lm66100, 9.2.1; rule'), w('Loads hang on VSYS, never on the cell itself: the charger then sees the end of the charge.', RULE), w('A linear regulator or a step-down converter to 3.3 V loses less than half a volt here; 5 V needs the step-up converter.', RULE),
  ],
  make: (v) => {
    const s = !!v.sense, drop = LOST * num(v, 'peak');
    return {
      parts: [
        { ref: 'U1', is: 'LM66100DCKR', why: w('An ideal diode from USB: on while USB is above the cell', 'lm66100, 9.2.1'), at: [0, 0] }, { ref: 'U2', is: 'LM66100DCKR', why: w('An ideal diode from the cell: on while the cell is above USB', 'lm66100, 9.2.1'), at: [0, -150] },
        { ref: 'C1', is: { c: 1e-6, volts: 16 }, why: w('1 uF at the input', 'lm66100, 10'), at: [-110, -10, 0], pin: '1' }, { ref: 'C2', is: { c: 1e-6, volts: 16 }, why: w('1 uF at the input', 'lm66100, 10'), at: [-110, -160, 0], pin: '1' },
        { ref: 'R1', is: { r: 100e3 }, why: w('Brings VBUS to ground when the cable is out, so that the cell\'s switch turns on', 'lm66100, 5'), at: [-170, -10, 0], pin: '1' },
        { ref: 'C3', is: { c: 22e-6, volts: 16, diel: 'X5R', pkg: '1206' }, why: w('Carries the board over the change from one to the other', RULE), at: [170, -10, 0], pin: '1' },
        ...(s ? [{ ref: 'R2', is: { r: 1e6 }, why: w('Halves the cell\'s voltage; the two take 2 uA from it', RULE), at: [-270, -160, 0] as [number, number, number], pin: '1' }, { ref: 'R3', is: { r: 1e6 }, why: w('The lower half', RULE), at: [-270, -200, 0] as [number, number, number], pin: '1' },
          { ref: 'C4', is: { c: 100e-9, volts: 16 }, why: w('A store for the converter\'s sampling', RULE), at: [-230, -200, 0] as [number, number, number], pin: '1' }] : []),
      ],
      nets: { VBUS: ['U1.1', 'U2.3', 'C1.1', 'R1.1'], BAT: ['U2.1', 'U1.3', 'C2.1', ...(s ? ['R2.1'] : [])], VSYS: ['U1.6', 'U2.6', 'C3.1'], GND: ['U1.2', 'U1.5', 'U2.2', 'U2.5', 'C1.2', 'C2.2', 'C3.2', 'R1.2', ...(s ? ['R3.2', 'C4.2'] : [])], ...(s ? { CELL_HALF: ['R2.2', 'R3.1', 'C4.1'] } : {}) },
      open: { 'U1.4': w('Not connected inside', 'lm66100, 5'), 'U2.4': w('Not connected inside', 'lm66100, 5') },
      quiet: { 'U1.5': w('Its status output goes to ground when nobody reads it', 'lm66100, 5'), 'U2.5': w('Its status output goes to ground when nobody reads it', 'lm66100, 5') },
      ports: [{ net: 'VBUS', kind: 'supply in', about: '5 V from USB', volts: [4.4, 5.5], through: { net: 'VSYS', times: 1, peaks: false } }, { net: 'BAT', kind: 'supply in', about: 'The cell', volts: [2.5, 4.3], through: { net: 'VSYS', times: 1 } }, { net: 'VSYS', kind: 'supply out', about: 'From whichever is higher', volts: [num(v, 'low') - drop, 5.5], amps: load(1.5) }, GND,
        ...(s ? [{ net: 'CELL_HALF', kind: 'output' as const, about: 'Half the cell\'s voltage, to an analogue pin', wants: 'adc', loose: true }] : [])],
      wires: ['U1.1 C1.1', 'C1.1 R1.1', 'R1.1 x-210', 'U2.1 C2.1', 'C2.1 x-150', 'U1.6 C3.1', 'C3.1 x220', 'U1.5 x130 y-40', 'U2.5 x130 y-190', ...(s ? ['R3.1 C4.1'] : [])],
      power: [['VBUS', '-210,-10'], ['BAT', '-150,-160'], ['VSYS', '220,-10'], ['VSYS', 'U2.6'], ['BAT', 'U1.3', 'L'], ['VBUS', 'U2.3', 'L'], ...(s ? [['BAT', 'R2.1'] as [string, string]] : []), ...gnd(['U1.2', 'U2.2', 'C1.2', 'C2.2', 'R1.2', 'C3.2', '130,-40', '130,-190', ...(s ? ['R3.2', 'C4.2'] : [])])],
      labels: s ? [['CELL_HALF', 'C4.1', 'R']] : [], notes: [`VSYS: 4.4 to 5.5 V on USB, down to ${volts(num(v, 'low') - drop)} on a cell of ${volts(num(v, 'low'))}. Up to 1.5 A.`],
    };
  },
};

/** The step-up converter's output: its valley current limit (2.7 A at the least) seen through 90 %, and its heat on two layers. */
const lift = (vin: number, ta: number): { peak: number; mean: number } => { const k = (vin * 0.9) / 5; return { peak: Math.min(2.7 * k, 1.5), mean: Math.min(2.7 * k, (((115 - ta) / 142) * 0.9) / 0.1 / 5) }; };
export const BOOST_5V: Block = {
  id: 'boost-5v', title: '5 V from a cell, step-up', does: 'Makes 5 V at up to 1 A or so from a lithium cell or from VSYS; passes its input through when that is 5 V already.',
  sources: { tps61023: { title: 'TI, TPS61023, SLVSF14B, August 2020', url: ti('tps61023') }, srn6045ta: { title: 'Bourns, SRN6045TA series, REV. 06/24', url: '' } },
  params: [{ name: 'vin', label: 'Its input, at least', unit: 'V', default: 3.5, auto: { net: 'VIN', what: 'low' } }, { name: 'iout', label: 'What the 5 V rail takes at its peak', unit: 'A', default: 0.5, auto: { net: '5V', what: 'peak' } }, { name: 'mean', label: 'What it takes on average', unit: 'A', default: 0.3, auto: { net: '5V', what: 'mean' } }, { name: 'ta', label: 'Air about it, at most', unit: 'C', default: 40 }],
  refuse: (v) => {
    const m = lift(num(v, 'vin'), num(v, 'ta')), out: Why[] = []; if (num(v, 'vin') < 2) out.push(w(`It starts at 1.8 V, and its input may be as low as ${volts(num(v, 'vin'))}.`, 'tps61023, 7.3.1'));
    if (num(v, 'iout') > m.peak) out.push(w(`From ${volts(num(v, 'vin'))} it gives ${amps(m.peak)} at the most, and the 5 V rail takes ${amps(num(v, 'iout'))} at its peak.`, 'tps61023, equation 1'));
    if (num(v, 'mean') > m.mean) out.push(w(`It would pass 115 degrees above ${amps(m.mean)} on average, and the 5 V rail takes ${amps(num(v, 'mean'))}.`, 'tps61023, 6.4 and equation 11')); return out;
  },
  mind: [w('From a cell it takes nearly twice the current that it gives: 0.5 A at 5 V is 0.8 A from a cell of 3.5 V.', 'tps61023, equation 5'), w('It can\'t be switched off here: what hangs on 5 V drains the cell all the time.', RULE)],
  make: (v) => {
    const m = lift(num(v, 'vin'), num(v, 'ta'));
    return {
      parts: [
        { ref: 'U1', is: 'TPS61023DRLR', why: w('Starts at 1.8 V, 2.7 A in its switch at the least, 1 MHz', 'tps61023, 6.5'), at: [0, 0] }, { ref: 'L1', is: 'SRN6045TA-2R2Y', why: w('2.2 uH: 0.37 to 2.9 uH are allowed, and it stands the 4 A of the peaks', 'tps61023, 6.3 and 8.2.2.2; srn6045ta'), at: [-110, -10, 1], pin: '1', text: [-20, 20, -20, 8] },
        { ref: 'C1', is: { c: 22e-6, volts: 10, diel: 'X5R', pkg: '0805' }, why: w('10 uF or more at the input', 'tps61023, 8.2.2.5'), at: [-160, -10, 0], pin: '1' },
        { ref: 'R1', is: { r: 732e3 }, why: w('0.595 V x (1 + 732k / 100k) = 4.95 V', 'tps61023, equation 4'), at: [160, -10, 0], pin: '1' }, { ref: 'R2', is: { r: 100e3 }, why: w('Under 300 kOhm', 'tps61023, 8.2.2.1'), at: [160, -50, 0], pin: '1' },
        { ref: 'C2', is: { c: 22e-6, volts: 10, diel: 'X5R', pkg: '0805' }, why: w('44 uF at the output in two', 'tps61023, 8.2.2.3'), at: [230, -10, 0], pin: '1' }, { ref: 'C3', is: { c: 22e-6, volts: 10, diel: 'X5R', pkg: '0805' }, why: w('The second half', 'tps61023, 8.2.2.3'), at: [290, -10, 0], pin: '1' },
      ],
      nets: { VIN: ['U1.3', 'U1.2', 'L1.1', 'C1.1'], SW: ['L1.2', 'U1.5'], '5V': ['U1.6', 'R1.1', 'C2.1', 'C3.1'], FB: ['U1.1', 'R1.2', 'R2.1'], GND: ['U1.4', 'C1.2', 'R2.2', 'C2.2', 'C3.2'] }, open: {},
      ports: [{ net: 'VIN', kind: 'supply in', about: 'A cell or VSYS', volts: [2, 5.5], stands: 6, through: { net: '5V', times: 5 / (0.9 * num(v, 'vin')) } }, { net: '5V', kind: 'supply out', about: '5 V', volts: [4.75, 5.55], amps: load(m.mean, m.peak) }, GND],
      wires: ['C1.1 L1.1', 'C1.1 x-200', 'L1.2 U1.5', 'U1.3 x-130 y-10', 'U1.2 x-40 y-20', 'U1.6 R1.1', 'R1.1 C2.1', 'C2.1 C3.1', 'C3.1 x340', 'U1.1 x130 y-50 R2.1'],
      power: [['VIN', '-200,-10'], ['5V', '340,-10'], ...gnd(['U1.4', 'C1.2', 'R2.2', 'C2.2', 'C3.2'])], labels: [], notes: [`From ${volts(num(v, 'vin'))}: ${amps(m.mean)} on average, ${amps(m.peak)} at its peak. 4.95 V.`],
    };
  },
};
