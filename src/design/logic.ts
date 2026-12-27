/** Blocks 5 to 10: two microcontrollers with all they need, CAN, RS-485, a climate sensor, and a switched output. */
import { amps, load, num, ohms, volts, type Block, type BlockPart, type Port, type Values, type Why } from './block';
const RULE = 'rule', w = (text: string, from: string): Why => ({ text, from }), st = (n: string) => `https://www.st.com/resource/en/datasheet/${n}.pdf`;
const gnd = (l: string[]): [string, string][] => l.map((p) => ['GND', p]);
const GND: Port = { net: 'GND', kind: 'ground', about: 'Ground' };

/* ── STM32G431 ── */
const G4 = { left: { 2: 'PC13', 3: 'PC14', 4: 'PC15', 8: 'PA0', 9: 'PA1', 10: 'PA2', 11: 'PA3', 12: 'PA4', 13: 'PA5', 14: 'PA6', 15: 'PA7', 30: 'PA8', 31: 'PA9', 32: 'PA10', 33: 'PA11', 34: 'PA12', 37: 'SWDIO', 38: 'SWCLK', 39: 'PA15' },
  right: { 16: 'PB0', 17: 'PB1', 18: 'PB2', 40: 'PB3', 41: 'PB4', 42: 'PB5', 43: 'PB6', 44: 'PB7', 46: 'PB9', 22: 'PB10', 25: 'PB11', 26: 'PB12', 27: 'PB13', 28: 'PB14', 29: 'PB15' } };
/** What the free pins can do (table 13 of the sheet; the analogue inputs by table 12). A design takes its pins from here, never from memory. */
const G4_FUNCTIONS: Record<string, string[]> = {
  PA0: ['adc'], PA1: ['adc', 'usart2.de'], PA2: ['adc', 'usart2.tx'], PA3: ['adc', 'usart2.rx'], PA4: ['adc'], PA5: ['adc', 'spi1.sck'], PA6: ['adc', 'spi1.miso'], PA7: ['adc', 'spi1.mosi'], PA8: ['i2c2.sda'], PA9: ['usart1.tx', 'i2c2.scl'], PA10: ['usart1.rx'],
  PA11: ['can1.rx', 'usb1.dn'], PA12: ['can1.tx', 'usb1.dp', 'usart1.de'], PA15: ['i2c1.scl'], PB0: ['adc'], PB1: ['adc'], PB2: ['adc'], PB3: ['spi3.sck'], PB4: ['spi3.miso'], PB5: ['spi3.mosi'], PB6: [], PB7: ['i2c1.sda'], PB9: ['i2c1.sda'],
  PB10: ['usart3.tx'], PB11: ['usart3.rx', 'adc'], PB12: ['adc'], PB13: ['spi2.sck'], PB14: ['spi2.miso', 'usart3.de', 'adc'], PB15: ['spi2.mosi', 'adc'], PC13: [], PC14: [], PC15: [],
};
export const STM32G4: Block = {
  id: 'mcu-stm32g431', title: 'STM32G431 with all it needs', does: 'A 170 MHz Cortex-M4 microcontroller with CAN FD and USB: its supplies, reset, start-up choice, crystal and programming header.',
  sources: { ds12589: { title: 'ST, STM32G431x6/x8/xB, DS12589 Rev 6, October 2021', url: st('stm32g431cb') }, an5093: { title: 'ST, AN5093 Rev 2, October 2019', url: 'https://www.st.com/resource/en/application_note/an5093-getting-started-with-stm32g4-series--hardware-development-boards-stmicroelectronics.pdf' }, x322516: { title: 'YXC, X322516MLB4SI, 16 MHz, 9 pF, 50 Ohm (LCSC C13738)', url: 'https://www.lcsc.com/product-detail/SMD-Crystal-Resonators_Yangxing-Tech-X322516MLB4SI_C13738.html' } },
  params: [{ name: 'crystal', label: 'Crystal (needed for CAN; not for USB)', default: true }, { name: 'header', label: 'Programming header', default: true }],
  refuse: () => [],
  mind: [
    w('PB8 is read at reset to choose where the program starts: it is kept low here. CAN on PB8 would hold it high, and the chip would start its loader instead: CAN goes on PA11 and PA12.', 'ds12589, table 12; an5093, table 5'),
    w('CAN and USB share PA11 and PA12: a board has one or the other.', 'ds12589, table 13'), w('VREF+ is tied to VDDA: the reference inside must stay off.', 'ds12589, 3.11.1'),
    w('The clock inside is within 1 % from 0 to 85 degrees and drifts to 2 % beyond: too much for CAN, so a CAN board has the crystal.', 'ds12589, table 42'),
  ],
  functions: (v) => Object.fromEntries([...Object.entries(G4_FUNCTIONS), ...(v.crystal ? [] : [['PF0', []], ['PF1', []]] as [string, string[]][])].map(([p, f]) => [p, [...f, 'pin']])),
  careful: { PC13: 'it gives 3 mA at most: no lamp on it', PC14: 'it gives 3 mA at most: no lamp on it', PC15: 'it gives 3 mA at most: no lamp on it' },
  make: (v) => {
    const x = !!v.crystal, h = !!v.header, cap = (ref: string, c: number, volts: number, k: number, text: string, from: string, pkg?: string): BlockPart => ({ ref, is: { c, volts, ...(pkg ? { pkg } : {}) }, why: w(text, from), at: [310 + 50 * k, 20, 0], pin: '1' });
    const bank = [cap('C1', 100e-9, 16, 0, 'One at each VDD pin', 'ds12589, figure 16'), cap('C2', 100e-9, 16, 1, 'One at each VDD pin', 'ds12589, figure 16'), cap('C3', 100e-9, 16, 2, 'One at each VDD pin', 'ds12589, figure 16'), cap('C4', 4.7e-6, 16, 3, 'One for them all', 'ds12589, figure 16', '0805'),
      cap('C5', 100e-9, 16, 4, 'At VBAT, which is joined to VDD as there is no battery', 'an5093, 2.1.3'), cap('C6', 1e-6, 16, 5, 'At VDDA', 'ds12589, figure 16'), cap('C7', 10e-9, 50, 6, 'At VDDA', 'ds12589, figure 16'), cap('C8', 1e-6, 16, 7, 'At VREF+', 'ds12589, figure 16'), cap('C9', 100e-9, 16, 8, 'At VREF+', 'ds12589, figure 16')];
    const cl = 8.2e-12, free = { ...G4.left, ...G4.right } as Record<string, string>;
    return {
      parts: [{ ref: 'U1', is: 'STM32G431CBT6', why: w('170 MHz, 128 KB flash, 32 KB RAM, CAN FD, USB', 'ds12589'), at: [0, 0] }, ...bank,
        { ref: 'C10', is: { c: 100e-9, volts: 16 }, why: w('Keeps short disturbances off the reset', 'an5093, 2.2.3'), at: [-120, 0, 0], pin: '1' },
        { ref: 'R1', is: { r: 10e3 }, why: w('Holds BOOT0 low: the chip starts the program in its flash', 'an5093, table 5'), at: [330, -220, 0], pin: '1' },
        ...(x ? [{ ref: 'Y1', is: 'X322516MLB4SI', why: w('16 MHz; the chip takes 4 to 48 MHz', 'ds12589, 3.13'), at: [-170, -110, 3] as [number, number, number], text: [14, 8, -30, -62] as [number, number, number, number] },
          { ref: 'C11', is: { c: cl, volts: 50, diel: 'C0G' }, why: w('Twice (9 pF less about 5 pF of the board and the pins) = 8 pF', 'x322516; ds12589, 5.3.7'), at: [-280, -70, 0] as [number, number, number], pin: '1' },
          { ref: 'C12', is: { c: cl, volts: 50, diel: 'C0G' }, why: w('The same on the other side', 'x322516; ds12589, 5.3.7'), at: [-280, -150, 0] as [number, number, number], pin: '1' }] : []),
        ...(h ? [{ ref: 'J1', is: { symbol: 'Header 1x5', value: 'SWD', pkg: 'HDR1X5' }, why: w('Supply, data, clock, reset and ground for the programmer', 'an5093, table 8'), at: [430, -110, 0] as [number, number, number], pin: '1', text: [0, 10, 0, -66] as [number, number, number, number] }] : [])],
      nets: { '3V3': ['U1.1', 'U1.20', 'U1.21', 'U1.24', 'U1.36', 'U1.48', ...bank.map((c) => `${c.ref}.1`), ...(h ? ['J1.1'] : [])], GND: ['U1.19', 'U1.23', 'U1.35', 'U1.47', ...bank.map((c) => `${c.ref}.2`), 'C10.2', 'R1.2', ...(x ? ['Y1.2', 'Y1.4', 'C11.2', 'C12.2'] : []), ...(h ? ['J1.5'] : [])],
        NRST: ['U1.7', 'C10.1', ...(h ? ['J1.4'] : [])], BOOT0: ['U1.45', 'R1.1'], SWDIO: ['U1.37', ...(h ? ['J1.2'] : [])], SWCLK: ['U1.38', ...(h ? ['J1.3'] : [])],
        ...(x ? { OSC_IN: ['U1.5', 'Y1.1', 'C11.1'], OSC_OUT: ['U1.6', 'Y1.3', 'C12.1'] } : { PF0: ['U1.5'], PF1: ['U1.6'] }), ...Object.fromEntries(Object.entries(free).filter(([, n]) => !/^SW/.test(n)).map(([p, n]) => [n, [`U1.${p}`]])) },
      open: {},
      ports: [{ net: '3V3', kind: 'supply in', about: '3.3 V', volts: [1.71, 3.6], amps: load(0.05, 0.1) }, GND, ...[...Object.values(free).filter((n) => !h || !/^SW/.test(n)), ...(x ? [] : ['PF0', 'PF1'])].map((n): Port => ({ net: n, kind: 'both', about: `Pin ${n}` }))],
      wires: ['U1.1 U1.48', 'U1.48 C1.1', ...bank.slice(1).map((c, k) => `${bank[k]!.ref}.1 ${c.ref}.1`), 'U1.7 x-40 y0 C10.1', 'U1.19 U1.47', 'U1.45 R1.1',
        ...(x ? ['U1.5 x-120 Y1.1', 'Y1.1 C11.1', 'U1.6 x-120 y-150 Y1.3', 'Y1.3 C12.1', 'Y1.2 L20 y-120', 'Y1.4 L20'] : []), ...(h ? ['J1.1 L50 U10', 'J1.5 L50'] : [])],
      power: [['3V3', '210,20'], ...gnd(['U1.23', ...bank.map((c) => `${c.ref}.2`), 'C10.2', 'R1.2', ...(x ? ['-220,-120', 'C11.2', 'C12.2'] : [])]), ...(h ? [['3V3', '380,-100'] as [string, string], ['GND', '380,-150'] as [string, string]] : [])],
      labels: [['NRST', 'C10.1', 'L'], ['BOOT0', '270,-220'], ...Object.entries(G4.left).map(([p, n]): [string, string, 'L', number] => [n, `U1.${p}`, 'L', 50]), ...Object.entries(G4.right).map(([p, n]): [string, string, 'R', number] => [n, `U1.${p}`, 'R', 40]),
        ...(x ? [] : [['PF0', 'U1.5', 'L', 50], ['PF1', 'U1.6', 'L', 50]] as [string, string, 'L', number][]), ...(h ? [['SWDIO', 'J1.2', 'L', 50], ['SWCLK', 'J1.3', 'L', 50], ['NRST', 'J1.4', 'L', 50]] as [string, string, 'L', number][] : [])],
      notes: ['C1 to C3: one at each VDD pin. C5 at VBAT, C6 and C7 at VDDA, C8 and C9 at VREF+.', 'PB8 is BOOT0: low at reset. CAN goes on PA11 (RX) and PA12 (TX), not on PB8.'],
    };
  },
};

/* ── ESP32-S3 ── */
const S3 = { left: { 39: 1, 38: 2, 15: 3, 4: 4, 5: 5, 6: 6, 7: 7, 12: 8, 17: 9, 18: 10, 19: 11, 20: 12, 21: 13, 22: 14 }, right: { 8: 15, 9: 16, 10: 17, 11: 18, 13: 19, 14: 20, 23: 21, 31: 38, 32: 39, 33: 40, 34: 41, 35: 42, 26: 45, 16: 46, 24: 47, 25: 48 } };
export const ESP32S3: Block = {
  id: 'mcu-esp32-s3', title: 'ESP32-S3 module with all it needs', does: 'A Wi-Fi and Bluetooth module with 16 MB of flash: its supply, power-up delay, and the two buttons that reset it and start its loader.',
  sources: { wroom: { title: 'Espressif, ESP32-S3-WROOM-1 and WROOM-1U, v1.8', url: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf' } },
  params: [{ name: 'usb', label: 'USB on IO19 and IO20', default: true }, { name: 'mean', label: 'What it takes on average (0.15 when it sends now and then, 0.36 when it never stops)', unit: 'A', default: 0.15 }],
  refuse: () => [],
  mind: [
    w('Its supply must be able to give 500 mA: sending takes 355 mA in peaks.', 'wroom, 6.2 and table 6-4'), w('IO35, IO36 and IO37 belong to the memory inside this module: they can\'t be used.', 'wroom, table 3-1, note b'),
    w('IO0, IO3, IO45 and IO46 are read at reset: nothing may pull them the other way then.', 'wroom, 4'), w('No copper, on any layer, under or beside the antenna at the top of the module.', 'wroom, 10'),
    w('Analogue inputs go on IO1 to IO10 (converter 1).', RULE),
  ],
  functions: (v) => Object.fromEntries([...Object.values(S3.left), ...Object.values(S3.right)].map((n): [string, string[]] => (v.usb && n === 19 ? ['USB_DN', ['usb1.dn']] : v.usb && n === 20 ? ['USB_DP', ['usb1.dp']] : [`IO${n}`, [...(n <= 10 ? ['adc'] : []), 'any', 'pin']])).concat([['TXD0', ['uart0.tx']], ['RXD0', ['uart0.rx']]])),
  careful: { IO3: 'it is read at reset', IO45: 'it is read at reset: high, it would set the memory to 1.8 V', IO46: 'it is read at reset: it must be low when the loader is asked for' },
  make: (v) => {
    const name = (n: number): string => (v.usb && n === 19 ? 'USB_DN' : v.usb && n === 20 ? 'USB_DP' : `IO${n}`), left = Object.entries(S3.left), right = Object.entries(S3.right), io = [...left, ...right].map(([p, n]): [string, string] => [name(n), `U1.${p}`]);
    return {
      parts: [
        { ref: 'U1', is: 'ESP32-S3-WROOM-1-N16R8', why: w('Two cores at 240 MHz, 16 MB flash, 8 MB PSRAM, its own antenna', 'wroom, 1'), at: [0, 0] },
        { ref: 'C1', is: { c: 22e-6, volts: 10, diel: 'X5R', pkg: '0805' }, why: w('22 uF at the supply', 'wroom, figure 9-1'), at: [160, 40, 0], pin: '1' }, { ref: 'C2', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF beside it', 'wroom, figure 9-1'), at: [210, 40, 0], pin: '1' },
        { ref: 'R1', is: { r: 10e3 }, why: w('With C3 holds the chip off for 10 ms while its supply rises', 'wroom, 9'), at: [-130, -40, 0], pin: '2' }, { ref: 'C3', is: { c: 1e-6, volts: 16 }, why: w('10 kOhm and 1 uF', 'wroom, 9'), at: [-180, -40, 0], pin: '1' },
        { ref: 'SW1', is: 'TS-1187A-B-A-B', why: w('Resets the module', 'wroom, figure 9-1'), at: [-290, -50], text: [-20, 18, -20, -24] },
        { ref: 'R2', is: { r: 10e3 }, why: w('Keeps IO0 high at reset; the pull-up inside is weak (45 kOhm)', 'wroom, table 4-1 and table 6-3'), at: [-160, -160, 0], pin: '2' },
        { ref: 'SW2', is: 'TS-1187A-B-A-B', why: w('Held at reset it starts the loader', 'wroom, table 4-3'), at: [-290, -170], text: [-20, 18, -20, -24] },
      ],
      nets: { '3V3': ['U1.2', 'C1.1', 'C2.1', 'R1.1', 'R2.1'], GND: ['U1.1', 'U1.40', 'U1.41', 'C1.2', 'C2.2', 'C3.2', 'SW1.A', 'SW1.B', 'SW2.A', 'SW2.B'], EN: ['U1.3', 'R1.2', 'C3.1', 'SW1.C', 'SW1.D'], IO0: ['U1.27', 'R2.2', 'SW2.C', 'SW2.D'], TXD0: ['U1.37'], RXD0: ['U1.36'], ...Object.fromEntries(io.map(([n, p]) => [n, [p]])) },
      open: Object.fromEntries(['28', '29', '30'].map((p) => [`U1.${p}`, w('The memory inside the module uses it', 'wroom, table 3-1, note b')])),
      still: { 'C3.1': w('R1 and C3 raise it', 'wroom, 9') },
      ports: [{ net: '3V3', kind: 'supply in', about: '3.3 V, able to give 500 mA', volts: [3.0, 3.6], amps: load(num(v, 'mean'), 0.355), asks: 0.5 }, GND, { net: 'TXD0', kind: 'both', about: 'Serial out (loader and log)' }, { net: 'RXD0', kind: 'both', about: 'Serial in' }, ...io.map(([n]): Port => ({ net: n, kind: 'both', about: n }))],
      wires: ['U1.2 y40 C1.1', 'C1.1 C2.1', 'U1.3 R1.2', 'R1.2 C3.1', 'C3.1 SW1.C', 'SW1.D R10 y-40', 'SW1.A L10 y-60 SW1.B', 'U1.27 x-100 y-160 R2.2', 'R2.2 SW2.C', 'SW2.D R10 y-160', 'SW2.A L10 y-180 SW2.B', 'U1.1 U1.41'],
      power: [['3V3', 'U1.2'], ['3V3', 'R1.1'], ['3V3', 'R2.1'], ...gnd(['C1.2', 'C2.2', 'C3.2', '-340,-60', '-340,-180', 'U1.40'])].map(([n, p]): [string, string] => (p === 'U1.2' ? [n, '110,40'] : [n!, p!])),
      labels: [['EN', '-70,-40'], ['IO0', '-130,-160'], ['TXD0', 'U1.37', 'L', 50], ['RXD0', 'U1.36', 'L', 50], ...left.map(([p, n]): [string, string, 'L', number] => [name(n), `U1.${p}`, 'L', 50]), ...right.map(([p, n]): [string, string, 'R', number] => [name(n), `U1.${p}`, 'R', 60])],
      notes: ['The supply must give 500 mA. IO35 to IO37 serve the memory inside the module. No copper by the antenna.'],
    };
  },
};

/* ── the two buses: a pair of lines to the right of the transceiver, 120 apart, with what belongs across them ── */
const CAN_SOURCES = { tja1051: { title: 'NXP, TJA1051, 28 November 2017', url: 'https://www.nxp.com/docs/en/data-sheet/TJA1051.pdf' }, nup2105: { title: 'onsemi, NUP2105L/D, Rev. 13', url: 'https://www.onsemi.com/pdf/datasheet/nup2105l-d.pdf' } };
export const CAN: Block = {
  id: 'bus-can', title: 'CAN bus, to 5 Mbit/s', does: 'Joins a 3.3 V microcontroller to a CAN or CAN FD bus; its two lines stand a short to a 24 V battery.',
  sources: CAN_SOURCES, params: [{ name: 'end', label: 'At an end of the bus (terminated)', default: true }],
  refuse: () => [], mind: [w('A bus has 120 Ohm at its two ends and nowhere else.', 'ISO 11898-2'), w('It needs 5 V as well as 3.3 V: up to 70 mA while it sends.', 'tja1051, table 7')],
  make: (v) => ({
    parts: [
      { ref: 'U1', is: 'TJA1051T/3/1J', why: w('Its bus pins stand 58 V either way, and its logic pins follow the microcontroller\'s supply', 'tja1051, table 5'), at: [0, 0] },
      { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF at VCC', RULE), at: [-30, 60, 0], pin: '1' }, { ref: 'C2', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF at VIO', RULE), at: [90, 60, 0], pin: '1' },
      ...(v.end ? [{ ref: 'R1', is: { r: 60.4, pkg: '1206' }, why: w('Half of the 120 Ohm at an end of the bus', 'ISO 11898-2; tja1051, figure 8'), at: [220, 0, 0] as [number, number, number], pin: '1' }, { ref: 'R2', is: { r: 60.4, pkg: '1206' }, why: w('The other half', 'ISO 11898-2; tja1051, figure 8'), at: [220, -100, 0] as [number, number, number], pin: '1' },
        { ref: 'C3', is: { c: 4.7e-9, volts: 100 }, why: w('Quietens what both lines carry together', 'tja1051, table 7 (CSPLIT)'), at: [280, -70, 0] as [number, number, number], pin: '1' }] : []),
      { ref: 'D1', is: 'NUP2105LT1G', why: w('Static and surges on the two lines go to ground here; it lets 24 V pass by', 'nup2105'), at: [380, -30] },
    ],
    nets: { '5V': ['U1.3', 'C1.1'], '3V3': ['U1.5', 'C2.1'], GND: ['U1.2', 'U1.8', 'C1.2', 'C2.2', 'D1.3', ...(v.end ? ['C3.2'] : [])], CAN_TX: ['U1.1'], CAN_RX: ['U1.4'], CANH: ['U1.7', 'D1.1', ...(v.end ? ['R1.1'] : [])], CANL: ['U1.6', 'D1.2', ...(v.end ? ['R2.2'] : [])], ...(v.end ? { SPLIT: ['R1.2', 'R2.1', 'C3.1'] } : {}) },
    open: {},
    ports: [{ net: '5V', kind: 'supply in', about: '5 V for the bus', volts: [4.5, 5.5], amps: load(0.05, 0.07) }, { net: '3V3', kind: 'supply in', about: 'The microcontroller\'s supply', volts: [2.8, 5.5], amps: load(0.001) }, GND, { net: 'CAN_TX', kind: 'input', about: 'From the microcontroller', wants: 'can.tx' }, { net: 'CAN_RX', kind: 'output', about: 'To the microcontroller', wants: 'can.rx' }, { net: 'CANH', kind: 'line', about: 'The bus' }, { net: 'CANL', kind: 'line', about: 'The bus' }],
    wires: ['U1.3 y60 C1.1', 'C1.1 x-80', 'U1.5 y60 C2.1', 'C2.1 x170', 'U1.8 L20 y-80', 'U1.7 R20 y0 x470', 'U1.6 R40 y-140 x470', 'D1.1 x340 y0', 'D1.2 x350 y-140', ...(v.end ? ['R1.2 R2.1', '220,-70 C3.1'] : [])],
    power: [['5V', '-80,60'], ['3V3', '170,60'], ...gnd(['U1.2', '-40,-80', 'C1.2', 'C2.2', 'D1.3', ...(v.end ? ['C3.2'] : [])])],
    labels: [['CAN_TX', 'U1.1', 'L'], ['CAN_RX', 'U1.4', 'L'], ['CANH', '470,0', 'R'], ['CANL', '470,-140', 'R']],
    notes: [v.end ? 'Terminated: for a board at an end of the bus.' : 'Not terminated: for a board along the bus. S low: it sends and listens.'],
  }),
};

const biased = (up: number, down: number): number => (3.3 * 60) / (up + down + 60);
export const RS485: Block = {
  id: 'bus-rs485', title: 'RS-485, half duplex, 3.3 V', does: 'Joins a microcontroller\'s serial port to an RS-485 pair, protected, with the termination and the resting level its place on the bus asks for.',
  sources: { sp3485: { title: 'Exar (MaxLinear), SP3485, revision of 19 June 2012', url: '' }, sm712: { title: 'Littelfuse, SM712, 2019', url: 'https://www.littelfuse.com/products/tvs-diode-arrays/general-purpose-esd-protection/sm712/sm712_02htg.aspx' } },
  params: [{ name: 'place', label: 'Its place on the bus', default: 'end with bias', choices: ['along it', 'end', 'end with bias'] }],
  refuse: () => [],
  mind: [w('A bus has two ends with 120 Ohm each and one place that sets its resting level: one board of all is "end with bias".', RULE), w('With the two lines at rest and terminated the receiver sees no difference and its output may be anything: that is what R3 and R4 are for.', 'sp3485, electrical characteristics (threshold 200 mV)'), w('Makers name A and B the two ways round: here A is the line that is higher at rest.', 'sp3485, table 1')],
  make: (v) => {
    const end = v.place !== 'along it', bias = v.place === 'end with bias', rb = 390, mv = Math.round(biased(rb, rb) * 1000);
    return {
      parts: [
        { ref: 'U1', is: 'SP3485EN-L/TR', why: w('3.3 V, 10 Mbit/s, -7 to 12 V on the bus', 'sp3485'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF at its supply', RULE), at: [90, 60, 0], pin: '1' },
        { ref: 'R1', is: { r: 10e3 }, why: w('Listening, not sending, while the microcontroller starts', RULE), at: [-150, -60, 0], pin: '1' },
        ...(end ? [{ ref: 'R2', is: { r: 120, pkg: '1206' }, why: w('The end of the line', 'TIA-485'), at: [190, -50, 0] as [number, number, number], pin: '1' }] : []),
        ...(bias ? [{ ref: 'R3', is: { r: rb }, why: w(`${mv} mV between the lines at rest, over the 200 mV the receiver needs, with 120 Ohm at both ends`, 'sp3485, threshold; worked out'), at: [250, 40, 0] as [number, number, number], pin: '1' }, { ref: 'R4', is: { r: rb }, why: w('The same to ground', 'sp3485, threshold; worked out'), at: [250, -140, 0] as [number, number, number], pin: '1' }] : []),
        { ref: 'D1', is: 'SM712-02HTG', why: w('Made for RS-485: lets -7 to 12 V pass by and takes surges to ground', 'sm712'), at: [350, -30] },
      ],
      nets: { '3V3': ['U1.8', 'C1.1', ...(bias ? ['R3.1'] : [])], GND: ['U1.5', 'C1.2', 'R1.2', 'D1.3', ...(bias ? ['R4.2'] : [])], UART_RX: ['U1.1'], UART_TX: ['U1.4'], RS485_DE: ['U1.2', 'U1.3', 'R1.1'], RS485_A: ['U1.6', 'D1.1', ...(end ? ['R2.1'] : []), ...(bias ? ['R3.2'] : [])], RS485_B: ['U1.7', 'D1.2', ...(end ? ['R2.2'] : []), ...(bias ? ['R4.1'] : [])] },
      open: {},
      ports: [{ net: '3V3', kind: 'supply in', about: '3.3 V', volts: [3.135, 3.465], amps: load(0.035, 0.07) }, GND, { net: 'UART_RX', kind: 'output', about: 'To the microcontroller', wants: 'uart.rx' }, { net: 'UART_TX', kind: 'input', about: 'From the microcontroller', wants: 'uart.tx' }, { net: 'RS485_DE', kind: 'input', about: 'High: sends. Low: listens', wants: 'uart.de' }, { net: 'RS485_A', kind: 'line', about: 'The bus' }, { net: 'RS485_B', kind: 'line', about: 'The bus' }],
      wires: ['U1.8 y60 C1.1', 'U1.2 L20 y-60', 'U1.3 L20', '-40,-60 R1.1', 'U1.6 R20 y0 x440', 'U1.7 R60 y-140 x440', 'D1.1 x310 y0', 'D1.2 x320 y-140', ...(end ? ['R2.1 y0', 'R2.2 y-140'] : [])],
      power: [['3V3', 'U1.8'], ...(bias ? [['3V3', 'R3.1'] as [string, string]] : []), ...gnd(['U1.5', 'C1.2', 'R1.2', 'D1.3', ...(bias ? ['R4.2'] : [])])].map(([n, p]): [string, string] => (p === 'U1.8' ? [n!, '30,60'] : [n!, p!])),
      labels: [['UART_RX', 'U1.1', 'L'], ['RS485_DE', 'R1.1', 'L'], ['UART_TX', 'U1.4', 'L'], ['RS485_A', '440,0', 'R'], ['RS485_B', '440,-140', 'R']],
      notes: [bias ? `At an end of the bus, and it sets the resting level: ${mv} mV.` : end ? 'At an end of the bus.' : 'Along the bus: no termination.'],
    };
  },
};

export const SHT40: Block = {
  id: 'sensor-sht40', title: 'Temperature and humidity, I2C', does: 'Measures the air\'s temperature to 0.2 degrees and its humidity to 1.8 %, over I2C at address 0x44.',
  sources: { sht4x: { title: 'Sensirion, SHT4x, version 7.1, March 2025', url: '' }, i2c: { title: 'NXP, UM10204, I2C-bus specification', url: '' } },
  params: [{ name: 'pullups', label: 'The bus\'s pull-ups are here', default: true }, { name: 'khz', label: 'Bus speed', unit: 'kHz', default: 100, choices: [100, 400] }],
  i2c: (v) => ({ net: 'I2C_SDA', address: 0x44, pulls: !!v.pullups }), refuse: () => [], mind: [w('One pair of pull-ups for a whole bus: a second device on it has none of its own.', 'i2c'), w('It measures the board\'s heat if it stands beside a regulator or a Wi-Fi module: put it at the edge, with slots about it.', RULE), w('Two on one bus need two addresses: this number is always 0x44.', 'sht4x, device overview')],
  make: (v) => {
    const r = num(v, 'khz') === 400 ? 2200 : 4700, pull = !!v.pullups;
    return {
      parts: [{ ref: 'U1', is: 'SHT40-AD1B-R2', why: w('1.08 to 3.6 V, I2C', 'sht4x'), at: [0, 0] }, { ref: 'C1', is: { c: 100e-9, volts: 16 }, why: w('0.1 uF at its supply', RULE), at: [100, 40, 0], pin: '1' },
        ...(pull ? [{ ref: 'R1', is: { r }, why: w(`${ohms(r)}Ohm for ${num(v, 'khz')} kHz on a short bus; the sensor asks for 390 Ohm or more`, 'sht4x, table 4; i2c'), at: [-70, 40, 0] as [number, number, number], pin: '1' }, { ref: 'R2', is: { r }, why: w('The same on the data line', 'sht4x, table 4; i2c'), at: [-120, 40, 0] as [number, number, number], pin: '1' }] : [])],
      nets: { '3V3': ['U1.3', 'C1.1', ...(pull ? ['R1.1', 'R2.1'] : [])], GND: ['U1.4', 'C1.2'], I2C_SCL: ['U1.2', ...(pull ? ['R1.2'] : [])], I2C_SDA: ['U1.1', ...(pull ? ['R2.2'] : [])] },
      open: {}, ports: [{ net: '3V3', kind: 'supply in', about: '3.3 V (100 mA while its heater is on)', volts: [1.62, 3.6], amps: load(0.001, 0.1) }, GND, { net: 'I2C_SCL', kind: 'input', about: 'I2C clock', wants: 'i2c.scl' }, { net: 'I2C_SDA', kind: 'both', about: 'I2C data', wants: 'i2c.sda' }],
      wires: ['U1.3 y40 C1.1', ...(pull ? ['U1.3 y40 R1.1', 'R1.1 R2.1', 'R1.2 y-40', 'R2.2 y-50'] : []), 'U1.2 x-160', 'U1.1 x-160'].filter((x, k, l) => l.indexOf(x) === k).map((x) => (pull && x === 'U1.3 y40 R1.1' ? '30,40 R1.1' : x)),
      power: [['3V3', '30,40'], ...gnd(['U1.4', 'C1.2'])], labels: [['I2C_SCL', '-160,-40', 'L'], ['I2C_SDA', '-160,-50', 'L']], notes: ['Address 0x44.'],
    };
  },
};

/** The transistor for a load's supply and the volts it stands, its resistance hot with 2.5 V at its gate, its heat a watt on the maker's square inch of copper, and the diode that goes with it. */
const FETS = {
  12: { is: 'AO3400A', stands: 30, hot: 0.048 * 1.43, ja: 125, why: w('Fully on at 2.5 V at its gate: 48 mOhm at most', 'ao3400a'), diode: 'MBRA340T3G', takes: w('Takes the coil\'s current when the transistor lets go; 40 V, 3 A', 'mbra340') },
  24: { is: 'AO3422', stands: 55, hot: 0.2 * 1.4, ja: 150, why: w('Stands 55 V, more than the 42 V a spike on a 24 V supply may reach; fully on at 2.5 V at its gate: 200 mOhm at most', 'ao3422'), diode: 'MBRS360T3G', takes: w('Takes the coil\'s current when the transistor lets go; 60 V, 3 A', 'mbrs360') },
} as const;
const fetFor = (v: Values) => FETS[num(v, 'vload') > 15 ? 24 : 12];
/** The most it carries at 125 degrees, with half as much heat again a watt as on the maker's board. */
const fetAmps = (v: Values): number => { const f = fetFor(v); return Math.floor(10 * Math.sqrt((125 - num(v, 'ta')) / (1.5 * f.ja) / f.hot)) / 10; };
export const LOW_SIDE: Block = {
  id: 'out-low-side', title: 'Switched output, to 24 V', does: 'Lets a 3.3 V pin switch a valve, a relay, a fan or a lamp of up to 24 V.',
  sources: { ao3400a: { title: 'Alpha & Omega, AO3400A, Rev. 3.1, July 2023', url: 'https://www.aosmd.com/res/datasheets/AO3400A.pdf' }, ao3422: { title: 'Alpha & Omega, AO3422, Rev. 2.1, March 2024', url: 'https://www.aosmd.com/res/datasheets/AO3422.pdf' }, mbra340: { title: 'onsemi, MBRA340T3/D, Rev. 12, March 2020', url: 'https://www.onsemi.com/pdf/datasheet/mbra340t3-d.pdf' }, mbrs360: { title: 'onsemi, MBRS360T3/D, Rev. 17, September 2025', url: 'https://www.onsemi.com/pdf/datasheet/mbrs360t3-d.pdf' } },
  params: [{ name: 'vload', label: 'The load\'s supply, at most', unit: 'V', default: 24, auto: { net: 'VLOAD', what: 'high' } }, { name: 'iload', label: 'The load\'s current', unit: 'A', default: 0.5 }, { name: 'coil', label: 'The load has a coil (valve, relay, motor)', default: true }, { name: 'ta', label: 'Air about it, at most', unit: 'C', default: 40 }],
  refuse: (v) => {
    const out: Why[] = [], u = num(v, 'vload'), i = num(v, 'iload'), most = fetAmps(v);
    if (u > 30) out.push(w(`It is for supplies of up to 24 V, and the load's is ${volts(u)}: a spike on that would pass the 55 V its transistor stands.`, 'ao3422; rule'));
    if (i > most) out.push(w(`At ${amps(i)} its transistor would pass 125 degrees: ${amps(most)} is the most on ${u > 15 ? 'a 24 V' : 'a 12 V'} supply in air of ${num(v, 'ta')} degrees.`, u > 15 ? 'ao3422, RDS(on) at 2.5 V; rule' : 'ao3400a, RDS(on) at 2.5 V; rule'));
    return out;
  },
  mind: [w('The load is joined to its supply all the time and switched at its ground side.', RULE), w('A coil lets go more slowly with the diode across it: tens of milliseconds for a large valve.', RULE), w('Its transistor sheds its heat through its drain: give that pad a square centimetre of copper or more.', RULE)],
  make: (v) => {
    const coil = !!v.coil, fet = fetFor(v);
    return {
      parts: [
        { ref: 'Q1', is: fet.is, why: fet.why, at: [0, 0], text: [18, 6, 18, -6] }, { ref: 'R1', is: { r: 100 }, why: w('Calms the edge and spares the pin', RULE), at: [-140, 0, 1], pin: '1' }, { ref: 'R2', is: { r: 100e3 }, why: w('Off while the microcontroller starts', RULE), at: [-60, 0, 0], pin: '1' },
        ...(coil ? [{ ref: 'D1', is: fet.diode, why: fet.takes, at: [80, 60, 2] as [number, number, number], pin: '2', text: [14, 4, 14, -8] as [number, number, number, number] }] : []),
        { ref: 'J1', is: { symbol: 'Screw Terminal 2', pkg: 'Screw Terminal 5.08 mm 2' }, why: w('For the load\'s two wires', RULE), at: [240, 90, 0], pin: '1', text: [0, 14, 0, -30] },
      ],
      nets: { VLOAD: ['J1.1', ...(coil ? ['D1.1'] : [])], LOAD: ['Q1.3', 'J1.2', ...(coil ? ['D1.2'] : [])], GATE: ['Q1.1', 'R1.2', 'R2.1'], OUT_ON: ['R1.1'], GND: ['Q1.2', 'R2.2'] },
      open: {}, ports: [{ net: 'VLOAD', kind: 'supply in', about: 'The load\'s supply', volts: [0, 27], stands: fet.stands, amps: load(num(v, 'iload')) }, GND, { net: 'OUT_ON', kind: 'input', about: 'High: on', wants: 'pin' }],
      wires: ['R1.2 R2.1', 'R2.1 Q1.1', coil ? 'Q1.3 y60 D1.2' : 'Q1.3 y60 x80', '80,60 x220 y80 J1.2', coil ? 'D1.1 x200' : '80,100 x200', '200,100 y90 J1.1'],
      power: [['VLOAD', coil ? 'D1.1' : '80,100'], ...gnd(['Q1.2', 'R2.2'])], labels: [['OUT_ON', 'R1.1', 'L']],
      notes: [`Up to ${amps(fetAmps(v))} at up to ${fet.is === 'AO3422' ? 27 : 15} V.${coil ? '' : ' For loads without a coil.'}`],
    };
  },
};
