/** Blocks 1 to 4: USB-C in, 3.3 V from 5 V, 3.3, 5 or 12 V from up to 28 V, and a charger for one lithium cell. */
import { amps, load, num, ohms, pick, railName, volts, type Block, type Why } from './block';
const ti = (n: string): string => `https://www.ti.com/lit/ds/symlink/${n}.pdf`;
const RULE = 'rule', w = (text: string, from: string): Why => ({ text, from });

export const USB_C: Block = {
  id: 'usb-c', title: 'USB-C socket: 5 V in, USB 2.0 data', does: 'Takes 5 V and USB 2.0 data from a USB-C socket, protected against static, with the two resistors that ask a charger for power.',
  sources: { socket: { title: 'Korean Hroparts Electronics, TYPE-C-31-M-12, drawing of 8 December 2020', url: '' }, an5225: { title: 'ST, AN5225, Introduction to USB Type-C Power Delivery', url: 'https://www.st.com/resource/en/application_note/an5225-introduction-to-usb-typec-power-delivery-for-stm32-mcus-and-mpus-stmicroelectronics.pdf' }, usblc6: { title: 'ST, USBLC6-2, DS4260 Rev 7, December 2021', url: 'https://www.st.com/resource/en/datasheet/usblc6-2.pdf' } },
  params: [{ name: 'data', label: 'Data lines used', default: true }],
  refuse: () => [],
  mind: [w('Without reading the CC pins the board may only count on 500 mA, whatever the charger could give.', 'an5225, table 3'), w('All capacitors on VBUS together stay at or under 10 uF: a board that needs more switches them in softly.', RULE)],
  make: (v) => ({
    parts: [
      { ref: 'J1', is: 'TYPE-C-31-M-12', why: w('USB 2.0 socket with 16 contacts, soldered on the surface', 'socket'), at: [0, 0] },
      { ref: 'R1', is: { r: 5100 }, why: w('A sink shows 5.1 kOhm to ground on each CC pin; 1 % lets the current offered be read as well', 'an5225, table 6'), at: [110, -40, 1], pin: '1', text: [-14, 6, 4, 6] },
      { ref: 'R2', is: { r: 5100 }, why: w('One for each CC pin: a plug joins only one of them', 'an5225, 4.2'), at: [160, -50, 1], pin: '1', text: [-14, -15, 4, -15] },
      { ref: 'C1', is: { c: 2.2e-6, volts: 25, pkg: '0805' }, why: w('2.2 uF at 25 V or more on VBUS of a sink', 'an5225, 14.3.1'), at: [430, -10, 0], pin: '1' },
      ...(v.data ? [{ ref: 'D1', is: 'USBLC6-2SC6', why: w('Static on the two data lines and VBUS goes to ground here', 'usblc6'), at: [260, -30] as [number, number] }] : []),
    ],
    nets: { VBUS: ['J1.A4B9', 'J1.B4A9', 'C1.1', ...(v.data ? ['D1.5'] : [])], GND: ['J1.A1B12', 'J1.B1A12', 'J1.SH', 'R1.2', 'R2.2', 'C1.2', ...(v.data ? ['D1.2'] : [])], CC1: ['J1.A5', 'R1.1'], CC2: ['J1.B5', 'R2.1'],
      ...(v.data ? { USB_DP: ['J1.A6', 'J1.B6', 'D1.1', 'D1.6'], USB_DN: ['J1.A7', 'J1.B7', 'D1.3', 'D1.4'] } : {}) },
    open: { 'J1.A8': w('SBU is not used by USB 2.0', 'an5225'), 'J1.B8': w('SBU is not used by USB 2.0', 'an5225'), ...(v.data ? {} : Object.fromEntries(['A6', 'B6', 'A7', 'B7'].map((p) => [`J1.${p}`, w('Power only', RULE)]))) },
    ports: [{ net: 'VBUS', kind: 'supply out', about: '5 V from the cable', volts: [4.75, 5.5], amps: load(0.5) }, { net: 'GND', kind: 'ground', about: 'Ground' }, ...(v.data ? [{ net: 'USB_DP', kind: 'both' as const, about: 'USB D+', wants: 'usb.dp' }, { net: 'USB_DN', kind: 'both' as const, about: 'USB D-', wants: 'usb.dn' }] : [])],
    wires: ['J1.A4B9 x430 C1.1', 'C1.1 x490', 'J1.B4A9 R10 y-10', 'J1.A5 R1.1', 'J1.B5 R2.1', 'R1.2 x220 y-50', 'R2.2 x220', 'J1.A1B12 J1.B1A12 J1.SH',
      ...(v.data ? ['J1.A6 D1.1', 'J1.B6 R10 y-70', 'J1.A7 x230 y-80 D1.3', 'J1.B7 R10 y-90'] : [])],
    power: [['VBUS', '490,-10'], ['GND', '220,-50'], ['GND', 'J1.B1A12'], ['GND', 'C1.2'], ...(v.data ? [['GND', 'D1.2'] as [string, string]] : [])],
    labels: v.data ? [['USB_DP', 'D1.6', 'R', 120], ['USB_DN', 'D1.4', 'R', 120], ['USB_DP', '110,-70'], ['USB_DN', '110,-90']] : [],
    notes: ['The shell is joined to ground at the socket. 500 mA is all that may be counted on.'],
  }),
};

const LDO_THETA = 231.1, LDO_DROP = 0.238;
/** The most a TLV755 in SOT-23-5 carries without its chip passing 125 degrees, on a board without copper for it. */
const ldoHeat = (vin: number, ta: number): number => (125 - ta) / (LDO_THETA * Math.max(vin - 3.3, 0.01));
export const LDO: Block = {
  id: 'ldo-3v3', title: '3.3 V from 5 V, linear', does: 'Makes a quiet 3.3 V from a rail of up to 5.5 V, for small loads.',
  sources: { tlv755p: { title: 'TI, TLV755P, SBVS320D, September 2024', url: ti('tlv755p') } },
  params: [{ name: 'vin', label: 'Input, at most', unit: 'V', default: 5, auto: { net: 'VIN', what: 'high' } }, { name: 'vinMin', label: 'Input, at least', unit: 'V', default: 4.75, auto: { net: 'VIN', what: 'low' } }, { name: 'peak', label: 'Load, peak', unit: 'A', default: 0.2, auto: { net: '3V3', what: 'peak' } }, { name: 'mean', label: 'Load, on average', unit: 'A', default: 0.1, auto: { net: '3V3', what: 'mean' } }, { name: 'ta', label: 'Air about it, at most', unit: 'C', default: 40 }],
  refuse: (v) => {
    const out: Why[] = [], vin = num(v, 'vin'), low = num(v, 'vinMin'), peak = num(v, 'peak'), mean = num(v, 'mean'), need = 3.3 * 1.01 + LDO_DROP * Math.max(peak / 0.5, 0.1), heat = ldoHeat(vin, num(v, 'ta'));
    if (vin > 5.5) out.push(w(`It takes 5.5 V at most, and the input can reach ${volts(vin)}.`, 'tlv755p, 5.3'));
    if (peak > 0.5) out.push(w(`It gives 500 mA at most, and the load peaks at ${amps(peak)}.`, 'tlv755p, 5.3'));
    if (low < need) out.push(w(`At ${amps(peak)} it needs ${volts(need)} at its input to hold 3.3 V, and the input can fall to ${volts(low)}.`, 'tlv755p, 5.5'));
    if (mean > heat) out.push(w(`At ${amps(mean)} it turns ${((vin - 3.3) * mean).toFixed(2)} W into heat, and its chip would pass 125 degrees: ${amps(heat)} is the most from ${volts(vin)} in air of ${num(v, 'ta')} degrees.`, 'tlv755p, 5.4 and equation 3'));
    return out;
  },
  mind: [w('The heat is reckoned for a board with no copper for it (231 degrees a watt); on a board like the maker\'s own it is 101.', 'tlv755p, 5.4'), w('Above about 200 mA from 5 V a step-down converter is the better choice.', RULE)],
  make: (v) => { const inn = 'VIN'; return {
    parts: [
      { ref: 'U1', is: 'TLV75533PDBVR', why: w('3.3 V, 1 %, 500 mA', 'tlv755p, 5.3 and 5.5'), at: [0, 0] },
      { ref: 'C1', is: { c: 1e-6, volts: 16 }, why: w('1 uF or more at the input', 'tlv755p, 7.1.1'), at: [-100, -10, 0], pin: '1' },
      { ref: 'C2', is: { c: 1e-6, volts: 16 }, why: w('1 uF or more at the output, of which 0.47 uF must be left at 3.3 V', 'tlv755p, 5.3 and table 4-1'), at: [180, -10, 0], pin: '1' },
    ],
    nets: { [inn]: ['U1.1', 'U1.3', 'C1.1'], '3V3': ['U1.5', 'C2.1'], GND: ['U1.2', 'C1.2', 'C2.2'] },
    open: { 'U1.4': w('No connection inside', 'tlv755p, table 4-1') },
    ports: [{ net: inn, kind: 'supply in', about: 'From a rail of up to 5.5 V', volts: [3.5, 5.5], stands: 6, through: { net: '3V3', times: 1 } }, { net: '3V3', kind: 'supply out', about: '3.3 V', volts: [3.267, 3.333], amps: load(Math.min(0.5, ldoHeat(num(v, 'vin'), num(v, 'ta'))), 0.5) }, { net: 'GND', kind: 'ground', about: 'Ground' }],
    wires: ['U1.1 L20 C1.1', 'C1.1 x-150', 'U1.3 L20 y-10', 'U1.5 C2.1', 'C2.1 x240'],
    power: [[inn, '-150,-10'], ['3V3', '240,-10'], ['GND', 'U1.2'], ['GND', 'C1.2'], ['GND', 'C2.2']],
    labels: [], notes: [`From ${volts(num(v, 'vin'))}: ${amps(Math.min(0.5, ldoHeat(num(v, 'vin'), num(v, 'ta'))))} on average (heat), 500 mA at its peak.`],
  }; },
};

/** Table 7-2 of the sheet: what goes with each output voltage. */
const BUCK: Record<string, { l: number; coil: string; sat: number; top: number; bottom: number; ff: number }> = {
  3.3: { l: 10e-6, coil: 'SRN6045TA-100M', sat: 4.6, top: 100e3, bottom: 22.1e3, ff: 56e-12 },
  5: { l: 15e-6, coil: 'SRN6045TA-150M', sat: 3.8, top: 100e3, bottom: 13.3e3, ff: 75e-12 },
  12: { l: 22e-6, coil: 'SRN6045TA-220M', sat: 3.3, top: 100e3, bottom: 5230, ff: 100e-12 },
};
const buckPeak = (vin: number, vout: number, i: number, l: number): number => i + (vout * (vin - vout)) / (vin * l * 500e3 * 1.6);
export const BUCK_2A: Block = {
  id: 'buck-28v', title: 'Step-down converter, to 28 V in, 2 A', does: 'Makes 3.3, 5 or 12 V at up to 2 A from a rail of 4.5 to 28 V, without the heat of a linear regulator.',
  sources: { tps54202: { title: 'TI, TPS54202, SLVSD26C, February 2026', url: ti('tps54202') }, srn6045ta: { title: 'Bourns, SRN6045TA series, REV. 06/24', url: 'https://www.farnell.com/datasheets/2647414.pdf' } },
  params: [{ name: 'vinMin', label: 'Input, at least', unit: 'V', default: 10.8, auto: { net: 'VIN', what: 'low' } }, { name: 'vin', label: 'Input, at most', unit: 'V', default: 26.4, auto: { net: 'VIN', what: 'high' } }, { name: 'vout', label: 'Output', unit: 'V', default: 5, choices: [3.3, 5, 12] }, { name: 'iout', label: 'Load', unit: 'A', default: 1, auto: { net: 'OUT', what: 'peak' } }],
  refuse: (v) => {
    const out: Why[] = [], vin = num(v, 'vin'), low = num(v, 'vinMin'), vout = num(v, 'vout'), i = num(v, 'iout'), row = BUCK[String(vout)];
    if (vin > 28) out.push(w(`It takes 28 V at most, and the input can reach ${volts(vin)}.`, 'tps54202, 5.3'));
    if (low < 4.5) out.push(w(`It needs 4.5 V, and the input can fall to ${volts(low)}.`, 'tps54202, 5.3'));
    if (i > 2) out.push(w(`It gives 2 A at most, and the load is ${amps(i)}.`, 'tps54202, 1'));
    if (!row) { out.push(w(`There is no row for ${volts(vout)} in the sheet's table.`, 'tps54202, table 7-2')); return out; }
    if (low < vout / 0.85) out.push(w(`For ${volts(vout)} it needs at least ${volts(vout / 0.85)} at its input, and that can fall to ${volts(low)}.`, RULE));
    if (vin > vout && buckPeak(vin, vout, i, row.l) > row.sat) out.push(w(`The coil would carry ${amps(buckPeak(vin, vout, i, row.l))} at its peak and saturates at ${amps(row.sat)}.`, 'srn6045ta'));
    return out;
  },
  mind: [w('Above 1.5 A it needs copper under and about it as on the maker\'s board (57 degrees a watt; 119 without).', 'tps54202, 5.4'), w('A supply that comes over long wires wants an electrolytic of about 47 uF at the input as well.', 'tps54202, 7.3'), w('A 24 V supply in a vehicle goes far over 28 V: this block is not for it.', RULE)],
  make: (v) => {
    const vout = num(v, 'vout'), row = BUCK[String(vout)]!, rail = railName(vout), real = 0.596 * (1 + row.top / row.bottom), high = vout > 5;
    return {
      parts: [
        { ref: 'U1', is: 'TPS54202DDCR', why: w('2 A, 4.5 to 28 V, 500 kHz', 'tps54202, 1 and 5.3'), at: [0, 0] },
        { ref: 'C1', is: { c: 10e-6, volts: 50, diel: 'X5R', pkg: '1206' }, why: w('More than 10 uF of ceramic at the input: two, as one loses much of itself at 24 V', 'tps54202, 7.2.3.1'), at: [-230, -10, 0], pin: '1' },
        { ref: 'C2', is: { c: 10e-6, volts: 50, diel: 'X5R', pkg: '1206' }, why: w('The second half of the input capacitance', 'tps54202, 7.2.3.1'), at: [-160, -10, 0], pin: '1' },
        { ref: 'C3', is: { c: 100e-9, volts: 50 }, why: w('0.1 uF from VIN to ground, close to the pins, for the fast edges', 'tps54202, 7.2.3.1'), at: [-90, -10, 0], pin: '1' },
        { ref: 'C4', is: { c: 100e-9, volts: 25 }, why: w('0.1 uF, X7R or X5R, between BOOT and SW', 'tps54202, 6.3.10'), at: [140, -20, 0], pin: '2' },
        { ref: 'L1', is: row.coil, why: w(`${row.l * 1e6} uH for ${volts(vout)}; it saturates at ${amps(row.sat)}, and the peak at 2 A from 28 V is ${amps(buckPeak(28, vout, 2, row.l))}`, 'tps54202, table 7-2 and equation 10; srn6045ta'), at: [190, -20, 1], pin: '1', text: [-20, 8, -20, -16] },
        { ref: 'R1', is: { r: row.top }, why: w('About 100 kOhm at the top of the divider', 'tps54202, 7.2.3.3'), at: [270, -20, 0], pin: '1' },
        { ref: 'R2', is: { r: row.bottom }, why: w(`Sets the output: 0.596 V x (1 + ${ohms(row.top)}/${ohms(row.bottom)}) = ${real.toFixed(2)} V`, 'tps54202, equation 6 and table 7-2'), at: [270, -60, 0], pin: '1' },
        { ref: 'C5', is: { c: row.ff, volts: 50, diel: 'C0G' }, why: w('Across the upper resistor: steadies the loop', 'tps54202, table 7-2'), at: [330, -20, 0], pin: '1' },
        { ref: 'C6', is: { c: 22e-6, volts: high ? 25 : 16, diel: 'X5R', pkg: high ? '1210' : '1206' }, why: w('44 uF at the output in two', 'tps54202, table 7-2'), at: [390, -20, 0], pin: '1' },
        { ref: 'C7', is: { c: 22e-6, volts: high ? 25 : 16, diel: 'X5R', pkg: high ? '1210' : '1206' }, why: w('The second half of the output capacitance', 'tps54202, table 7-2'), at: [450, -20, 0], pin: '1' },
      ],
      nets: { VIN: ['U1.3', 'C1.1', 'C2.1', 'C3.1'], BOOT: ['U1.6', 'C4.1'], SW: ['U1.2', 'C4.2', 'L1.1'], [rail]: ['L1.2', 'R1.1', 'C5.1', 'C6.1', 'C7.1'], FB: ['U1.4', 'R1.2', 'R2.1', 'C5.2'], GND: ['U1.1', 'C1.2', 'C2.2', 'C3.2', 'R2.2', 'C6.2', 'C7.2'] },
      open: { 'U1.5': w('Left open the converter is on: EN has a pull-up inside', 'tps54202, table 4-1') },
      still: { 'R2.1': w('The feedback divider drives it', 'tps54202, 6.3.3') },
      ports: [{ net: 'VIN', kind: 'supply in', about: 'The higher rail', volts: [Math.max(4.5, vout / 0.85), 28], stands: 30, instead: 'buck-40v', through: { net: rail, times: vout / (num(v, 'vinMin') * 0.85) } }, { net: rail, kind: 'supply out', about: volts(vout), volts: [real * 0.965, real * 1.035], amps: load(2) }, { net: 'GND', kind: 'ground', about: 'Ground' }],
      wires: ['U1.3 C3.1', 'C3.1 C2.1', 'C2.1 C1.1', 'C1.1 x-280', 'U1.6 R10 y20 C4.1', 'U1.2 C4.2', 'C4.2 L1.1', 'L1.2 R1.1', 'R1.1 C5.1', 'C5.1 C6.1', 'C6.1 C7.1', 'C7.1 x510', 'U1.4 R20 y-60 R1.2', 'R1.2 C5.2'],
      power: [['VIN', '-280,-10'], [rail, '510,-20'], ...['U1.1', 'C1.2', 'C2.2', 'C3.2', 'R2.2', 'C6.2', 'C7.2'].map((p): [string, string] => ['GND', p])],
      labels: [], notes: [`Output 0.596 V x (1 + R1/R2) = ${real.toFixed(2)} V. Input 4.5 to 28 V.`],
    };
  },
};

export const CHARGER: Block = {
  id: 'charger-li', title: 'Charger for one lithium cell', does: 'Charges one lithium-ion or lithium-polymer cell to 4.2 V from 5 V, with two lamps: power there, and charging.',
  sources: { bq24040: { title: 'TI, BQ2404x, SLUS941H, February 2021', url: ti('bq24040') }, ph: { title: 'JST, PH connector', url: '' } },
  params: [{ name: 'charge', label: 'Charging current', unit: 'A', default: 0.4, min: 0.05, max: 1 }, { name: 'avail', label: 'What the 5 V rail can spare', unit: 'A', default: 0.5, auto: { net: 'VBUS', what: 'spare' } }],
  refuse: (v) => {
    const out: Why[] = [], i = num(v, 'charge'), most = 570 / pick(540 / i, 'E96', true);
    if (i > 1 || i < 0.05) out.push(w(`It charges with 50 mA to 1 A, not with ${amps(i)}.`, 'bq24040, 7.5'));
    else if (most > num(v, 'avail')) out.push(w(`Set to ${amps(i)} it may draw ${amps(most)}, and the 5 V rail has ${amps(num(v, 'avail'))} to spare.`, 'bq24040, 7.5'));
    return out;
  },
  mind: [
    w('The current must suit the cell: its maker says how much it may be charged with (often half its capacity in an hour).', RULE), w('Makers of cells do not agree on which way round their PH plugs are wired: check before the first cell goes in.', RULE),
    w('With no thermistor in the pack the charger can\'t tell a hot or freezing cell: a pack with one needs a third contact and R3 left off.', 'bq24040, 8.4.8'), w('A load that hangs on the cell while it charges can keep the charger from ever seeing the end of the charge.', RULE),
  ],
  make: (v) => {
    const i = num(v, 'charge'), r = pick(540 / i, 'E96', true);
    return {
      parts: [
        { ref: 'U1', is: 'BQ24040DSQR', why: w('4.2 V, 50 mA to 1 A, stands 30 V at its input', 'bq24040, 7.5'), at: [0, 0] },
        { ref: 'C1', is: { c: 1e-6, volts: 50, pkg: '0805' }, why: w('1 to 10 uF at the input', 'bq24040, table 6-1'), at: [-240, -10, 0], pin: '1' },
        { ref: 'R1', is: { r }, why: w(`Sets the charging current: 540 / ${ohms(r)}Ohm = ${amps(540 / r)}`, 'bq24040, equation 1'), at: [-180, -60, 0], pin: '1' },
        { ref: 'R2', is: { r: 2000 }, why: w('Ends the charge at a tenth of the charging current', 'bq24040, equation 2'), at: [-120, -60, 0], pin: '1' },
        { ref: 'R3', is: { r: 10e3 }, why: w('Stands in for the pack\'s thermistor: 10 kOhm switches the watch on its heat off', 'bq24040, 9.2.1.2.1.3'), at: [-40, -110, 0], pin: '1' },
        { ref: 'R4', is: { r: 1500 }, why: w('About 2 mA for the lamp', 'bq24040, 9.2.1.2.1.4'), at: [170, -60, 1], pin: '1' }, { ref: 'D1', is: { led: 'Red', pkg: '0603' }, why: w('On while it charges', 'bq24040, table 6-1'), at: [240, -60, 3], pin: 'K', text: [-14, 12, 6, 12] },
        { ref: 'R5', is: { r: 1500 }, why: w('About 2 mA for the lamp', 'bq24040, 9.2.1.2.1.4'), at: [170, -110, 1], pin: '1' }, { ref: 'D2', is: { led: 'Green', pkg: '0603' }, why: w('On while there is 5 V', 'bq24040, table 6-1'), at: [240, -110, 3], pin: 'K', text: [-14, 12, 6, 12] },
        { ref: 'C2', is: { c: 1e-6, volts: 16 }, why: w('1 to 10 uF at the output', 'bq24040, table 6-1'), at: [370, -10, 0], pin: '1' },
        { ref: 'J1', is: 'S2B-PH-SM4-TB(LF)(SN)', why: w('The plug most small cells come with; contact 1 is plus here', 'ph'), at: [450, -10, 0, true], pin: '1', text: [0, 6, 0, -92] },
      ],
      nets: { VBUS: ['U1.1', 'C1.1', 'D1.A', 'D2.A'], ISET: ['U1.2', 'R1.1'], PRETERM: ['U1.4', 'R2.1'], TS: ['U1.9', 'R3.1'], CHG: ['U1.8', 'R4.1'], CHG_K: ['R4.2', 'D1.K'], PG: ['U1.5', 'R5.1'], PG_K: ['R5.2', 'D2.K'], BAT: ['U1.10', 'C2.1', 'J1.1'],
        GND: ['U1.3', 'U1.11', 'U1.7', 'C1.2', 'R1.2', 'R2.2', 'R3.2', 'C2.2', 'J1.2', 'J1.MP'] },
      open: { 'U1.6': w('To be left open: it is used inside', 'bq24040, table 6-1') },
      still: { 'R3.1': w('The charger\'s own current through R3 sets it', 'bq24040, 8.4.8') },
      ports: [{ net: 'VBUS', kind: 'supply in', about: '5 V', volts: [4.45, 6.45], amps: load(570 / r) }, { net: 'BAT', kind: 'supply out', about: 'The cell, 3.0 to 4.2 V', volts: [3, 4.23] }, { net: 'GND', kind: 'ground', about: 'Ground' }],
      wires: ['U1.1 C1.1', 'C1.1 x-300', 'U1.2 x-180 R1.1', 'U1.4 x-120 R2.1', 'U1.7 x-80 y-100', 'U1.9 x-40 R3.1', 'U1.8 R20 y-60 R4.1', 'U1.5 R10 y-110 R5.1', 'R4.2 D1.K', 'R5.2 D2.K', 'D2.A x310 y-50', 'D1.A x310', 'U1.10 C2.1', 'C2.1 J1.1', 'J1.2 L10 y-50', 'U1.3 U1.11'],
      power: [['VBUS', '-300,-10'], ['VBUS', '310,-50'], ['BAT', '400,-10'], ...['C1.2', 'R1.2', 'R2.2', '-80,-100', 'R3.2', 'U1.3', 'C2.2', '440,-50', 'J1.MP'].map((p): [string, string] => ['GND', p])],
      labels: [], notes: [`Charges with 540 / R1 = ${amps(540 / r)} to 4.2 V and stops at a tenth of that. Contact 1 of J1 is plus.`],
    };
  },
};
