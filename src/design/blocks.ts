/** The circuit blocks the Design Builder makes sheets of. */
import type { Block, Values } from './block';
import { BUCK_2A, CHARGER, LDO, USB_C } from './power';
import { CAN, ESP32S3, LOW_SIDE, RS485, SHT40, STM32G4 } from './logic';
import { BOOST_5V, SHARE } from './cell';
import { CLOCK, FINE_THERMOMETER, FOUR_ANALOGUE, MEMORY, METER } from './bus';
import { MOTOR, SPEAKER, STEPPER, STRIP } from './drive';
import { RP2040, USB_SERIAL } from './pico';
import { ANALOGUE_IN, BUCK_40V, BUCK_5V, BUTTON, DC_IN, HEADER, LAMP, SWITCH_IN } from './more';
import { MADE_BLOCKS } from './made';
import { ownBlock } from './shelf';
export const BLOCKS: Block[] = [USB_C, LDO, BUCK_2A, CHARGER, STM32G4, ESP32S3, CAN, RS485, SHT40, LOW_SIDE, DC_IN, BUCK_40V, BUCK_5V, HEADER, LAMP, BUTTON, ANALOGUE_IN, SWITCH_IN,
  SHARE, BOOST_5V, RP2040, USB_SERIAL, MOTOR, STEPPER, STRIP, SPEAKER, CLOCK, MEMORY, FINE_THERMOMETER, FOUR_ANALOGUE, METER, ...MADE_BLOCKS];
export const blockOf = (id: string): Block | undefined => BLOCKS.find((b) => b.id === id) ?? ownBlock(id);
/** Each block's faces worth looking at: what its choices change (tests, tests/tools/blockParts.ts). */
export const VARIANTS: Record<string, Values[]> = {
  'usb-c': [{}, { data: false }], 'ldo-3v3': [{}], 'buck-28v': [{ vout: 5 }, { vout: 3.3 }, { vout: 12, vinMin: 21.6 }], 'charger-li': [{}, { charge: 1, avail: 2 }, { charge: 0.1 }],
  'mcu-stm32g431': [{}, { crystal: false }, { header: false }], 'mcu-esp32-s3': [{}, { usb: false }], 'bus-can': [{}, { end: false }], 'bus-rs485': [{}, { place: 'end' }, { place: 'along it' }], 'sensor-sht40': [{}, { khz: 400 }, { pullups: false }], 'out-low-side': [{}, { coil: false }, { vload: 13, iload: 0.8 }, { vload: 13, coil: false, iload: 2 }],
  'dc-in': [{}, { v: 24, amps: 2 }, { v: 5, amps: 0.5 }], 'buck-40v': [{}, { vout: 3.3 }], 'buck-5v': [{}], header: [{}, { kind: 'screw terminals', pins: '5V GND 3V3 GND' }, { pins: 'TX RX - GND' }], lamp: [{}, { on: 'pin', net: 'STATUS' }], button: [{}, { pullup: false }],
  'switch-in': [{}, { v: 5 }, { v: 12 }], 'power-share': [{}, { sense: false }], 'boost-5v': [{}], 'mcu-rp2040': [{}, { usb: false, header: true }], 'usb-serial': [{}, { feeds: true, flow: true }, { lamps: false }], 'motor-bridge': [{}, { mean: 1.3, limit: 3 }], stepper: [{}, { amps: 1.5, steps: 1 }, { steps: 32, amps: 0.5 }], 'led-strip': [{}, { feed: 'own supply', lights: 150 }], 'speaker-amp': [{}, { side: 'left', gain: 12, ohms: 4 }, { side: 'right', gain: 15 }],
  'i2c-clock': [{}, { pullups: true, wake: true }], 'i2c-memory': [{}, { pullups: true, at: 5 }, { at: 7 }], 'i2c-thermometer': [{}, { pullups: true, khz: 400, second: true }], 'i2c-analogue': [{}, { pullups: true, at: 1 }], 'supply-meter': [{}, { pullups: true, second: true }], 'sensor-air': [{}, { pullups: true, sdo: 'high' }], 'sensor-motion': [{}, { pullups: true, sa0: 'high' }], 'sensor-light': [{}, { pullups: true, khz: 400, addr: 'high' }], 'sensor-distance': [{}, { pullups: true }], 'sensor-one-wire': [{}], 'spi-flash': [{}],
  'i2c-pwm': [{}, { pullups: true, a0: 'high' }], 'i2c-pins': [{}, { pullups: true, a1: 'high' }], 'cell-gauge': [{}], 'serial-rs232': [{}],
};
