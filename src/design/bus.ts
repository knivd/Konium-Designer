/** Blocks 20 to 24: what hangs on an I2C bus: a clock, a memory, a fine thermometer, more analogue inputs, and a supply's meter. */
import { amps, load, num, ohms, type Block, type BlockPart, type Param, type Port, type Values, type Why } from './block';
const RULE = 'rule', w = (text: string, from: string): Why => ({ text, from }), GND: Port = { net: 'GND', kind: 'ground', about: 'Ground' };
const gnd = (l: string[]): [string, string][] => l.map((p) => ['GND', p]), ti = (n: string): string => `https://www.ti.com/lit/ds/symlink/${n}.pdf`;
const I2C = { title: 'NXP, UM10204, I2C-bus specification', url: '' }, V33: Port = { net: '3V3', kind: 'supply in', about: '3.3 V' };
const BUS: Param[] = [{ name: 'pullups', label: 'The bus\'s pull-ups are here', default: false }, { name: 'khz', label: 'Bus speed', unit: 'kHz', default: 100, choices: [100, 400] }];
const ONE_PAIR = w('One pair of pull-ups for a whole bus: a second device on it has none of its own.', 'i2c');
const LINES: Port[] = [{ net: 'I2C_SCL', kind: 'input', about: 'I2C clock', wants: 'i2c.scl' }, { net: 'I2C_SDA', kind: 'both', about: 'I2C data', wants: 'i2c.sda' }];
/** The bus's two lines from a chip's pins, at their heights, to labels on its left or right, with the pull-ups above them where they are here. */
function lines(v: Values, side: 'L' | 'R', x: number, scl: number, sda: number): { parts: BlockPart[]; pulls: boolean; wires: string[]; power: [string, string][]; labels: [string, string, 'L' | 'R'][]; nets: { v: string[]; scl: string[]; sda: string[] } } {
  const on = !!v.pullups, s = side === 'L' ? -1 : 1, r = num(v, 'khz') === 400 ? 2200 : 4700, x1 = x + s * 60, x2 = x + s * 110, end = x + s * 150;
  return {
    pulls: on, parts: on ? [{ ref: 'R1', is: { r }, why: w(`${ohms(r)}Ohm for ${num(v, 'khz')} kHz on a short bus`, 'i2c'), at: [x1, 40, 0], pin: '1' }, { ref: 'R2', is: { r }, why: w('The same on the data line', 'i2c'), at: [x2, 40, 0], pin: '1' }] : [],
    wires: [`${x},${scl} x${end}`, `${x},${sda} x${end}`, ...(on ? ['R1.1 R2.1', `R1.2 y${scl}`, `R2.2 y${sda}`] : [])], power: on ? [['3V3', 'R2.1']] : [], labels: [['I2C_SCL', `${end},${scl}`, side], ['I2C_SDA', `${end},${sda}`, side]],
    nets: on ? { v: ['R1.1', 'R2.1'], scl: ['R1.2'], sda: ['R2.2'] } : { v: [], scl: [], sda: [] },
  };
}

export const CLOCK: Block = {
  id: 'i2c-clock', title: 'Clock that keeps time without power', does: 'A real-time clock with its crystal inside, right to 2 ppm (a minute a year), kept going by a small cell; I2C at address 0x68.',
  sources: { ds3231: { title: 'Maxim, DS3231, Rev 10, March 2015', url: 'https://www.analog.com/media/en/technical-documentation/data-sheets/ds3231.pdf' }, ph: { title: 'JST, PH connector', url: '' }, i2c: I2C },
  params: [...BUS, { name: 'wake', label: 'Its alarm is joined to a pin (net CLOCK_ALARM)', default: false }],
  i2c: (v) => ({ net: 'I2C_SDA', address: 0x68, pulls: !!v.pullups }), refuse: () => [],
  mind: [ONE_PAIR, w('Its cell is a lithium primary one (CR2032 in a holder with a lead). It is never charged here: a rechargeable one runs flat in a few years.', RULE), w('No signals under the clock unless ground is between: its crystal is inside.', 'ds3231, handling')],
  make: (v) => {
    const l = lines(v, 'L', -20, -40, -50), a = !!v.wake;
    return {
      parts: [{ ref: 'U1', is: 'DS3231SN#T&R', why: w('2.3 to 5.5 V; 0.84 uA from the cell', 'ds3231, electrical characteristics'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 to 1 uF at VCC', 'ds3231, pin description'), at: [-10, 80, 0], pin: '1' },
        { ref: 'J1', is: 'S2B-PH-SM4-TB(LF)(SN)', why: w('For the holder of its cell; contact 1 is plus', 'ph'), at: [230, 40, 0, true], pin: '1', text: [0, 6, 0, -92] }, ...l.parts,
        ...(a ? [{ ref: 'R3', is: { r: 10e3 }, why: w('The alarm\'s output only pulls low', 'ds3231, pin description'), at: [190, -60, 0] as [number, number, number], pin: '1' }] : [])],
      nets: { '3V3': ['U1.2', 'C1.1', ...l.nets.v, ...(a ? ['R3.1'] : [])], CLOCK_CELL: ['U1.14', 'J1.1'], GND: ['U1.13', ...[5, 6, 7, 8, 9, 10, 11, 12].map((n) => `U1.${n}`), 'C1.2', 'J1.2', 'J1.MP'], I2C_SCL: ['U1.16', ...l.nets.scl], I2C_SDA: ['U1.15', ...l.nets.sda], ...(a ? { CLOCK_ALARM: ['U1.3', 'R3.2'] } : {}) },
      open: { 'U1.1': w('May stay open', 'ds3231, pin description'), 'U1.4': w('It has a pull-up inside, and none is to be added', 'ds3231, pin description'), ...(a ? {} : { 'U1.3': w('May stay open', 'ds3231, pin description') }) },
      ports: [{ ...V33, volts: [2.7, 5.5], amps: load(0.0003, 0.001) }, GND, ...LINES, ...(a ? [{ net: 'CLOCK_ALARM', kind: 'output' as const, about: 'Low at an alarm', wants: 'pin' }] : [])],
      wires: [...l.wires, 'U1.2 y80 C1.1', 'U1.14 y40 J1.1', 'J1.2 L10 y0', 'U1.13 U1.12', ...(a ? ['U1.3 x140 y-100 R3.2'] : [])],
      power: [['3V3', '50,80'], ...l.power, ...gnd(['C1.2', '220,0', 'U1.13', 'J1.MP']), ...(a ? [['3V3', 'R3.1'] as [string, string]] : [])], labels: [...l.labels, ...(a ? [['CLOCK_ALARM', 'R3.2', 'R'] as [string, string, 'R']] : [])], notes: ['Address 0x68. Contact 1 of J1 is the cell\'s plus.'],
    };
  },
};

export const MEMORY: Block = {
  id: 'i2c-memory', title: 'Memory that keeps, 64 kbit', does: 'Keeps 8 kilobytes of settings or readings without power; I2C at address 0x50 to 0x57.',
  sources: { m24c64: { title: 'ST, M24C64, DS6638 Rev 38, February 2023', url: 'https://www.st.com/resource/en/datasheet/m24c64-f.pdf' }, i2c: I2C },
  params: [...BUS, { name: 'at', label: 'Its place: 0x50 and this many more', default: 0, choices: [0, 1, 2, 3, 4, 5, 6, 7] }], i2c: (v) => ({ net: 'I2C_SDA', address: 0x50 + num(v, 'at'), pulls: !!v.pullups }), refuse: () => [],
  mind: [ONE_PAIR, w('Writing is always allowed: its protection pin is tied to ground.', 'm24c64, 2.4'), w('A page takes 5 ms to write: the program asks until it answers.', RULE)],
  make: (v) => {
    const l = lines(v, 'L', -20, -40, -50), n = num(v, 'at'), bits: [string, boolean][] = [['U1.1', !!(n & 1)], ['U1.2', !!(n & 2)], ['U1.3', !!(n & 4)]], up = bits.filter(([, b]) => b).map(([p]) => p), low = bits.filter(([, b]) => !b).map(([p]) => p);
    return {
      parts: [{ ref: 'U1', is: 'M24C64-RMN6TP', why: w('1.8 to 5.5 V, 1 MHz', 'm24c64, table 10'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('10 to 100 nF by its supply pin', 'm24c64, 2.6.1'), at: [120, 40, 0], pin: '1' }, ...l.parts],
      nets: { '3V3': ['U1.8', 'C1.1', ...l.nets.v, ...up], GND: ['U1.4', 'U1.7', 'C1.2', ...low], I2C_SCL: ['U1.6', ...l.nets.scl], I2C_SDA: ['U1.5', ...l.nets.sda] }, open: {},
      ports: [{ ...V33, volts: [1.8, 5.5], amps: load(0.0001, 0.003) }, GND, ...LINES], wires: [...l.wires, 'U1.8 y40 C1.1', 'U1.7 x-40 y-110', ...bits.map(([p, b], k) => (b ? `${p} x${120 + 40 * k}` : `${p} x110`)), ...(low.length ? [`110,${-40 - 10 * bits.findIndex(([, b]) => !b)} y-80`] : [])],
      power: [['3V3', '40,40'], ...l.power, ...bits.flatMap(([, b], k): [string, string][] => (b ? [['3V3', `${120 + 40 * k},${-40 - 10 * k}`]] : [])), ...gnd(['U1.4', 'C1.2', '-40,-110', ...(low.length ? ['110,-80'] : [])])], labels: l.labels, notes: [`Address 0x${(0x50 + n).toString(16)}.`],
    };
  },
};

export const FINE_THERMOMETER: Block = {
  id: 'i2c-thermometer', title: 'Thermometer to a tenth of a degree, I2C', does: 'Measures the board\'s temperature to 0.1 degree from -20 to 50; I2C at address 0x48 or 0x49.',
  sources: { tmp117: { title: 'TI, TMP117, SNOSD82D, September 2022', url: ti('tmp117') }, i2c: I2C },
  params: [...BUS, { name: 'second', label: 'At 0x49, beside another one', default: false }], i2c: (v) => ({ net: 'I2C_SDA', address: v.second ? 0x49 : 0x48, pulls: !!v.pullups }), refuse: () => [],
  mind: [ONE_PAIR, w('It measures the board where it stands: for the air, a narrow tongue with slots about it. Nothing warm beside it, the pull-ups included.', 'tmp117, 10.1'), w('Its large pad is best left without solder: no paste there.', 'tmp117, 9 and 10.1')],
  make: (v) => {
    const l = lines(v, 'L', -20, -30, -40), up = !!v.second;
    return {
      parts: [{ ref: 'U1', is: 'TMP117AIDRVR', why: w('0.1 degree at the most from -20 to 50', 'tmp117, 6.5'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF at its supply', 'tmp117, 8.2.1'), at: [130, 40, 0], pin: '1' }, ...l.parts],
      nets: { '3V3': ['U1.5', 'C1.1', ...l.nets.v, ...(up ? ['U1.4'] : [])], GND: ['U1.2', 'C1.2', ...(up ? [] : ['U1.4'])], I2C_SCL: ['U1.1', ...l.nets.scl], I2C_SDA: ['U1.6', ...l.nets.sda] }, open: { 'U1.3': w('May stay open', 'tmp117, 8.2.1') },
      ports: [{ ...V33, volts: [1.8, 5.5], amps: load(0.00002, 0.0003) }, GND, ...LINES], wires: [...l.wires, 'U1.5 y40 C1.1', up ? 'U1.4 x-50' : 'U1.4 x-40 y-100'],
      power: [['3V3', '50,40'], ...l.power, ...(up ? [['3V3', '-50,-60', 'L'] as [string, string, 'L']] : []), ...gnd(['U1.2', 'C1.2', ...(up ? [] : ['-40,-100'])])], labels: l.labels, notes: [`Address 0x${up ? 49 : 48}.`],
    };
  },
};

export const FOUR_ANALOGUE: Block = {
  id: 'i2c-analogue', title: 'Four more analogue inputs, 16 bits', does: 'Four analogue inputs of 0 to 3.3 V read to 0.1 mV over I2C, for a microcontroller that has too few or none good enough; address 0x48 or 0x49.',
  sources: { ads1115: { title: 'TI, ADS1115, SBAS444E', url: ti('ads1115') }, i2c: I2C },
  params: [...BUS, { name: 'at', label: 'Its place: 0x48 and this many more', default: 0, choices: [0, 1] }], i2c: (v) => ({ net: 'I2C_SDA', address: 0x48 + num(v, 'at'), pulls: !!v.pullups }), refuse: () => [],
  mind: [ONE_PAIR, w('Its inputs stand its own supply and no more: a sensor on a long wire comes in through the analogue input block.', 'ads1115, 5.3'), w('It takes 860 readings a second at the most, one input at a time.', RULE)],
  make: (v) => {
    const l = lines(v, 'R', 140, -50, -40), up = num(v, 'at') === 1, ins = [4, 5, 6, 7];
    return {
      parts: [{ ref: 'U1', is: 'ADS1115IDGSR', why: w('16 bits, 2.0 to 5.5 V, 0.15 mA', 'ads1115, 1'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF by its supply pin', 'ads1115, 10.2'), at: [10, 80, 0], pin: '1' }, ...l.parts],
      nets: { '3V3': ['U1.8', 'C1.1', ...l.nets.v, ...(up ? ['U1.1'] : [])], GND: ['U1.3', 'C1.2', ...(up ? [] : ['U1.1'])], I2C_SCL: ['U1.10', ...l.nets.scl], I2C_SDA: ['U1.9', ...l.nets.sda], ...Object.fromEntries(ins.map((p, k) => [`AIN${k}`, [`U1.${p}`]])) },
      open: { 'U1.2': w('May stay open', 'ads1115, 9.1.4') }, ports: [{ ...V33, volts: [2, 5.5], amps: load(0.0002, 0.0003) }, GND, ...LINES, ...ins.map((_, k): Port => ({ net: `AIN${k}`, kind: 'input', about: `Input ${k}, 0 to 3.3 V`, spare: w('Not used in this design: may stay open', 'ads1115, 9.1.4') }))],
      wires: [...l.wires, 'U1.8 y80 C1.1', up ? 'U1.1 x-50' : 'U1.1 x-40 y-130'], power: [['3V3', '60,80'], ...l.power, ...(up ? [['3V3', '-50,-90', 'L'] as [string, string, 'L']] : []), ...gnd(['U1.3', 'C1.2', ...(up ? [] : ['-40,-130'])])],
      labels: [...l.labels, ...ins.map((p, k): [string, string, 'L', number] => [`AIN${k}`, `U1.${p}`, 'L', 70])], notes: [`Address 0x${48 + num(v, 'at')}.`],
    };
  },
};

/** The shunt: its millivolts at the most within the meter's 81.9, its heat within half a watt. */
const SHUNT = 0.015;
export const METER: Block = {
  id: 'supply-meter', title: 'Current and voltage monitor for a supply', does: 'Measures the current through a wire, both ways, and its voltage, for a battery or a supply of up to 36 V and 4 A: two screw terminals, the shunt between them; I2C at address 0x40 or 0x41.',
  sources: { ina226: { title: 'TI, INA226, SBOS547C, August 2026', url: ti('ina226') }, wsl: { title: 'Vishay, WSL2512, 1 W', url: '' }, i2c: I2C },
  params: [...BUS, { name: 'amps', label: 'The most that flows', unit: 'A', default: 3 }, { name: 'second', label: 'At 0x41, beside another one', default: false }], i2c: (v) => ({ net: 'I2C_SDA', address: v.second ? 0x41 : 0x40, pulls: !!v.pullups }),
  refuse: (v) => (num(v, 'amps') > 4 ? [w(`It is made for 4 A at the most, not for ${amps(num(v, 'amps'))}: more asks for wider copper and a shunt of its own beside the battery.`, 'rule')] : []),
  mind: [ONE_PAIR, w(`One step is ${(2.5e-6 / SHUNT * 1000).toFixed(2)} mA. A current is positive from J1 to J2.`, 'ina226, 7.1.2'), w('The two thin tracks from the shunt to R1 and R2 start at the shunt\'s own pads and carry nothing else: check that on the board.', 'ina226, 8.4.1'), w('There is no fuse in the wire: put one at the battery.', RULE)],
  make: (v) => {
    const l = lines(v, 'R', 110, -40, -30), up = !!v.second;
    return {
      parts: [{ ref: 'U1', is: 'INA226AIDGSR', why: w('0 to 36 V, 81.92 mV over the shunt', 'ina226, 5.5'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF by its supply pin', 'ina226, 8.3'), at: [0, 80, 0], pin: '1' }, ...l.parts,
        { ref: 'R3', is: { r: SHUNT, pkg: '2512' }, why: w(`15 mOhm: ${(num(v, 'amps') * SHUNT * 1000).toFixed(0)} mV and ${(num(v, 'amps') ** 2 * SHUNT).toFixed(2)} W at ${amps(num(v, 'amps'))}`, 'ina226, 5.5; wsl'), at: [-330, -30, 0], pin: '1' }, { ref: 'R4', is: { r: 10 }, why: w('Guards the input against fast edges', 'ina226, 6.4.2'), at: [-220, -20, 1], pin: '1', text: [-14, 8, 4, 8] }, { ref: 'R5', is: { r: 10 }, why: w('The same on the other side', 'ina226, 6.4.2'), at: [-220, -70, 1], pin: '1', text: [-14, 8, 4, 8] },
        { ref: 'C2', is: { c: 100e-9, volts: 16 }, why: w('With R4 and R5 calms what is faster than the monitor', 'ina226, 6.4.2'), at: [-140, -20, 0], pin: '1' },
        { ref: 'J1', is: { symbol: 'Screw Terminal 2', pkg: 'Screw Terminal 5.08 mm 2' }, why: w('From the battery or the supply: contact 1 is plus', RULE), at: [-420, -20, 0, true], pin: '1', text: [-20, 26, -20, 14] }, { ref: 'J2', is: { symbol: 'Screw Terminal 2', pkg: 'Screw Terminal 5.08 mm 2' }, why: w('On to what it feeds: contact 1 is plus', RULE), at: [-420, -80, 0, true], pin: '1', text: [-20, 14, -20, -62] }],
      nets: { '3V3': ['U1.6', 'C1.1', ...l.nets.v, ...(up ? ['U1.2'] : [])], GND: ['U1.7', 'U1.1', 'C1.2', 'J1.2', 'J2.2', ...(up ? [] : ['U1.2'])], I2C_SCL: ['U1.5', ...l.nets.scl], I2C_SDA: ['U1.4', ...l.nets.sda],
        METER_IN: ['J1.1', 'R3.1', 'R4.1'], METER_OUT: ['J2.1', 'R3.2', 'R5.1', 'U1.8'], SHUNT_P: ['R4.2', 'C2.1', 'U1.10'], SHUNT_N: ['R5.2', 'C2.2', 'U1.9'] },
      open: { 'U1.3': w('May stay open', 'ina226, 6.3.1.2') }, still: { 'R4.2': w('The supply that is measured sets it', RULE), 'R5.2': w('The supply that is measured sets it', RULE), 'R3.2': w('The supply that is measured sets it', RULE) },
      ports: [{ ...V33, volts: [2.7, 5.5], amps: load(0.0004) }, GND, ...LINES], wires: [...l.wires, 'U1.6 y80 C1.1', 'J1.1 x-330 R3.1', '-330,-20 R4.1', 'R3.2 y-80 J2.1', '-330,-70 R5.1', '-330,-80 y-100 x-60 y-50 U1.8', 'R4.2 C2.1', '-140,-20 x-40 y-30 U1.10', 'R5.2 x-140 C2.2', '-140,-70 x-80 y-40 U1.9', 'J1.2 R10 y-50', 'J2.2 R10 y-110', up ? 'U1.2 x-30' : 'U1.2 x-30 y-130', up ? 'U1.1 x-30 y-130' : 'U1.1 x-30'],
      power: [['3V3', '50,80'], ...l.power, ...(up ? [['3V3', '-30,-70', 'L'] as [string, string, 'L']] : []), ...gnd(['U1.7', 'C1.2', '-410,-50', '-410,-110', '-30,-130'])], labels: l.labels, notes: [`Address 0x${up ? 41 : 40}. ${amps(num(v, 'amps'))} is ${(num(v, 'amps') * SHUNT * 1000).toFixed(0)} mV over R3. Up to 36 V and 4 A.`],
    };
  },
};
