/** Blocks 25 to 28: what a board moves, lights and says: a motor both ways, a stepper motor, a strip of addressable lights, a loudspeaker. */
import { amps, load, num, ohms, pick, volts, type Block, type BlockPart, type Port, type Values, type Why } from './block';
const RULE = 'rule', w = (text: string, from: string): Why => ({ text, from }), GND: Port = { net: 'GND', kind: 'ground', about: 'Ground' };
const gnd = (l: string[]): [string, string][] => l.map((p) => ['GND', p]), ti = (n: string): string => `https://www.ti.com/lit/ds/symlink/${n}.pdf`;
const terminal = (ref: string, why: string, at: BlockPart['at'], text: BlockPart['text']): BlockPart => ({ ref, is: { symbol: 'Screw Terminal 2', pkg: 'Screw Terminal 5.08 mm 2' }, why: w(why, RULE), at, pin: '1', text });

/** What the DRV8871 may carry for good: 565 mOhm, 1.4 times that when hot, 48 degrees a watt (its sheet's own reckoning), to 125 degrees. */
const bridgeMean = (ta: number): number => Math.sqrt((125 - ta) / 48 / (0.565 * 1.4)), limitOf = (r: number): number => 64e3 / r;
const bridgeR = (v: Values): number => pick(64e3 / num(v, 'limit'), 'E96');
export const MOTOR: Block = {
  id: 'motor-bridge', title: 'DC motor, both ways', does: 'Drives a brushed DC motor of 6.5 to 24 V forwards and backwards, its speed set by pulses, with its current held under a limit.',
  sources: { drv8871: { title: 'TI, DRV8871, SLVSCY9B', url: ti('drv8871') } },
  params: [{ name: 'mean', label: 'What the motor takes while it runs', unit: 'A', default: 1 }, { name: 'limit', label: 'Its current is held to (starting and stalled)', unit: 'A', default: 2, min: 0.5, max: 3.2 }, { name: 'ta', label: 'Air about it, at most', unit: 'C', default: 40 }],
  refuse: (v) => {
    const out: Why[] = [], m = bridgeMean(num(v, 'ta')); if (num(v, 'mean') > m) out.push(w(`It would pass 125 degrees above ${amps(m)} for good in air of ${num(v, 'ta')} degrees, and the motor takes ${amps(num(v, 'mean'))}.`, 'drv8871, 6.4 and 10.4'));
    if (num(v, 'limit') > 3.2) out.push(w('Its limit goes up to 3.2 A: above that its own guard against a short may switch it off.', 'drv8871, 6.5')); if (num(v, 'limit') < num(v, 'mean')) out.push(w('The limit is below what the motor takes while it runs.', RULE)); return out;
  },
  mind: [
    w('IN1 high and IN2 low: forwards; the other way round: backwards; both high: brake; both low: it runs out, and the chip sleeps after a millisecond.', 'drv8871, table 1'), w('The limit is held within 8 %: a stalled motor stays at it, and warms.', 'drv8871, 6.5'),
    w('A motor that brakes pushes current back into its supply: a supply that can\'t take it is lifted.', RULE), w('Give the chip\'s pad a few square centimetres of ground copper with vias under it.', 'drv8871, 10.1'),
  ],
  make: (v) => {
    const r = bridgeR(v), i = limitOf(r);
    return {
      parts: [{ ref: 'U1', is: 'DRV8871DDAR', why: w('6.5 to 45 V, 3.6 A in peaks', 'drv8871, 6.3'), at: [0, 0] }, { ref: 'R1', is: { r }, why: w(`Holds the current to 64 kV / ${ohms(r)}Ohm = ${amps(i)}`, 'drv8871, equation 1'), at: [-60, -60, 0], pin: '1' },
        { ref: 'C1', is: { c: 100e-9, volts: 100 }, why: w('0.1 uF at the supply pin VM', 'drv8871, 5'), at: [120, 50, 0], pin: '1' }, { ref: 'C2', is: { symbol: 'Polarised Capacitor', value: '47u', can: 'Can 8x10.2', volts: 50 }, why: w('A store for the motor\'s starts', 'drv8871, figure 7'), at: [180, 50, 0], pin: '1' }, terminal('J1', 'For the motor', [270, -30, 0], [0, 14, 0, -30])],
      nets: { VLOAD: ['U1.5', 'C1.1', 'C2.1'], MOTOR_A: ['U1.6', 'J1.1'], MOTOR_B: ['U1.8', 'J1.2'], ILIM: ['U1.4', 'R1.1'], IN1: ['U1.3'], IN2: ['U1.2'], GND: ['U1.1', 'U1.7', 'U1.9', 'R1.2', 'C1.2', 'C2.2'] }, open: {},
      ports: [{ net: 'VLOAD', kind: 'supply in', about: 'The motor\'s supply', volts: [6.5, 30], stands: 45, amps: load(num(v, 'mean'), i * 1.08) }, GND, { net: 'IN1', kind: 'input', about: 'Forwards (pulses set the speed)', wants: 'pin' }, { net: 'IN2', kind: 'input', about: 'Backwards', wants: 'pin' }],
      wires: ['U1.5 y50 C1.1', 'C1.1 C2.1', 'U1.6 J1.1', 'U1.8 J1.2', 'U1.4 R1.1', 'U1.1 U1.9'], power: [['VLOAD', '50,50'], ...gnd(['R1.2', 'C1.2', 'C2.2', 'U1.7'])], labels: [['IN1', 'U1.3', 'L', 70], ['IN2', 'U1.2', 'L', 70]], notes: [`${amps(num(v, 'mean'))} for good, held to ${amps(i)} when it starts or stalls.`],
    };
  },
};

/** One volt at VREF is one ampere at the top of the wave: 1 / (5 x 0.2 Ohm). */
const SENSE = 0.2, STEPS: Record<string, [number, number, number]> = { 1: [0, 0, 0], 2: [0, 0, 1], 4: [0, 1, 0], 8: [0, 1, 1], 16: [1, 0, 0], 32: [1, 0, 1] };
export const STEPPER: Block = {
  id: 'stepper', title: 'Stepper motor driver', does: 'Turns a stepper motor with two windings by a step and a direction signal, from 12 or 24 V, up to 1.5 A a winding, in steps down to a thirty-second.',
  sources: { drv8825: { title: 'TI, DRV8825, SLVSA73F, July 2014', url: ti('drv8825') } },
  params: [{ name: 'amps', label: 'Current in a winding, at the top of its wave', unit: 'A', default: 1, min: 0.5, max: 1.5 }, { name: 'steps', label: 'Steps to a full step', default: 16, choices: [1, 2, 4, 8, 16, 32] }],
  refuse: (v) => (num(v, 'amps') > 1.5 || num(v, 'amps') < 0.5 ? [w(`It is made for 0.5 to 1.5 A a winding on a board without a heat sink, not for ${amps(num(v, 'amps'))}.`, 'drv8825, 7.4 and 11.3; rule')] : []),
  mind: [
    w('Never pull the motor\'s plug or loosen its wires while it is powered: the spark kills the driver.', RULE), w('It holds the motor with full current while it stands still: STEPPER_OFF high lets it go.', 'drv8825, 8.3.6'), w('Its pad needs ground copper on both sides with vias under it.', 'drv8825, 11.3.2'),
    w('A missed step is not seen: the program finds its zero by a switch.', RULE),
  ],
  make: (v) => {
    const i = num(v, 'amps'), low = 10e3, high = pick(low * (3.3 / (i * 5 * SENSE) - 1), 'E96'), ref = 3.3 * low / (low + high), m = STEPS[String(v.steps)]!, modes: [string, number, number][] = [['26', m[0], -130], ['25', m[1], -120], ['24', m[2], -110]], up = modes.filter(([, b]) => b), down = modes.filter(([, b]) => !b);
    return {
      parts: [{ ref: 'U1', is: 'DRV8825PWPR', why: w('8.2 to 45 V, 2.5 A with cooling', 'drv8825, 7.1 and 7.3'), at: [0, 0], text: [0, 8, 78, 8] },
        { ref: 'C1', is: { c: 100e-9, volts: 100 }, why: w('0.1 uF at VMA', 'drv8825, 10'), at: [130, 80, 0], pin: '1' }, { ref: 'C2', is: { c: 100e-9, volts: 100 }, why: w('0.1 uF at VMB', 'drv8825, 10'), at: [190, 80, 0], pin: '1' }, { ref: 'C3', is: { symbol: 'Polarised Capacitor', value: '47u', can: 'Can 8x10.2', volts: 50 }, why: w('A store by the driver', 'drv8825, 11.1'), at: [250, 80, 0], pin: '1' }, { ref: 'C4', is: { symbol: 'Polarised Capacitor', value: '47u', can: 'Can 8x10.2', volts: 50 }, why: w('The second half: the sheet\'s own circuit has 100 uF', 'drv8825, 9.2.1'), at: [320, 80, 0], pin: '1' },
        { ref: 'R1', is: { r: SENSE, pkg: '2512' }, why: w(`Measures a winding: ${(i * i * SENSE * 0.5).toFixed(2)} W`, 'drv8825, equation 1'), at: [230, -60, 1], pin: '1', text: [-14, 8, 4, 8] }, { ref: 'R2', is: { r: SENSE, pkg: '2512' }, why: w('The other winding', 'drv8825, equation 1'), at: [230, -100, 1], pin: '1', text: [-14, 8, 4, 8] },
        { ref: 'C5', is: { c: 10e-9, volts: 50 }, why: w('0.01 uF for its charge pump', 'drv8825, 6'), at: [190, -170, 0], pin: '1' }, { ref: 'C6', is: { c: 100e-9, volts: 50 }, why: w('0.1 uF from VCP to VM', 'drv8825, 6'), at: [250, -190, 0], pin: '2' }, { ref: 'R3', is: { r: 1e6 }, why: w('1 MOhm beside it', 'drv8825, 6'), at: [300, -190, 0], pin: '2' },
        { ref: 'C7', is: { c: 1e-6, volts: 16 }, why: w('0.47 uF or more at its 3.3 V', 'drv8825, 6'), at: [170, -240, 0], pin: '1' }, { ref: 'R4', is: { r: high }, why: w(`Sets VREF to ${ref.toFixed(2)} V: ${amps(ref / (5 * SENSE))} a winding`, 'drv8825, equation 1'), at: [-150, -130, 0], pin: '1' }, { ref: 'R5', is: { r: low }, why: w('The lower half; the two take 0.1 to 0.3 mA of the 1 mA there is', 'drv8825, 7.3'), at: [-150, -170, 0], pin: '1' },
        terminal('J1', 'For the first winding', [440, -30, 0], [0, 14, 0, -30]), terminal('J2', 'For the second winding', [440, -100, 0], [0, 14, 0, -30])],
      nets: { VLOAD: ['U1.4', 'U1.11', 'C1.1', 'C2.1', 'C3.1', 'C4.1', 'C6.1', 'R3.1'], COIL_A1: ['U1.5', 'J1.1'], COIL_A2: ['U1.7', 'J1.2'], COIL_B1: ['U1.10', 'J2.1'], COIL_B2: ['U1.8', 'J2.2'], ISEN_A: ['U1.6', 'R1.1'], ISEN_B: ['U1.9', 'R2.1'], CP1: ['U1.1', 'C5.1'], CP2: ['U1.2', 'C5.2'], VCP: ['U1.3', 'C6.2', 'R3.2'],
        DRIVER_3V: ['U1.15', 'C7.1', 'R4.1', 'U1.16', 'U1.17', ...up.map(([p]) => `U1.${p}`)], VREF: ['U1.12', 'U1.13', 'R4.2', 'R5.1'], STEP: ['U1.22'], DIR: ['U1.20'], STEPPER_OFF: ['U1.21'], GND: ['U1.14', 'U1.28', 'U1.29', 'C1.2', 'C2.2', 'C3.2', 'C4.2', 'R1.2', 'R2.2', 'C7.2', 'R5.2', ...down.map(([p]) => `U1.${p}`)] },
      open: { 'U1.19': w('Open: mixed decay', 'drv8825, 8.3.3'), 'U1.23': w('Not connected inside', 'drv8825, 6'), 'U1.18': w('Its fault output is not used', RULE), 'U1.27': w('Its home output is not used', RULE) },
      ports: [{ net: 'VLOAD', kind: 'supply in', about: 'The motor\'s supply', volts: [8.3, 30], stands: 45, amps: load(i, i * 1.4) }, GND, { net: 'STEP', kind: 'input', about: 'A step at each rise', wants: 'pin' }, { net: 'DIR', kind: 'input', about: 'Which way', wants: 'pin' }, { net: 'STEPPER_OFF', kind: 'input', about: 'High: the motor is let go', wants: 'pin', loose: true }],
      wires: ['U1.4 y80 C1.1', 'U1.4 U1.11', 'C1.1 C2.1', 'C2.1 C3.1', 'C3.1 C4.1', 'U1.6 R1.1', 'U1.9 R2.1', 'U1.1 x190 C5.1', 'U1.2 x170 y-210 x190 C5.2', 'U1.3 x160 y-220 x250 C6.2', '250,-220 x300 R3.2', 'C6.1 R3.1', 'U1.15 x150 y-240 C7.1',
        'U1.12 U1.13', 'U1.12 x-150 R4.2', 'U1.14 U1.29', 'U1.16 x-60', 'U1.17 x-60 y-80', ...modes.map(([p, b]) => (b ? `U1.${p} x-60` : `U1.${p} x-40`)), `-40,${Math.min(...down.map(([, , y]) => y))} y-100`],
      power: [['VLOAD', '60,80'], ['VLOAD', '275,-150'], ...gnd(['C1.2', 'C2.2', 'C3.2', 'C4.2', 'R1.2', 'R2.2', 'C7.2', 'R5.2', 'U1.28']), ['GND', '-40,-100', 'L']],
      labels: [['COIL_A1', 'U1.5', 'R', 60], ['COIL_A2', 'U1.7', 'R', 60], ['COIL_B1', 'U1.10', 'R', 60], ['COIL_B2', 'U1.8', 'R', 60], ['COIL_A1', 'J1.1', 'L', 60], ['COIL_A2', 'J1.2', 'L', 60], ['COIL_B1', 'J2.1', 'L', 60], ['COIL_B2', 'J2.2', 'L', 60], ['STEP', 'U1.22', 'L', 90], ['DIR', 'U1.20', 'L', 90], ['STEPPER_OFF', 'U1.21', 'L', 90], ['DRIVER_3V', '-60,-80', 'L'], ['DRIVER_3V', 'R4.1', 'L'], ['DRIVER_3V', 'C7.1', 'R'], ...up.map(([, , y]): [string, string, 'L'] => ['DRIVER_3V', `-60,${y}`, 'L'])],
      notes: [`${amps(ref / (5 * SENSE))} a winding at the top of the wave. ${Number(v.steps) === 1 ? 'Full steps' : `1/${v.steps} steps`}.`],
    };
  },
};

/** Addressable lights at full white: three colours of 20 mA. */
const EACH = 0.06;
export const STRIP: Block = {
  id: 'led-strip', title: 'LED strip, addressable, 5 V', does: 'Drives a strip of WS2812B or like lights: raises the 3.3 V data to 5 V, and feeds a short strip from the board or leaves a long one on its own supply.',
  sources: { lvc1t45: { title: 'TI, SN74LVC1T45, SCES515N, June 2024', url: ti('sn74lvc1t45') }, ws2812b: { title: 'Worldsemi, WS2812B', url: 'https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf' }, fk: { title: 'Panasonic, FK series', url: '' } },
  params: [{ name: 'lights', label: 'How many lights', default: 30 }, { name: 'feed', label: 'The strip\'s 5 V', default: 'board', choices: ['board', 'own supply'] }, { name: 'net', label: 'The data\'s net', default: 'STRIP_DATA' }],
  refuse: (v) => (v.feed === 'board' && num(v, 'lights') * EACH > 2 ? [w(`${num(v, 'lights')} lights take ${amps(num(v, 'lights') * EACH)} when all are white, and the board's terminal and tracks are made for 2 A: give the strip its own supply ("own supply"), its ground joined to the board's.`, 'ws2812b; rule')] : []),
  mind: [w('All white takes 60 mA a light. A program that never goes above a quarter of that needs a quarter of the supply; nothing here holds it to that.', 'ws2812b'), w('A strip of more than a metre or two is fed at both ends, or its far end turns red.', RULE), w('Ground is joined before 5 V, and the strip is never plugged in while it is powered.', RULE)],
  make: (v) => {
    const fed = v.feed === 'board', data = String(v.net);
    return {
      parts: [{ ref: 'U1', is: 'SN74LVC1T45DBVR', why: w('Takes 2.0 V for high at 3.3 V and gives 5 V; the lights ask for 3.5 V', 'lvc1t45, 5.3; ws2812b'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('At its 3.3 V side', 'lvc1t45, 8.4.1'), at: [-50, 60, 0], pin: '1' }, { ref: 'C2', is: { c: 100e-9, volts: 16 }, why: w('At its 5 V side', 'lvc1t45, 8.4.1'), at: [110, 60, 0], pin: '1' },
        { ref: 'R1', is: { r: 330 }, why: w('Calms the edge on the wire and spares the first light', RULE), at: [120, -40, 1], pin: '1' }, terminal('J1', 'Data and ground of the strip', [230, -40, 0], [0, 14, 0, -30]),
        ...(fed ? [terminal('J2', '5 V and ground of the strip', [320, 50, 0], [0, 14, 0, -30]), { ref: 'C3', is: { symbol: 'Polarised Capacitor', value: '1000u', can: 'Can 10x10.2', volts: 10 }, why: w('A store for sudden changes of light', 'fk; rule'), at: [230, 60, 0] as [number, number, number], pin: '1' }] satisfies BlockPart[] : [])],
      nets: { '3V3': ['U1.1', 'U1.5', 'C1.1'], '5V': ['U1.6', 'C2.1', ...(fed ? ['C3.1', 'J2.1'] : [])], GND: ['U1.2', 'C1.2', 'C2.2', 'J1.2', ...(fed ? ['C3.2', 'J2.2'] : [])], [data]: ['U1.3'], STRIP_5V_DATA: ['U1.4', 'R1.1'], STRIP_OUT: ['R1.2', 'J1.1'] }, open: {},
      ports: [{ net: '3V3', kind: 'supply in', about: '3.3 V', volts: [3, 3.6], amps: load(0.0001) }, { net: '5V', kind: 'supply in', about: '5 V', volts: [4.2, 5.5], amps: load(fed ? num(v, 'lights') * EACH : 0.002) }, GND, { net: data, kind: 'input', about: 'The lights\' data', wants: 'pin' }],
      wires: ['U1.1 y60 C1.1', 'U1.6 y60 C2.1', 'U1.4 R1.1', 'R1.2 J1.1', 'J1.2 L10 y-90', 'U1.5 x-60', ...(fed ? ['C2.1 C3.1', 'C3.1 x280 y50 J2.1', 'J2.2 L10 y20'] : [])],
      power: [['3V3', '20,60'], ['5V', fed ? '170,60' : '60,60'], ['3V3', '-60,-50', 'L'], ...gnd(['U1.2', 'C1.2', 'C2.2', '220,-90', ...(fed ? ['C3.2', '310,20'] : [])])] as [string, string, 'L'?][], labels: [[data, 'U1.3', 'L', 90]], notes: [fed ? `${num(v, 'lights')} lights: ${amps(num(v, 'lights') * EACH)} when all are white.` : 'The strip has its own 5 V supply: its ground is joined here, its plus is not.'],
    };
  },
};

const GAINS: Record<string, number> = { 9: 0, 12: 1, 15: 2 }, HALVES: Record<string, number> = { both: 634e3, right: 210e3 };
export const SPEAKER: Block = {
  id: 'speaker-amp', title: 'Loudspeaker amplifier, I2S', does: 'Plays digital sound (I2S) through one loudspeaker: 3 W into 4 Ohm or 1.8 W into 8 Ohm from 5 V.',
  sources: { max98357: { title: 'Maxim, MAX98357A, 19-6779 Rev 13, July 2019', url: 'https://www.analog.com/media/en/technical-documentation/data-sheets/MAX98357A-MAX98357B.pdf' } },
  params: [{ name: 'side', label: 'What it plays', default: 'both', choices: ['both', 'left', 'right'] }, { name: 'gain', label: 'Gain', unit: 'dB', default: 9, choices: [9, 12, 15] }, { name: 'ohms', label: 'The loudspeaker', unit: 'Ohm', default: 8, choices: [4, 8] }],
  refuse: () => [],
  mind: [w('No filter: the wire to the loudspeaker stays short, or it disturbs radios.', 'max98357, filterless operation'), w('A small loudspeaker of 1 W is easily blown at 5 V: the program holds the volume down.', RULE), w('Neither of the loudspeaker\'s wires is ground: both are driven.', 'max98357, pin description')],
  make: (v) => {
    const g = GAINS[String(v.gain)]!, half = HALVES[String(v.side)], peak = v.ohms === 4 ? 0.75 : 0.42;
    return {
      parts: [{ ref: 'U1', is: 'MAX98357AETE+T', why: w('2.5 to 5.5 V, no clock of its own needed', 'max98357, features'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF at its supply', 'max98357, power-supply input'), at: [130, 60, 0], pin: '1' }, { ref: 'C2', is: { c: 22e-6, volts: 10, diel: 'X5R', pkg: '0805' }, why: w('10 uF or more beside it', 'max98357, power-supply input'), at: [190, 60, 0], pin: '1' },
        ...(half ? [{ ref: 'R1', is: { r: half }, why: w(v.side === 'both' ? 'Plays the two sides mixed: 634 kOhm from 3.3 V' : 'Plays the right side: 210 kOhm from 3.3 V', 'max98357, table 6'), at: [-130, -80, 1] as [number, number, number], pin: '1', text: [-14, 8, 4, 8] as [number, number, number, number] }] : []), ...(g === 2 ? [{ ref: 'R2', is: { r: 100e3 }, why: w('15 dB: 100 kOhm to ground', 'max98357, electrical characteristics'), at: [-60, -100, 0] as [number, number, number], pin: '1' }] : []), terminal('J1', 'For the loudspeaker', [230, -40, 0], [0, 14, 0, -30])],
      nets: { '5V': ['U1.7', 'U1.8', 'C1.1', 'C2.1'], '3V3': [half ? 'R1.1' : 'U1.4'], ...(half ? { AMP_MODE: ['R1.2', 'U1.4'] } : {}), ...(g === 2 ? { AMP_GAIN: ['R2.1', 'U1.2'] } : {}), I2S_DATA: ['U1.1'], I2S_BCLK: ['U1.16'], I2S_LRCLK: ['U1.14'], SPEAKER_A: ['U1.9', 'J1.1'], SPEAKER_B: ['U1.10', 'J1.2'], GND: ['U1.3', 'U1.11', 'U1.15', 'U1.17', 'C1.2', 'C2.2', ...(g === 1 ? ['U1.2'] : g === 2 ? ['R2.2'] : [])] },
      open: { ...Object.fromEntries([5, 6, 12, 13].map((n) => [`U1.${n}`, w('Not connected inside', 'max98357, pin description')])), ...(g === 0 ? { 'U1.2': w('Open: 9 dB', 'max98357, electrical characteristics') } : {}) }, ...(half ? { still: { 'R1.2': w('R1 against the 100 kOhm inside sets it', 'max98357, table 6') } } : {}),
      ports: [{ net: '5V', kind: 'supply in', about: '5 V', volts: [2.7, 5.55], amps: load(peak / 4, peak) }, { net: '3V3', kind: 'supply in', about: '3.3 V, for its mode pin', volts: [3, 3.6], amps: load(0.00005) }, GND, { net: 'I2S_DATA', kind: 'input', about: 'Sound data', wants: 'i2s.data' }, { net: 'I2S_BCLK', kind: 'input', about: 'Bit clock', wants: 'i2s.bclk' }, { net: 'I2S_LRCLK', kind: 'input', about: 'Left and right clock', wants: 'i2s.lrclk' }],
      wires: ['U1.7 y60 C1.1', 'U1.7 U1.8', 'C1.1 C2.1', 'U1.9 J1.1', 'U1.10 J1.2', 'U1.3 U1.17', ...(half ? ['R1.2 U1.4'] : ['U1.4 x-60']), ...(g === 1 ? ['U1.2 x-40 y-120'] : g === 2 ? ['U1.2 x-60 R2.1'] : [])],
      power: [['5V', '60,60'], half ? ['3V3', 'R1.1', 'L'] : ['3V3', '-60,-80', 'L'], ...gnd(['U1.11', 'C1.2', 'C2.2', ...(g === 1 ? ['-40,-120'] : g === 2 ? ['R2.2'] : [])])] as [string, string, 'L'?][],
      labels: [['I2S_DATA', 'U1.1', 'L', 150], ['I2S_BCLK', 'U1.16', 'L', 150], ['I2S_LRCLK', 'U1.14', 'L', 150]], notes: [`${v.side === 'both' ? 'Both sides mixed' : `The ${v.side} side`}, ${v.gain} dB. ${volts(5)}, up to ${amps(peak)} when loud.`],
    };
  },
};
