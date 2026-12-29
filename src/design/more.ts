/** Blocks 11 to 16: the input, two more step-down converters, and what most boards end with: headers, lamps, buttons. */
import { amps, isSupply, load, num, ohms, pick, railName, volts, type Block, type BlockPart, type Port, type Why } from './block';
const ti = (n: string): string => `https://www.ti.com/lit/ds/symlink/${n}.pdf`;
const RULE = 'rule', w = (text: string, from: string): Why => ({ text, from }), GND: Port = { net: 'GND', kind: 'ground', about: 'Ground' };
const gnd = (l: string[]): [string, string][] => l.map((p) => ['GND', p]);

/** What a slow 1206 fuse carries for good in air of 40 degrees: three quarters of its rating at 25, three fifths at 70. */
const FUSES: [number, string, number][] = [[1, '0468001.NR', 63], [2, '0468002.NR', 63], [3, '0468003.NR', 32]], carries = (rating: number, ta: number): number => rating * (0.75 - ((Math.max(ta, 25) - 25) * 0.15) / 45);
const TVS: Record<string, [string, number]> = { 5: ['SMAJ5.0A', 9.2], 12: ['SMAJ15A', 24.4], 24: ['SMAJ26A', 42.1] };
const FET_HOT = 0.06 * 1.5;
export const DC_IN: Block = {
  id: 'dc-in', title: 'DC input, protected', does: 'Takes 5, 12 or 24 V on a screw terminal, safe against a short on the board, a supply wired the wrong way round, and spikes.',
  sources: { f468: { title: 'Littelfuse, 468 series, 2022', url: '' }, smaj: { title: 'Littelfuse, SMAJ series', url: '' }, mbra340: { title: 'onsemi, MBRA340T3/D, Rev. 12, March 2020', url: 'https://www.onsemi.com/pdf/datasheet/mbra340t3-d.pdf' }, ao3401a: { title: 'Alpha & Omega, AO3401A', url: '' }, tps54202: { title: 'TI, TPS54202, SLVSD26C, February 2026', url: ti('tps54202') } },
  params: [{ name: 'v', label: 'The supply', unit: 'V', default: 12, choices: [5, 12, 24] }, { name: 'low', label: 'The least it may be, where it is a range such as 12 to 24 V (v is then the most; 0: no range)', unit: 'V', default: 0, min: 0, max: 24 }, { name: 'tol', label: 'Either way', unit: '%', default: 10 }, { name: 'amps', label: 'What the board takes', unit: 'A', default: 1, auto: { net: 'OUT', what: 'mean' } }, { name: 'ta', label: 'Air about it, at most', unit: 'C', default: 40 }],
  refuse: (v) => {
    const out: Why[] = [], i = num(v, 'amps'), ta = num(v, 'ta'), most = carries(3, ta), fet = Math.sqrt((125 - ta) / 125 / FET_HOT);
    if (!TVS[String(v.v)]) return [w('It is made for 5, 12 or 24 V.', RULE)];
    const least = num(v, 'low'); if (least && (least > num(v, 'v') || least < (num(v, 'v') === 5 ? 4.5 : 7))) out.push(w(`Where the most is ${volts(num(v, 'v'))}, the least is from ${num(v, 'v') === 5 ? '4.5' : '7'} V up to that, and not ${volts(least)}.`, RULE));
    if (i > most) out.push(w(`Its largest fuse carries ${amps(most)} for good in air of ${ta} degrees, and the board takes ${amps(i)}.`, 'f468, derating'));
    if (num(v, 'v') === 5 && i > fet) out.push(w(`Its transistor would pass 125 degrees above ${amps(fet)}.`, 'ao3401a, RDS(on) at -4.5 V, hot'));
    if (num(v, 'v') * (1 + num(v, 'tol') / 100) > (num(v, 'v') === 5 ? 6 : num(v, 'v') === 12 ? 15.3 : 26.4) + 1e-6) out.push(w('The supply can stand higher than the suppressor lets pass by for good.', 'smaj'));
    return out;
  },
  mind: [w('The suppressor holds a spike to 42 V on a 24 V input and to 24 V on a 12 V one: what follows must stand that.', 'smaj'), w('It is not for a vehicle: a truck\'s supply holds more energy than this suppressor can take.', RULE), w('The fuse is soldered in: a blown one is a repair.', RULE)],
  make: (v) => {
    const vn = num(v, 'v'), least = num(v, 'low') || vn, t = num(v, 'tol') / 100, i = num(v, 'amps'), f = FUSES.find(([r]) => carries(r, num(v, 'ta')) >= i) ?? FUSES[2]!, [tvs, clamp] = TVS[String(vn)]!, low = vn < 9, rail = railName(vn), cap = vn === 24 ? 50 : 25;
    return {
      parts: [
        { ref: 'J1', is: { symbol: 'Screw Terminal 2', pkg: 'Screw Terminal 5.08 mm 2' }, why: w('Contact 1 is plus', RULE), at: [0, 0, 0, true], pin: '1', text: [-20, 14, -20, 28] },
        { ref: 'F1', is: f[1], why: w(`${f[0]} A, slow, ${f[2]} V: carries ${amps(carries(f[0], num(v, 'ta')))} for good in air of ${num(v, 'ta')} degrees`, 'f468, derating'), at: [40, 0, 1], pin: '1', text: [-20, 8, -20, -16] },
        ...(low ? [{ ref: 'Q1', is: 'AO3401A', why: w('Lets the current in and nothing out when the supply is the wrong way round; loses a tenth of a volt where a diode would lose four', 'ao3401a'), at: [120, 0, 1] as [number, number, number], pin: '3', text: [-16, 12, -16, 24].map((n, k) => (k === 1 ? 24 : k === 3 ? 12 : n)) as [number, number, number, number] }, { ref: 'R1', is: { r: 10e3 }, why: w('Turns the transistor on', RULE), at: [140, -30, 0] as [number, number, number], pin: '1' }] satisfies BlockPart[]
          : [{ ref: 'D1', is: 'MBRA340T3G', why: w('No current the wrong way round; 40 V, 3 A, 0.45 V at the most', 'mbra340'), at: [120, 0, 1] as [number, number, number], pin: '2', text: [-20, 10, -20, -18] as [number, number, number, number] }] satisfies BlockPart[]),
        { ref: 'D2', is: tvs, why: w(`Takes spikes: holds the rail to ${clamp} V`, 'smaj'), at: [210, 0, 2], pin: '1', text: [12, 4, 12, -8] },
        { ref: 'C1', is: { symbol: 'Polarised Capacitor', value: '47u', can: vn === 24 ? 'Can 8x10.2' : 'Can 6.3x7.7', volts: cap }, why: w('Damps what a long cable does when it is plugged in, and carries the load over short dips', 'tps54202, 7.3; rule'), at: [290, 0, 0], pin: '1' },
      ],
      nets: { INPUT: ['J1.1', 'F1.1'], FUSED: ['F1.2', low ? 'Q1.3' : 'D1.2'], [rail]: [low ? 'Q1.2' : 'D1.1', 'D2.1', 'C1.1'], GND: ['J1.2', 'D2.2', 'C1.2', ...(low ? ['R1.2'] : [])], ...(low ? { GATE: ['Q1.1', 'R1.1'] } : {}) },
      open: {}, ports: [{ net: rail, kind: 'supply out', about: `${least < vn ? `${volts(least)} to ` : ''}${volts(vn)} from the terminal`, volts: [least * (1 - t) - (low ? 0.2 : 0.45), vn * (1 + t) - (low ? 0 : 0.25)], amps: load(carries(f[0], num(v, 'ta')), f[0]), surge: clamp }, GND],
      wires: ['J1.1 F1.1', low ? 'F1.2 Q1.3' : 'F1.2 D1.2', low ? 'Q1.2 D2.1' : 'D1.1 D2.1', 'D2.1 C1.1', 'C1.1 x360', 'J1.2 R10 y-40'],
      power: [[rail, '360,0'], ...gnd(['10,-40', 'D2.2', 'C1.2', ...(low ? ['R1.2'] : [])])], labels: [], notes: [`${least < vn ? `${volts(least)} to ` : ''}${volts(vn)}, up to ${amps(carries(f[0], num(v, 'ta')))} for good. Contact 1 of J1 is plus. Spikes held to ${clamp} V.`],
    };
  },
};

const B40: Record<string, { coil: string; l: number; sat: number; rms: number; bottom: number }> = { 5: { coil: 'SRN6045TA-6R8M', l: 6.8e-6, sat: 5.7, rms: 3.6, bottom: 17.8e3 }, 3.3: { coil: 'SRN6045TA-4R7M', l: 4.7e-6, sat: 6.8, rms: 4.5, bottom: 29.4e3 } };
export const BUCK_40V: Block = {
  id: 'buck-40v', title: 'Step-down converter, to 40 V in, 2 A', does: 'Makes 5 or 3.3 V at up to 2 A from a rail of up to 40 V: the one for 24 V supplies, whose spikes the 28 V converter does not stand.',
  sources: { lmr14030: { title: 'TI, LMR14030, SNVSA81B, December 2024', url: ti('lmr14030') }, srn6045ta: { title: 'Bourns, SRN6045TA series, REV. 06/24', url: '' }, mbrs360: { title: 'onsemi, MBRS360T3/D, Rev. 17, September 2025', url: 'https://www.onsemi.com/pdf/datasheet/mbrs360t3-d.pdf' } },
  params: [{ name: 'vinMin', label: 'Input, at least', unit: 'V', default: 21, auto: { net: 'VIN', what: 'low' } }, { name: 'vin', label: 'Input, at most', unit: 'V', default: 26.4, auto: { net: 'VIN', what: 'high' } }, { name: 'vout', label: 'Output', unit: 'V', default: 5, choices: [3.3, 5] }, { name: 'iout', label: 'Load', unit: 'A', default: 1, auto: { net: 'OUT', what: 'peak' } }],
  refuse: (v) => {
    const out: Why[] = [], vin = num(v, 'vin'), low = num(v, 'vinMin'), vout = num(v, 'vout'), i = num(v, 'iout');
    if (vin > 40) out.push(w(`It takes 40 V at most, and the input can reach ${volts(vin)}.`, 'lmr14030, 5.3'));
    if (!B40[String(vout)]) return [...out, w(`It is worked out for 3.3 and 5 V, not for ${volts(vout)}.`, RULE)];
    if (low < Math.max(4, vout / 0.85)) out.push(w(`For ${volts(vout)} it needs at least ${volts(Math.max(4, vout / 0.85))} at its input, and that can fall to ${volts(low)}.`, 'lmr14030, 5.3; rule'));
    if (i > 2) out.push(w(`Its diode is cooled for 2 A here, and the load is ${amps(i)}.`, 'mbrs360, 136 degrees a watt'));
    return out;
  },
  mind: [w('The chip itself can give 3.5 A: for more than 2 A the diode needs a square inch of copper.', 'mbrs360'), w('Its pad underneath is its cooling: joined to ground copper with vias.', 'lmr14030, 5.4')],
  make: (v) => {
    const vout = num(v, 'vout'), row = B40[String(vout)]!, rail = railName(vout), real = 0.75 * (1 + 100e3 / row.bottom), ripple = ((40 - vout) * vout) / (40 * row.l * 500e3);
    return {
      parts: [
        { ref: 'U1', is: 'LMR14030SDDAR', why: w('4 to 40 V, stands 44 V', 'lmr14030, 5.1 and 5.3'), at: [0, 0] },
        { ref: 'C1', is: { c: 2.2e-6, volts: 100, pkg: '1210' }, why: w('Two of 2.2 uF, 100 V at the input', 'lmr14030, 7.2.2.6'), at: [-270, -10, 0], pin: '1' }, { ref: 'C2', is: { c: 2.2e-6, volts: 100, pkg: '1210' }, why: w('The second', 'lmr14030, 7.2.2.6'), at: [-210, -10, 0], pin: '1' },
        { ref: 'C3', is: { c: 100e-9, volts: 100 }, why: w('0.1 uF closest to the pins', 'lmr14030, 7.2.2.6'), at: [-150, -10, 0], pin: '1' },
        { ref: 'R3', is: { r: 49.9e3 }, why: w('500 kHz', 'lmr14030, table 6-1'), at: [-100, -80, 0], pin: '1' }, { ref: 'C8', is: { c: 22e-9, volts: 50 }, why: w('Rises in about 5 ms', 'lmr14030, 7.2.2.8'), at: [-40, -80, 0], pin: '1' },
        { ref: 'C4', is: { c: 100e-9, volts: 25 }, why: w('0.1 uF, 16 V or more, between BOOT and SW', 'lmr14030, 7.2.2.7'), at: [170, -20, 0], pin: '2' },
        { ref: 'D1', is: 'MBRS360T3G', why: w('Carries the coil\'s current between the pulses; its 60 V are the quarter above 40 V that the sheet asks for, and more', 'lmr14030, 7.2.2.5; mbrs360'), at: [230, -20, 2], pin: '1', text: [12, 4, 12, -8] },
        { ref: 'L1', is: row.coil, why: w(`${row.l * 1e6} uH: ${amps(ripple)} of ripple at 40 V; saturates at ${amps(row.sat)}, above the chip's own limit of 5.5 A`, 'lmr14030, equation 10 and 5.5; srn6045ta'), at: [330, -20, 1], pin: '1', text: [-20, 8, -20, -16] },
        { ref: 'R1', is: { r: 100e3 }, why: w('100 kOhm at the top of the divider', 'lmr14030, 7.2.2.1'), at: [410, -20, 0], pin: '1' }, { ref: 'R2', is: { r: row.bottom }, why: w(`Sets the output: 0.75 V x (1 + 100k/${ohms(row.bottom)}) = ${real.toFixed(2)} V`, 'lmr14030, equation 1'), at: [410, -60, 0], pin: '1' },
        { ref: 'C6', is: { c: 47e-6, volts: 16, diel: 'X5R', pkg: '1210' }, why: w('Two of 47 uF at the output', 'lmr14030, 7.2.2.4'), at: [470, -20, 0], pin: '1' }, { ref: 'C7', is: { c: 47e-6, volts: 16, diel: 'X5R', pkg: '1210' }, why: w('The second', 'lmr14030, 7.2.2.4'), at: [530, -20, 0], pin: '1' },
      ],
      nets: { VIN: ['U1.2', 'C1.1', 'C2.1', 'C3.1'], RT: ['U1.4', 'R3.1'], SS: ['U1.6', 'C8.1'], BOOT: ['U1.1', 'C4.1'], SW: ['U1.8', 'C4.2', 'D1.1', 'L1.1'], [rail]: ['L1.2', 'R1.1', 'C6.1', 'C7.1'], FB: ['U1.5', 'R1.2', 'R2.1'], GND: ['U1.7', 'U1.9', 'C1.2', 'C2.2', 'C3.2', 'R3.2', 'C8.2', 'D1.2', 'R2.2', 'C6.2', 'C7.2'] },
      open: { 'U1.3': w('Left open the converter is on: EN has a pull-up inside', 'lmr14030, 4') }, still: { 'R2.1': w('The feedback divider drives it', 'lmr14030, 6.3.5'), 'R3.1': w('A resistor to ground sets it', 'lmr14030, 6.3.8') },
      ports: [{ net: 'VIN', kind: 'supply in', about: 'The higher rail', volts: [Math.max(4, vout / 0.85), 40], stands: 44, through: { net: rail, times: vout / (num(v, 'vinMin') * 0.8) } }, { net: rail, kind: 'supply out', about: volts(vout), volts: [real * 0.97, real * 1.03], amps: load(2) }, GND],
      wires: ['U1.2 C3.1', 'C3.1 C2.1', 'C2.1 C1.1', 'C1.1 x-330', 'U1.4 x-100 R3.1', 'U1.6 x-40 C8.1', 'U1.1 R10 y20 C4.1', 'U1.8 C4.2', 'C4.2 D1.1', 'D1.1 L1.1', 'L1.2 R1.1', 'R1.1 C6.1', 'C6.1 C7.1', 'C7.1 x590', 'U1.5 R20 y-90 x380 y-60 R1.2', 'U1.7 U1.9'],
      power: [['VIN', '-330,-10'], [rail, '590,-20'], ...gnd(['C1.2', 'C2.2', 'C3.2', 'R3.2', 'C8.2', 'D1.2', 'R2.2', 'C6.2', 'C7.2', 'U1.7'])], labels: [], notes: [`Output 0.75 V x (1 + R1/R2) = ${real.toFixed(2)} V. Input ${volts(Math.max(4, vout / 0.85))} to 40 V, 500 kHz.`],
    };
  },
};

/** The least input that still gives 3.3 V at so many amperes: what is lost in the switch (100 mOhm, more when hot) and the coil, and a tenth of a volt to spare. */
const holds = (a: number): number => 3.4 + 0.2 * a;
export const BUCK_5V: Block = {
  id: 'buck-5v', title: '3.3 V from 5 V, step-down, 1.5 A', does: 'Makes 3.3 V at up to 1.5 A from 5 V with little heat: for Wi-Fi modules and anything above 150 mA.',
  sources: { tlv62569: { title: 'TI, TLV62569, SLVSDG1C, October 2017', url: ti('tlv62569') }, srn6045ta: { title: 'Bourns, SRN6045TA series, REV. 06/24', url: '' } },
  params: [{ name: 'vinMin', label: 'Input, at least', unit: 'V', default: 4.5, auto: { net: 'VIN', what: 'low' } }, { name: 'vin', label: 'Input, at most', unit: 'V', default: 5.5, auto: { net: 'VIN', what: 'high' } }, { name: 'iout', label: 'Load', unit: 'A', default: 0.5, auto: { net: '3V3', what: 'peak' } }],
  refuse: (v) => {
    const out: Why[] = []; if (num(v, 'vin') > 5.5) out.push(w(`It takes 5.5 V at most, and the input can reach ${volts(num(v, 'vin'))}.`, 'tlv62569, 6.3')); if (num(v, 'vinMin') < holds(num(v, 'iout'))) out.push(w(`It needs ${volts(holds(num(v, 'iout')))} to hold 3.3 V at ${amps(num(v, 'iout'))}, and the input can fall to ${volts(num(v, 'vinMin'))}.`, 'tlv62569, 7.3.2 and 6.5; rule'));
    if (num(v, 'iout') > 1.5) out.push(w(`It is held to 1.5 A for its heat, and the load is ${amps(num(v, 'iout'))}.`, 'tlv62569, 6.4 (188 degrees a watt); rule')); return out;
  },
  mind: [w('Its converter hums at 1.5 MHz: the coil and the input capacitor stand right beside it.', 'tlv62569, 1')],
  make: (v) => ({
    parts: [
      { ref: 'U1', is: 'TLV62569DBVR', why: w('2 A, 2.5 to 5.5 V, 1.5 MHz', 'tlv62569, 1 and 6.3'), at: [0, 0] }, { ref: 'C1', is: { c: 4.7e-6, volts: 16, pkg: '0805' }, why: w('4.7 uF at the input', 'tlv62569, 8.2.2.5'), at: [-110, -10, 0], pin: '1' },
      { ref: 'L1', is: 'SRN6045TA-2R2Y', why: w('2.2 uH is the sheet\'s standard value; far from saturating at the chip\'s limit of 3 A', 'tlv62569, table 4 and 6.5; srn6045ta'), at: [140, -10, 1], pin: '1', text: [-20, 8, -20, -16] },
      { ref: 'R1', is: { r: 453e3 }, why: w('Sets the output: 0.6 V x (1 + 453k/100k) = 3.32 V', 'tlv62569, equation 2'), at: [240, -10, 0], pin: '1' }, { ref: 'R2', is: { r: 100e3 }, why: w('100 kOhm, 200 kOhm at the most', 'tlv62569, 8.2.2.2'), at: [240, -50, 0], pin: '1' },
      { ref: 'C3', is: { c: 6.8e-12, volts: 50, diel: 'C0G' }, why: w('Across the upper resistor, with 100 kOhm below it', 'tlv62569, 8.2.2.2'), at: [300, -10, 0], pin: '1' }, { ref: 'C2', is: { c: 22e-6, volts: 10, diel: 'X5R', pkg: '0805' }, why: w('10 to 47 uF at the output', 'tlv62569, 8.2.2.5'), at: [360, -10, 0], pin: '1' },
    ],
    nets: { VIN: ['U1.4', 'U1.1', 'C1.1'], SW: ['U1.3', 'L1.1'], '3V3': ['L1.2', 'R1.1', 'C3.1', 'C2.1'], FB: ['U1.5', 'R1.2', 'R2.1', 'C3.2'], GND: ['U1.2', 'C1.2', 'R2.2', 'C2.2'] }, open: {}, still: { 'R2.1': w('The feedback divider drives it', 'tlv62569, 8.2.2.2') },
    ports: [{ net: 'VIN', kind: 'supply in', about: 'From 5 V or a cell', volts: [holds(num(v, 'iout')), 5.5], stands: 6, through: { net: '3V3', times: 3.3 / (num(v, 'vinMin') * 0.85) } }, { net: '3V3', kind: 'supply out', about: '3.3 V', volts: [3.23, 3.41], amps: load(1.5) }, GND],
    wires: ['U1.4 C1.1', 'C1.1 x-160', 'U1.1 L20 y-10', 'U1.3 L1.1', 'L1.2 R1.1', 'R1.1 C3.1', 'C3.1 C2.1', 'C2.1 x420', 'U1.5 R20 y-50 R1.2', 'R1.2 C3.2'], power: [['VIN', '-160,-10'], ['3V3', '420,-10'], ...gnd(['U1.2', 'C1.2', 'R2.2', 'C2.2'])], labels: [], notes: ['Output 0.6 V x (1 + R1/R2) = 3.32 V. Up to 1.5 A.'],
  }),
};

export const HEADER: Block = {
  id: 'header', title: 'Header', does: 'Brings nets out: a pin header of up to 40 pins, or screw terminals two by two.', sources: {},
  params: [{ name: 'pins', label: 'The nets, in order', default: '3V3 IO1 IO2 GND' }, { name: 'kind', label: 'What it is', default: 'pin header', choices: ['pin header', 'screw terminals'] }, { name: 'feeds', label: 'The supply it hands on', default: '' }, { name: 'amps', label: 'How much of it', unit: 'A', default: 0 }],
  refuse: (v) => { const n = String(v.pins).trim().split(/\s+/); return n.length > 40 || !n[0] ? [w('It has 1 to 40 pins.', RULE)] : num(v, 'amps') > (v.kind === 'pin header' ? 3 : 10) ? [w(`Its contacts carry ${v.kind === 'pin header' ? 3 : 10} A.`, RULE)] : []; },
  mind: [],
  make: (v) => {
    const n = String(v.pins).trim().split(/\s+/), terminals = v.kind !== 'pin header', at = (k: number): number => (terminals ? -40 * Math.floor(k / 2) - 10 * (k % 2) : -10 * k), id = (k: number): string => (terminals ? `J${Math.floor(k / 2) + 1}.${(k % 2) + 1}` : `J1.${k + 1}`), nets: Record<string, string[]> = {};
    n.forEach((x, k) => { if (x !== '-') (nets[x] ??= []).push(id(k)); });
    // (a ground's symbol is wider than a row: it stands beyond the names of the rows beside it)
    const longest = Math.max(20, ...n.filter((x) => x !== 'GND' && x !== '-').map((x) => (isSupply(x) ? 40 + x.length * 6 : Math.max(50, x.length * 5.6 + 16)))), out = (x: string): number => (x === 'GND' ? Math.ceil(longest / 10) * 10 : 20);
    const parts: BlockPart[] = terminals ? Array.from({ length: Math.ceil(n.length / 2) }, (_, k) => ({ ref: `J${k + 1}`, is: { symbol: 'Screw Terminal 2', pkg: 'Screw Terminal 5.08 mm 2' }, why: w('For wires', RULE), at: [0, -40 * k, 0], pin: '1', text: [16, -8, 34, -8] })) : [{ ref: 'J1', is: { symbol: `Header 1x${n.length}`, pkg: `HDR1X${n.length}` }, why: w('A row of pins 2.54 mm apart, in the order of the nets', RULE), at: [0, 0, 0], pin: '1', text: [0, 10, 0, -10 * n.length - 16] }];
    const open = Object.fromEntries([...n.map((x, k): [string, string] => [x, id(k)]).filter(([x]) => x === '-').map(([, p]) => p), ...(terminals && n.length % 2 ? [id(n.length)] : [])].map((p) => [p, w('Not used', RULE)]));
    return { parts, nets, open, ports: Object.keys(nets).map((x): Port => (x === 'GND' ? GND : x === v.feeds ? { net: x, kind: 'supply in', about: 'Handed on', amps: load(num(v, 'amps')) } : isSupply(x) ? { net: x, kind: 'supply in', about: 'Brought out', amps: load(0) } : { net: x, kind: 'line', about: 'Brought out' })), wires: n.flatMap((x, k) => (isSupply(x) ? [`${id(k)} L${out(x)}`] : [])), power: n.flatMap((x, k): [string, string, 'L'][] => (isSupply(x) ? [[x, `${-out(x)},${at(k)}`, 'L']] : [])), labels: n.flatMap((x, k): [string, string, 'L', number][] => (x === '-' || isSupply(x) ? [] : [[x, id(k), 'L', Math.max(50, Math.ceil((x.length * 5.6 + 16) / 10) * 10)]])), notes: at(0) === 0 && v.feeds ? [`${v.feeds}: up to ${amps(num(v, 'amps'))} for what is joined here.`] : [] };
  },
};

/** Volts at the lamps' usual current, as the maker of the numbers in numbers.ts gives them (white: the usual ones, with no number). */
const FALL: Record<string, number> = { Red: 2.0, Green: 2.0, Yellow: 2.0, Blue: 3.2, White: 3.2 };
export const LAMP: Block = {
  id: 'lamp', title: 'Lamp', does: 'Lights while a rail is there, or while a pin is high.', sources: {},
  params: [{ name: 'on', label: 'What lights it', default: 'rail', choices: ['rail', 'pin'] }, { name: 'net', label: 'The rail or the pin\'s net', default: '3V3' }, { name: 'v', label: 'Its volts', unit: 'V', default: 3.3, auto: { net: '@net', what: 'middle' } }, { name: 'ma', label: 'Its current', unit: 'mA', default: 2 }, { name: 'colour', label: 'Colour', default: 'Green', choices: Object.keys(FALL) }],
  refuse: (v) => (num(v, 'v') < FALL[String(v.colour)]! + 0.2 ? [w(`A ${String(v.colour).toLowerCase()} lamp needs about ${volts(FALL[String(v.colour)]! + 0.2)}, and there are ${volts(num(v, 'v'))}.`, RULE)] : []), mind: [w('The volts a lamp takes are its maker\'s typical ones at 20 mA; at 2 mA it takes a little less, and so gets a little more current.', RULE)],
  make: (v) => {
    const net = String(v.net), r = pick(((num(v, 'v') - FALL[String(v.colour)]!) / num(v, 'ma')) * 1000, 'E24'), i = (num(v, 'v') - FALL[String(v.colour)]!) / r, rail = v.on === 'rail';
    return { parts: [{ ref: 'R1', is: { r }, why: w(`${amps(i)} through the lamp`, RULE), at: [0, 0, 0], pin: '1' }, { ref: 'D1', is: { led: String(v.colour), pkg: '0603' }, why: w('The lamp', RULE), at: [0, -40, 0], pin: 'A', text: [16, 4, 16, -8] }], nets: { [net]: ['R1.1'], LAMP_A: ['R1.2', 'D1.A'], GND: ['D1.K'] }, open: {},
      ports: [rail ? { net, kind: 'supply in', about: 'What it shows', amps: load(i) } : { net, kind: 'input', about: 'High: lit', wants: 'pin' }, GND], wires: ['R1.2 D1.A'].filter(() => false), power: [...(rail ? [[net, 'R1.1'] as [string, string]] : []), ...gnd(['D1.K'])], labels: rail ? [] : [[net, 'R1.1', 'L']], notes: [] };
  },
};
export const BUTTON: Block = {
  id: 'button', title: 'Button', does: 'A push button to ground: the net is low while it is held.', sources: {}, params: [{ name: 'net', label: 'Its net', default: 'BUTTON' }, { name: 'pullup', label: 'A pull-up here (else the microcontroller\'s own)', default: true }], refuse: () => [], mind: [w('It bounces for some milliseconds: the program waits for it to settle.', RULE)],
  make: (v) => { const net = String(v.net), up = !!v.pullup; return { parts: [{ ref: 'SW1', is: 'TS-1187A-B-A-B', why: w('Push button', RULE), at: [0, 0], text: [-20, 18, -20, -24] }, ...(up ? [{ ref: 'R1', is: { r: 10e3 }, why: w('High while nobody presses', RULE), at: [80, 10, 0] as [number, number, number], pin: '2' }] : [])], nets: { [net]: ['SW1.C', 'SW1.D', ...(up ? ['R1.2'] : [])], GND: ['SW1.A', 'SW1.B'], ...(up ? { '3V3': ['R1.1'] } : {}) }, open: {},
    ports: [{ net, kind: 'output', about: 'Low while held', wants: 'pin' }, GND, ...(up ? [{ net: '3V3', kind: 'supply in' as const, about: '3.3 V', amps: load(0.0003) }] : [])], wires: ['SW1.C x100', 'SW1.D R10 y10', 'SW1.A L10 y-10 SW1.B'], power: [...(up ? [['3V3', 'R1.1'] as [string, string]] : []), ...gnd(['-50,-10'])], labels: [[net, '100,10', 'R']], notes: [] }; },
};
export const ANALOGUE_IN: Block = {
  id: 'analogue-in', title: 'Analogue input', does: 'Brings a sensor\'s 0 to 3.3 V in over a long wire: filtered, and safe against static and small mishaps.', sources: { bat54s: { title: 'Nexperia, BAT54 series, v.6, 1 July 2022', url: '' } },
  params: [{ name: 'net', label: 'The microcontroller\'s side', default: 'ANALOGUE' }, { name: 'wire', label: 'The wire\'s side', default: 'SENSOR' }], refuse: () => [],
  mind: [w('It takes signals of up to 3.3 V. A wire on 12 V puts 9 mA through R1 into the 3.3 V rail: no harm to the pin, as long as something on the rail takes them.', RULE), w('It passes what changes more slowly than about 1 kHz.', RULE)],
  make: (v) => { const net = String(v.net), wire = String(v.wire); return {
    parts: [{ ref: 'R1', is: { r: 1000 }, why: w('Holds back what comes in, and with C1 filters above 1.6 kHz', RULE), at: [0, 0, 1], pin: '1' }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('The filter, and a store for the converter\'s sampling', RULE), at: [70, 0, 0], pin: '1' }, { ref: 'D1', is: 'BAT54S,215', why: w('Leads what is above 3.3 V or below ground away from the pin', 'bat54s'), at: [130, -60, 0, true], pin: '3', text: [18, 4, 18, -8] }],
    nets: { [wire]: ['R1.1'], [net]: ['R1.2', 'C1.1', 'D1.3'], '3V3': ['D1.2'], GND: ['C1.2', 'D1.1'] }, open: {}, ports: [{ net: wire, kind: 'line', about: 'From the sensor' }, { net, kind: 'output', about: 'To an analogue pin', wants: 'adc' }, { net: '3V3', kind: 'supply in', about: '3.3 V', amps: load(0) }, GND],
    wires: ['R1.2 C1.1', 'C1.1 x210', '110,0 y-60 D1.3'], power: [['3V3', 'D1.2'], ...gnd(['C1.2', 'D1.1'])], labels: [[wire, 'R1.1', 'L'], [net, '210,0', 'R']], notes: [] }; },
};
/** The divider for each voltage: above the pin, below it, what is surely on and surely off. Reckoned with 1% resistors, 3.3 V to 5% and the narrowest inputs of the three microcontrollers (0.75 and 0.25 of their supply). */
export const SWITCHED: Record<string, { over: number; under: number; on: number; off: number }> = { 5: { over: 1000, under: 2000, on: 4, off: 1.1 }, 12: { over: 3900, under: 2000, on: 8, off: 2.2 }, 24: { over: 8200, under: 1600, on: 17, off: 4.5 } };
export const SWITCH_IN: Block = {
  id: 'switch-in', title: 'Input from a switch, to 24 V', does: 'Brings a switch or a sensor that gives 5, 12 or 24 V to a microcontroller\'s pin, safe against spikes and a wire the wrong way round.',
  sources: { s3: { title: 'Espressif, ESP32-S3-WROOM-1 datasheet, v1.8', url: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf' }, bat54s: { title: 'Nexperia, BAT54 series, v.6, 1 July 2022', url: '' } },
  params: [{ name: 'v', label: 'What the switch gives', unit: 'V', default: 24, choices: [5, 12, 24] }, { name: 'net', label: 'The microcontroller\'s side', default: 'SWITCH' }, { name: 'wire', label: 'The wire\'s side', default: 'SWITCH_WIRE' }], refuse: () => [],
  mind: [w('The switch joins the wire to its supply: high means on. A sensor that pulls its wire to ground (NPN) needs a resistor from the wire to its supply.', RULE), w('Contacts bounce for some milliseconds: the program waits them out.', RULE)],
  make: (v) => { const net = String(v.net), wire = String(v.wire), d = SWITCHED[String(v.v)] ?? SWITCHED[24]!; return {
    parts: [{ ref: 'R1', is: { r: d.over, pkg: '1206' }, why: w(`With R2 on from ${d.on} V and off below ${d.off} V; it stands 60 V for as long as a spike lasts`, 's3, table 6-3; worked out'), at: [0, 0, 1], pin: '1' }, { ref: 'R2', is: { r: d.under }, why: w('The other half of the divider; keeps the pin low while the wire is open', RULE), at: [70, 0, 0], pin: '1' },
      { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('Takes spikes and noise; pulses of up to 1 kHz pass', RULE), at: [140, 0, 0], pin: '1' }, { ref: 'D1', is: 'BAT54S,215', why: w('Leads what is above 3.3 V or below ground away from the pin', 'bat54s'), at: [200, -60, 0, true], pin: '3', text: [18, 4, 18, -8] }],
    nets: { [wire]: ['R1.1'], [net]: ['R1.2', 'R2.1', 'C1.1', 'D1.3'], '3V3': ['D1.2'], GND: ['R2.2', 'C1.2', 'D1.1'] }, open: {}, ports: [{ net: wire, kind: 'line', about: 'From the switch' }, { net, kind: 'output', about: 'High while the switch is on', wants: 'pin' }, { net: '3V3', kind: 'supply in', about: '3.3 V', amps: load(0) }, GND],
    wires: ['R1.2 R2.1', 'R2.1 C1.1', 'C1.1 x280', '180,0 y-60 D1.3'], power: [['3V3', 'D1.2'], ...gnd(['R2.2', 'C1.2', 'D1.1'])], labels: [[wire, 'R1.1', 'L'], [net, '280,0', 'R']], notes: [`On from ${d.on} V, off below ${d.off} V.`] }; },
};
