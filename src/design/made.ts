/**
 * Blocks 32 to 41, kept as data (data.ts): each fact was read in its maker's own sheet and says where. The program draws them
 * and lays them out, as it does with those made from a datasheet in the program itself; these are read by hand and tested.
 */
import { blockFrom, type BlockData, type DataSignal, type DataStrap } from './data';

const RULE = 'rule';
const lines = (scl: string, sda: string, from: string): DataSignal[] => [{ net: 'I2C_SCL', pins: [scl], kind: 'input', wants: 'i2c.scl', about: 'I2C clock', from }, { net: 'I2C_SDA', pins: [sda], kind: 'both', wants: 'i2c.sda', about: 'I2C data', from }];
/** An address pin: low, or high for so many more. */
const at = (name: string, pin: string, add: number, from: string, called = name.toUpperCase()): DataStrap => ({ name, label: `Address pin ${called}: high makes its address ${add} more`, pin, choices: [{ is: 'low', to: 'GND' }, { is: 'high', to: '3V3', add }], from });

export const MADE: BlockData[] = [
  {
    id: 'sensor-air', title: 'Air pressure, humidity and temperature, I2C', does: 'Measures the air\'s pressure to 1 hPa, its humidity to 3 % and its temperature to 1 degree, over I2C at address 0x76 or 0x77. For temperature and humidity alone sensor-sht40 is the better one.',
    part: 'BME280', what: '1.71 to 3.6 V, I2C',
    sources: { bme280: { title: 'Bosch Sensortec, BME280, BST-BME280-DS001-23, January 2022', url: 'https://www.bosch-sensortec.com/products/environmental-sensors/humidity-sensors-bme280/' } },
    supplies: [{ net: '3V3', pins: ['8', '6'], min: 1.71, max: 3.6, mean: 0.00004, peak: 0.0008, about: '3.3 V', from: 'bme280, table 1' }], ground: ['1', '7'],
    signals: lines('4', '3', 'bme280, 7.2'), ties: [{ pin: '2', to: '3V3', why: 'High: it listens to I2C, not SPI', from: 'bme280, 6.1 and 7.2' }], straps: [at('sdo', '5', 1, 'bme280, 6.2')],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '8', why: '100 nF at VDD', from: 'bme280, 7.2' }, { ref: 'C2', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '6', why: '100 nF at VDDIO', from: 'bme280, 7.2' }],
    open: [], i2c: { address: 0x76, khz: 400, pull: '3V3' }, heat: 'feels',
    mind: [{ text: 'The hole in its lid lets the air in: no lacquer, no washing, and nothing over it.', from: RULE }, { text: 'It measures the board\'s heat if it stands beside a regulator or a radio module.', from: RULE }],
  },
  {
    id: 'sensor-motion', title: 'Motion: acceleration and rotation, I2C', does: 'Measures acceleration (up to 16 g) and rotation (up to 2000 degrees a second) in three axes, counts steps and sees taps and tilts, over I2C at address 0x6a or 0x6b, with two outputs to wake a microcontroller.',
    part: 'LSM6DSOTR', what: '1.71 to 3.6 V, I2C',
    sources: { lsm6dso: { title: 'ST, LSM6DSO, DS12140 Rev 2', url: 'https://www.st.com/resource/en/datasheet/lsm6dso.pdf' } },
    supplies: [{ net: '3V3', pins: ['8', '5'], min: 1.71, max: 3.6, mean: 0.00055, peak: 0.001, about: '3.3 V', from: 'lsm6dso, 4.2' }], ground: ['6', '7'],
    signals: [...lines('13', '14', 'lsm6dso, table 2'), { net: 'MOTION_INT1', pins: ['4'], kind: 'output', wants: 'pin', about: 'Its first interrupt', spare: 'Not used in this design: it has a pull-down inside', from: 'lsm6dso, 5.3' }, { net: 'MOTION_INT2', pins: ['9'], kind: 'output', wants: 'pin', about: 'Its second interrupt', spare: 'Not used in this design: an output', from: 'lsm6dso, table 2' }],
    ties: [{ pin: '12', to: '3V3', why: 'High: it listens to I2C, not SPI', from: 'lsm6dso, 5.1' }, { pin: '2', to: 'GND', why: 'Not used: to the supply or to ground', from: 'lsm6dso, table 2' }, { pin: '3', to: 'GND', why: 'Not used: to the supply or to ground', from: 'lsm6dso, table 2' }], straps: [at('sa0', '1', 1, 'lsm6dso, 5.1.1')],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '8', why: '100 nF at VDD', from: 'lsm6dso, table 2' }, { ref: 'C2', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '5', why: '100 nF at VDDIO', from: 'lsm6dso, table 2' }],
    open: [{ pin: '10', to: '', why: 'Left open, but soldered', from: 'lsm6dso, table 2' }, { pin: '11', to: '', why: 'Left open, but soldered', from: 'lsm6dso, table 2' }], i2c: { address: 0x6a, khz: 400, pull: '3V3' },
    mind: [{ text: 'It feels the board bend: away from screws, sockets and buttons, and near the middle of what turns.', from: RULE }],
  },
  {
    id: 'sensor-light', title: 'Light in lux, I2C', does: 'Measures how bright it is, from 1 to 65535 lux, much as the eye sees it; I2C at address 0x23 or 0x5c.',
    part: 'BH1750FVI-TR', what: '2.4 to 3.6 V, I2C',
    sources: { bh1750: { title: 'ROHM, BH1750FVI, 2009.04 Rev. B', url: '' } },
    supplies: [{ net: '3V3', pins: ['1'], min: 2.4, max: 3.6, mean: 0.00012, peak: 0.0002, about: '3.3 V', from: 'bh1750, operating conditions' }], ground: ['3'],
    signals: lines('6', '4', 'bh1750, block diagram'), ties: [{ pin: '5', to: 'LIGHT_RESET', why: 'Low for a moment after the supply comes: its reset', from: 'bh1750, DVI terminal, example 4' }],
    straps: [{ name: 'addr', label: 'Address pin ADDR: low for 0x23, high for 0x5c', pin: '2', choices: [{ is: 'low', to: 'GND' }, { is: 'high', to: '3V3', add: 0x5c - 0x23 }], from: 'bh1750, slave address' }],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '1', why: '0.1 uF at its supply', from: 'bh1750, DVI terminal, example 4' }, { ref: 'R1', what: 'resistor', value: 1000, a: '3V3', b: 'LIGHT_RESET', near: '5', why: '1 kOhm: with C2 it holds DVI low for longer than the microsecond the reset takes', from: 'bh1750, DVI terminal, example 4' }, { ref: 'C2', what: 'capacitor', value: 1e-6, a: 'LIGHT_RESET', b: 'GND', near: '5', why: '1 uF, with R1', from: 'bh1750, DVI terminal, example 4' }],
    open: [], i2c: { address: 0x23, khz: 400, pull: '3V3' },
    mind: [{ text: 'It has to see the light: at the edge or under a window, with no lamp of the board beside it.', from: RULE }, { text: 'Its reset needs a supply that comes up quickly: within a millisecond.', from: 'bh1750, DVI terminal, example 4' }],
  },
  {
    id: 'sensor-distance', title: 'Distance by laser, to 2 m, I2C', does: 'Measures how far away the thing in front of it is, from about 3 cm to 2 m, by the time light takes; harmless to the eye. I2C at address 0x29.',
    part: 'VL53L0CXV0DH/1', what: '2.6 to 3.5 V, I2C',
    sources: { vl53l0x: { title: 'ST, VL53L0X, DS11555 Rev 6, June 2024', url: 'https://www.st.com/resource/en/datasheet/vl53l0x.pdf' } },
    supplies: [{ net: '3V3', pins: ['1', '11'], min: 2.6, max: 3.5, mean: 0.019, peak: 0.04, about: '3.3 V (40 mA while its laser is on)', from: 'vl53l0x, 5.2 and 5.4' }], ground: ['2', '3', '4', '6', '12'],
    signals: [...lines('10', '9', 'vl53l0x, table 1'), { net: 'RANGE_ON', pins: ['5'], kind: 'input', wants: 'pin', about: 'Low switches it off', loose: true, from: 'vl53l0x, 3.9' }, { net: 'RANGE_READY', pins: ['7'], kind: 'output', wants: 'pin', about: 'Low when a measurement is ready', loose: true, from: 'vl53l0x, table 1' }],
    ties: [], parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '11', why: '100 nF at AVDD', from: 'vl53l0x, 2.4' }, { ref: 'C2', what: 'capacitor', value: 4.7e-6, a: '3V3', b: 'GND', near: '1', why: '4.7 uF for its laser', from: 'vl53l0x, 2.4' }, { ref: 'R1', what: 'resistor', value: 10e3, a: '3V3', b: 'RANGE_ON', near: '5', why: '10 kOhm: on while the microcontroller starts', from: 'vl53l0x, 2.4' }, { ref: 'R2', what: 'resistor', value: 10e3, a: '3V3', b: 'RANGE_READY', near: '7', why: '10 kOhm: its output only pulls low', from: 'vl53l0x, 2.4' }],
    open: [{ pin: '8', to: '', why: 'It must be left open', from: 'vl53l0x, table 1' }], i2c: { address: 0x29, khz: 400, pull: '3V3' },
    mind: [{ text: 'Peel the foil off when the board is finished. Glass in front of it needs a gap of air as its maker says.', from: RULE }, { text: 'Every one starts at 0x29: for two on a bus the program holds one switched off (RANGE_ON) while it gives the other a new address.', from: 'vl53l0x, 3.9' }],
  },
  {
    id: 'sensor-one-wire', title: 'Thermometer on one wire', does: 'Measures the temperature to half a degree and tells it on one pin of a microcontroller (1-Wire); several can share the pin.',
    part: 'DS18B20+', what: '3.0 to 5.5 V, 1-Wire, in a transistor\'s case',
    sources: { ds18b20: { title: 'Maxim, DS18B20', url: 'https://www.analog.com/media/en/technical-documentation/data-sheets/ds18b20.pdf' } },
    supplies: [{ net: '3V3', pins: ['3'], min: 3, max: 5.5, mean: 0.0002, peak: 0.0015, about: '3.3 or 5 V', from: 'ds18b20, DC characteristics' }], ground: ['1'],
    signals: [{ net: 'ONE_WIRE', pins: ['2'], kind: 'both', wants: 'pin', about: 'The one wire', from: 'ds18b20, figure 5' }], ties: [],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '3', why: '100 nF at its supply', from: RULE }, { ref: 'R1', what: 'resistor', value: 4700, a: '3V3', b: 'ONE_WIRE', near: '2', why: '4.7 kOhm: the line only pulls low', from: 'ds18b20, figure 5' }], open: [], heat: 'feels',
    mind: [{ text: 'It is a part with legs and is soldered by hand: it may also stand off the board on three wires.', from: RULE }],
  },
  {
    id: 'spi-flash', title: 'Flash memory, 4 megabytes, SPI', does: 'Keeps 4 megabytes of readings, sounds or pictures without power, over SPI at up to 133 MHz.',
    part: 'W25Q32JVSSIQ', what: '2.7 to 3.6 V, 32 Mbit',
    sources: { w25q32jv: { title: 'Winbond, W25Q32JV, Revision G, March 2018', url: 'https://www.winbond.com/resource-files/w25q32jv%20revg%2003272018%20plus.pdf' } },
    supplies: [{ net: '3V3', pins: ['8'], min: 2.7, max: 3.6, mean: 0.001, peak: 0.025, about: '3.3 V (25 mA while it writes)', from: 'w25q32jv, 9.4' }], ground: ['4'],
    signals: [{ net: 'SPI_SCK', pins: ['6'], kind: 'input', wants: 'spi.sck', about: 'SPI clock', from: 'w25q32jv, 4.5' }, { net: 'SPI_MOSI', pins: ['5'], kind: 'input', wants: 'spi.mosi', about: 'Data to it', from: 'w25q32jv, 4.2' }, { net: 'SPI_MISO', pins: ['2'], kind: 'both', wants: 'spi.miso', about: 'Data from it; lets go of the line when it isn\'t chosen', from: 'w25q32jv, 4.1 and 4.2' }, { net: 'FLASH_CS', pins: ['1'], kind: 'input', wants: 'pin', about: 'Low chooses it: a line of its own', from: 'w25q32jv, 4.1' }],
    ties: [{ pin: '3', to: 'FLASH_WP', why: 'Held high: nothing is protected', from: 'w25q32jv, 4.3' }, { pin: '7', to: 'FLASH_HOLD', why: 'Held high: it never pauses', from: 'w25q32jv, 4.4' }],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '8', why: '0.1 uF at its supply', from: RULE }, { ref: 'R1', what: 'resistor', value: 10e3, a: '3V3', b: 'FLASH_CS', near: '1', why: '10 kOhm: not chosen while the supply comes up', from: 'w25q32jv, 4.1' }, { ref: 'R2', what: 'resistor', value: 10e3, a: '3V3', b: 'FLASH_WP', near: '3', why: '10 kOhm and not a wire: the pin becomes an output with four data lines', from: 'w25q32jv, 4.2 and 4.3' }, { ref: 'R3', what: 'resistor', value: 10e3, a: '3V3', b: 'FLASH_HOLD', near: '7', why: 'The same', from: 'w25q32jv, 4.2 and 4.4' }], open: [],
    mind: [{ text: 'The ESP32-S3 and the RP2040 have flash of their own: this one is for data that needs a chip to itself.', from: RULE }],
  },
  {
    id: 'i2c-pwm', title: 'Sixteen outputs with brightness, I2C', does: 'Sixteen outputs of 0 to 100 % in 4096 steps, for LEDs of up to 25 mA each or the signals of sixteen model servos, over I2C at address 0x40 and up.',
    part: 'PCA9685PW,118', what: '2.3 to 5.5 V, 16 channels of 12 bits',
    sources: { pca9685: { title: 'NXP, PCA9685, Rev. 4, April 2015', url: 'https://www.nxp.com/docs/en/data-sheet/PCA9685.pdf' } },
    supplies: [{ net: '3V3', pins: ['28'], min: 2.3, max: 5.5, mean: 0.01, peak: 0.17, about: '3.3 V, with ten milliamperes from each output', from: 'pca9685, table 14' }], ground: ['14'],
    signals: [...lines('26', '27', 'pca9685, table 3'), ...Array.from({ length: 16 }, (_, k): DataSignal => ({ net: `PWM${k}`, pins: [String(k < 8 ? 6 + k : 7 + k)], kind: 'output', about: `Output ${k}`, spare: 'Not used in this design: an output', from: 'pca9685, table 3' }))],
    ties: [{ pin: '23', to: 'GND', why: 'Low: the outputs are on as the program sets them', from: 'pca9685, 7.4' }, { pin: '25', to: 'GND', why: 'No clock from outside: to ground', from: 'pca9685, table 3, note 2' }, ...['3', '4', '5', '24'].map((pin) => ({ pin, to: 'GND', why: 'Address pin, low', from: 'pca9685, 7.1' }))], straps: [at('a0', '1', 1, 'pca9685, 7.1'), at('a1', '2', 2, 'pca9685, 7.1')],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '28', why: '0.1 uF at its supply', from: RULE }, { ref: 'C2', what: 'capacitor', value: 10e-6, a: '3V3', b: 'GND', near: '28', why: '10 uF for sixteen outputs that switch at once', from: RULE }], open: [], i2c: { address: 0x40, khz: 400, pull: '3V3' },
    mind: [{ text: 'All sixteen have one rhythm, 24 to 1526 times a second: servos (50) and LEDs that mustn\'t flicker don\'t go together on one chip.', from: 'pca9685, 7.3.5' }, { text: 'It gives signals: a servo takes its 5 V from a supply of its own.', from: RULE }, { text: 'It answers at 0x70 too until the program tells it not to.', from: 'pca9685, 7.1.2' }],
  },
  {
    id: 'i2c-pins', title: 'Sixteen more digital pins, I2C', does: 'Sixteen more inputs or outputs for buttons, switches and lamps, over I2C at address 0x20 to 0x27, with an output that says when an input has changed.',
    part: 'TCA9555PWR', what: '1.65 to 5.5 V, 16 inputs or outputs',
    sources: { tca9555: { title: 'TI, TCA9555, SCPS200E, April 2019', url: 'https://www.ti.com/lit/ds/symlink/tca9555.pdf' } },
    supplies: [{ net: '3V3', pins: ['24'], min: 1.65, max: 5.5, mean: 0.0015, peak: 0.16, about: '3.3 V, with what its outputs give', from: 'tca9555, 7.3 and 7.5' }], ground: ['12'],
    signals: [...lines('22', '23', 'tca9555, 6'), { net: 'PINS_CHANGED', pins: ['1'], kind: 'output', wants: 'pin', about: 'Low when an input has changed', loose: true, from: 'tca9555, 9.3.3' }, ...Array.from({ length: 16 }, (_, k): DataSignal => ({ net: `P${k < 8 ? `0${k}` : `1${k - 8}`}`, pins: [String(k < 8 ? 4 + k : 5 + k)], kind: 'both', about: `Pin ${k < 8 ? `0${k}` : `1${k - 8}`}`, spare: 'Not used in this design: it has a pull-up inside', from: 'tca9555, 5' }))],
    ties: [], straps: [at('a0', '21', 1, 'tca9555, 9.5.3'), at('a1', '2', 2, 'tca9555, 9.5.3'), at('a2', '3', 4, 'tca9555, 9.5.3')],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '24', why: 'A small one close by for fast ripple', from: 'tca9555, 12.1' }, { ref: 'C2', what: 'capacitor', value: 1e-6, a: '3V3', b: 'GND', near: '24', why: 'A larger one for dips', from: 'tca9555, 12.1' }, { ref: 'R1', what: 'resistor', value: 10e3, a: '3V3', b: 'PINS_CHANGED', near: '1', why: '10 kOhm: the output only pulls low', from: 'tca9555, 9.3.3' }], open: [], i2c: { address: 0x20, khz: 400, pull: '3V3' },
    mind: [{ text: 'An output sinks 25 mA and gives 10; all sixteen together sink 200 mA at the most.', from: 'tca9555, 7.3' }],
  },
  {
    id: 'cell-gauge', title: 'How full a lithium cell is, I2C', does: 'Tells how full one lithium cell is, in per cent, by its voltage alone, with no resistor in its way; I2C at address 0x36. It hangs on the cell itself (BAT).',
    part: 'MAX17048G+T10', what: 'Gauge of one lithium cell, 2.5 to 4.5 V, 23 uA',
    sources: { max17048: { title: 'Maxim, MAX17048, 19-6171 Rev 7, November 2016', url: 'https://www.analog.com/media/en/technical-documentation/data-sheets/max17048-max17049.pdf' } },
    supplies: [{ net: 'BAT', pins: ['3', '2'], min: 2.5, max: 4.5, mean: 0.000023, peak: 0.00004, about: 'The cell itself', from: 'max17048, electrical characteristics' }], ground: ['4', '9'],
    signals: [...lines('7', '8', 'max17048, pin description'), { net: 'CELL_LOW', pins: ['5'], kind: 'output', wants: 'pin', about: 'Low when the cell is nearly empty (needs the pin\'s own pull-up)', spare: 'Not used in this design: an open-drain output', from: 'max17048, pin description' }],
    ties: [{ pin: '1', to: 'GND', why: 'To ground', from: 'max17048, pin description' }, { pin: '6', to: 'GND', why: 'Not used: to ground', from: 'max17048, pin description' }],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: 'BAT', b: 'GND', near: '3', why: '0.1 uF at VDD', from: 'max17048, pin description' }], open: [], i2c: { address: 0x36, khz: 400 },
    mind: [{ text: 'It has no pull-ups for the bus here, as it stands on the cell and not on 3.3 V: another block of the bus brings them.', from: RULE }, { text: 'Its reckoning fits most cells of 4.2 V; for other ones its maker gives other numbers.', from: 'max17048, registers 0x40 to 0x7F' }],
  },
  {
    id: 'serial-rs232', title: 'RS-232, two lines each way', does: 'Joins a microcontroller\'s serial port to a true RS-232 port (an older machine, a till, a scale, a modem), up to 120 kbit/s, protected against 15 kV.',
    part: 'SP3232EEY-L/TR', what: '3.0 to 5.5 V, two drivers, two receivers',
    sources: { sp3232e: { title: 'MaxLinear, SP3232E, Rev 1.0.3, April 2020', url: 'https://maxlinear.com/document?id=619' } },
    supplies: [{ net: '3V3', pins: ['16'], min: 3, max: 5.5, mean: 0.008, peak: 0.02, about: '3.3 V', from: 'sp3232e, electrical characteristics; rule' }], ground: ['15'],
    signals: [{ net: 'UART_TX', pins: ['11'], kind: 'input', wants: 'uart.tx', about: 'From the microcontroller', from: 'sp3232e, table 1' }, { net: 'UART_RX', pins: ['12'], kind: 'output', wants: 'uart.rx', about: 'To the microcontroller', from: 'sp3232e, table 1' }, { net: 'RS232_TX', pins: ['14'], kind: 'line', about: 'Out to the other device', from: 'sp3232e, table 1' }, { net: 'RS232_RX', pins: ['13'], kind: 'line', about: 'In from the other device', from: 'sp3232e, table 1' }],
    ties: [{ pin: '10', to: 'GND', why: 'Its second driver isn\'t used: an input must not float', from: 'sp3232e, applications' }, { pin: '1', to: 'PUMP_1P', why: 'Its charge pump', from: 'sp3232e, figure 7' }, { pin: '3', to: 'PUMP_1N', why: 'Its charge pump', from: 'sp3232e, figure 7' }, { pin: '4', to: 'PUMP_2P', why: 'Its charge pump', from: 'sp3232e, figure 7' }, { pin: '5', to: 'PUMP_2N', why: 'Its charge pump', from: 'sp3232e, figure 7' }, { pin: '2', to: 'PUMP_PLUS', why: 'Its charge pump, up to 7 V', from: 'sp3232e, figure 7' }, { pin: '6', to: 'PUMP_MINUS', why: 'Its charge pump, down to -7 V', from: 'sp3232e, figure 7' }],
    parts: [{ ref: 'C1', what: 'capacitor', value: 100e-9, a: 'PUMP_1P', b: 'PUMP_1N', near: '1', why: '0.1 uF, C1 of the pump', from: 'sp3232e, figure 7' }, { ref: 'C2', what: 'capacitor', value: 100e-9, a: 'PUMP_2P', b: 'PUMP_2N', near: '4', why: '0.1 uF, C2 of the pump', from: 'sp3232e, figure 7' }, { ref: 'C3', what: 'capacitor', value: 100e-9, a: 'GND', b: 'PUMP_MINUS', near: '6', why: '0.1 uF that keeps its minus', from: 'sp3232e, figure 7' }, { ref: 'C4', what: 'capacitor', value: 100e-9, a: 'PUMP_PLUS', b: 'GND', near: '2', why: '0.1 uF that keeps its plus', from: 'sp3232e, figure 7' }, { ref: 'C5', what: 'capacitor', value: 100e-9, a: '3V3', b: 'GND', near: '16', why: '0.1 uF at its supply', from: 'sp3232e, applications' }],
    open: [{ pin: '7', to: '', why: 'The output of the driver that isn\'t used', from: 'sp3232e, table 1' }, { pin: '8', to: '', why: 'Its receiver isn\'t used: 5 kOhm to ground inside', from: 'sp3232e, table 1' }, { pin: '9', to: '', why: 'The output of the receiver that isn\'t used', from: 'sp3232e, table 1' }],
    mind: [{ text: 'RS-232 is plus and minus 5 V: lead RS232_TX, RS232_RX and GND out on terminals, and cross them to the other device (its TX to our RX).', from: RULE }],
  },
];
export const MADE_BLOCKS = MADE.map(blockFrom);
