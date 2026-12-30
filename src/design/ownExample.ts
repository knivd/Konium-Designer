/**
 * A block from a datasheet shown without a model: the parts library's example part (a made-up regulator, src/model/partExample.ts),
 * two pages of a made-up datasheet for it, and the answer a model gives to them. For trying the window, the guide and the tests.
 */
import type { PageText } from '../ai/jobs';
export const EXAMPLE_PAGES: PageText[] = [
  { page: 1, text: 'KD-EX1833 300 mA low-dropout regulator with enable and power good. Example part, not for sale. Features: Input voltage range 3.8 V to 6.0 V. Fixed output 3.3 V, accuracy 2 % over line, load and temperature. Dropout 250 mV at 300 mA. Stable with a 2.2 uF ceramic output capacitor. Package SO-8, thermal resistance junction to ambient 120 K/W.' },
  { page: 2, text: 'Pin description. 1 OUT Regulated output: connect a ceramic capacitor of 2.2 uF or more to ground. 2 SENSE Output voltage sense: connect to OUT at the load. 3 NC Not connected, leave open. 4 GND Ground. 5 EN Enable, active high. The pin must not float: tie it to IN if it is not used. 6 NC Not connected, leave open. 7 PG Power good, open drain, low while the output is below 92 %. Connect a pull-up of 10 k to 100 k to OUT. 8 IN Supply input: bypass with 1 uF close to the pin. Quiescent current 40 uA typical, 90 uA maximum.' },
];
export const EXAMPLE_ANSWER = {
  cannot: '', title: '3.3 V, 300 mA, linear, with power good', does: 'Makes a quiet 3.3 V of up to 300 mA from a rail of 3.8 to 6 V, and says on a pin when it is there.', what: '3.8 to 6 V in, 3.3 V and 300 mA out',
  supplies: [{ net: 'VIN', pins: ['8'], min: 3.8, max: 6, mean_mA: 0.04, peak_mA: 0.09, about: 'What it is made from', page: 1, words: 'Input voltage range 3.8 V to 6.0 V' }],
  gives: [{ net: '3V3', pins: ['1'], volts: 3.3, tolerance: 2, max_mA: 300, of: 'VIN', drop: 0.25, c_per_w: 120, about: '3.3 V', page: 1, words: 'Fixed output 3.3 V, accuracy 2 %' }],
  ground: ['4'], signals: [{ net: 'POWER_GOOD', pins: ['7'], kind: 'output', wants: 'pin', about: 'Low while 3.3 V isn\'t there yet', loose: true, page: 2, words: 'Power good, open drain, low while the output is below 92 %' }],
  ties: [{ pin: '2', to: '3V3', why: 'It measures the output', page: 2, words: 'Output voltage sense: connect to OUT at the load' }, { pin: '5', to: 'VIN', why: 'Always on', page: 2, words: 'tie it to IN if it is not used' }], choices: [],
  parts: [{ ref: 'C1', what: 'capacitor', value: '1uF', a: 'VIN', b: 'GND', near: '8', why: 'At its input', page: 2, words: 'bypass with 1 uF close to the pin' }, { ref: 'C2', what: 'capacitor', value: '2.2uF', a: '3V3', b: 'GND', near: '1', why: 'At its output, for its stability', page: 2, words: 'connect a ceramic capacitor of 2.2 uF or more to ground' }, { ref: 'R1', what: 'resistor', value: '47k', a: '3V3', b: 'POWER_GOOD', near: '7', why: 'The output only pulls low', page: 2, words: 'Connect a pull-up of 10 k to 100 k to OUT' }],
  open: [{ pin: '3', why: 'Not connected', page: 2, words: '3 NC Not connected, leave open' }, { pin: '6', why: 'Not connected', page: 2, words: '6 NC Not connected, leave open' }], i2c: null, heat: 'hot',
  mind: [{ text: 'At 5 V in and 300 mA it turns half a watt into heat: give its ground copper.', page: 0, words: '' }],
};
