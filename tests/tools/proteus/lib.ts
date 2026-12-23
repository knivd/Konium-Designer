/**
 * A writer of Proteus libraries, for the tests of reading them: a library of devices and one of
 * packages, of this project's own, with a place left in the table as when an entry was taken out.
 */
import { PACKAGES, PAD_STYLES, packageRecord, type Package } from './lyt';
import { timer } from './samples';
import { W, deviceRecord, type Device, type Shape } from './write';

/** The table (names of 64 bytes, places, dates), then what stands in the places. The last entry is there once more past the number in use. */
function library(head: string, entries: [string, W][], room = 100): Uint8Array {
  const w = new W().text(head).pad(0x10).u32(400).u32(room).u32(entries.length).u32(0), at: number[] = [];
  let p = 0x20 + 80 * room;
  for (const [, r] of entries) { at.push(p); p += r.p; }
  [...entries, ...entries.slice(-1)].forEach(([n], i) => { const from = w.p; w.text(n).pad(from + 64).u32(at[Math.min(i, at.length - 1)]!).u32(0x5b000000).u32(0x1234).u32(0); });
  w.pad(0x20 + 80 * room);
  for (const [, r] of entries) w.add(r);
  return new Uint8Array(w.b);
}
export const writeDeviceLib = (devices: Device[], packagings: Record<string, string> = {}): Uint8Array =>
  library('DEVICE LIBRARY\x1a', [...devices.map((d): [string, W] => [d.name, deviceRecord(d)]), ...Object.entries(packagings).map(([n, t]): [string, W] => [`[${n}]`, new W().u32(t.length + 5).text(t).u8(0)])]);
export const writePackageLib = (packages: Package[], styles: string[] = PAD_STYLES): Uint8Array => library('PACKAGE LIBRARY\x1a', packages.map((p) => [p.name, packageRecord(p, false, styles)]));

const box = (w: number, h: number): Shape[] => [{ box: [[0, 0], w, h] }];
/** A buffer of two in one package, an amplifier whose two packages number the pins differently, a relay of unlike elements. */
export const DEVICES: Device[] = [
  timer().devices.find((d) => d.name === 'KTIM8')!,
  {
    name: 'KBUF2', draw: [{ path: [{ at: [0, 0], how: 0 }, { at: [200, 100], how: 1 }, { at: [0, 200], how: 1 }, { at: [0, 0], how: 1 }] }],
    pins: [{ name: 'A', at: [0, 100], type: 1 }, { name: 'Y', at: [200, 100], turn: 180, type: 3 }],
    props: '{PREFIX=U}\n{DESC=Two buffers}\n{PACKAGE=DIL08}\n{*PINOUT DIL08}\n{ELEMENTS=2}\n{PIN "A" = 1,3}\n{PIN "Y" = 2,4}\n',
  },
  {
    name: 'KAMP', draw: box(300, 300), pins: [{ name: '+IP', at: [0, 200], type: 1 }, { name: '-IP', at: [0, 100], type: 1, symbol: '$PINSHORT' }, { name: 'OP', at: [300, 150], turn: 180, type: 3 }],
    props: '{PREFIX=U}\n{PACKAGE=DIL08}\n{*PINOUT DIL08}\n{PIN "+IP" = 3}\n{PIN "-IP" = 2}\n{PIN "OP" = 6}\n{*PINOUT DIL08W}\n{PIN "+IP" = 3}\n{PIN "-IP" = 2}\n{PIN "OP" = 6}\n{*PINOUT SOT23-5}\n{PIN "+IP" = 1}\n{PIN "-IP" = 4}\n{PIN "OP" = 5}\n',
  },
  { name: 'KRELAY:A', draw: box(200, 100), pins: [{ name: 'C1', at: [0, 50] }, { name: 'C2', at: [200, 50], turn: 180 }], props: '{PREFIX=RL}\n' },
  { name: 'KRELAY:B', draw: box(200, 200), pins: [{ name: 'COM', at: [0, 50] }, { name: 'NO', at: [200, 50], turn: 180 }, { name: 'NC', at: [200, 150], turn: 180 }], props: '{PREFIX=RL}\n' },
];
export const PACKAGINGS = { KRELAY: '*PINOUT RELAY5\n\nELEMENTS=1\nPINS=5\n\nPS C1 = 1\nPS C2 = 2\nPS COM = 3\nPS NO = 4\nPS NC = 5\n' };
export const deviceLib = (): Uint8Array => writeDeviceLib(DEVICES, PACKAGINGS);
export const packageLib = (): Uint8Array => writePackageLib(PACKAGES);
