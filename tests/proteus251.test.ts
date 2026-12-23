import { describe, expect, it } from 'vitest';
import { importProteus, listProteus, takesProteus } from '../src/formats/proteus/import';
import { readProteusLib } from '../src/formats/proteus/lib';
import { IMPORTERS } from '../src/formats/importers';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { readSchLib } from '../src/formats/altium/schlib';
import type { PcbPad } from '../src/model/pcb';
import { deviceLib, packageLib } from './tools/proteus/lib';

const head = (b: Uint8Array) => new TextDecoder('windows-1252').decode(b.subarray(0, 64));
const files = [{ path: 'lib/USERDVC.LIB', bytes: deviceLib() }, { path: 'lib/USERPKG.LIB', bytes: packageLib() }];

describe('Proteus libraries (26.251)', () => {
  it('a library is known by how it begins: a simulation model\'s .lib is not one', () => {
    expect([takesProteus('USERDVC.LIB', head(deviceLib())), takesProteus('userpkg.lib', head(packageLib())), takesProteus('models.lib', '* SPICE models\n.SUBCKT X 1 2')]).toEqual([true, true, false]);
    expect(IMPORTERS.find((i) => i.takes('USERDVC.LIB', head(deviceLib())))!.id).toBe('proteus');
    expect(listProteus(files).map((x) => x.kind)).toEqual(['Library', 'Library']);
  });

  it('the entries in use are read, not what the table still has after them', () => {
    const l = readProteusLib(deviceLib());
    expect([l.kind, l.devices.map((d) => d.name), [...l.packagings.keys()], l.bad]).toEqual(['device', ['KTIM8', 'KBUF2', 'KAMP', 'KRELAY:A', 'KRELAY:B'], ['KRELAY'], []]);
    const p = readProteusLib(packageLib());
    expect([p.kind, p.packages.map((x) => x.name), p.packages[0]!.styles.length > 5]).toEqual(['package', ['DIL08', '0805', 'CAP10', 'LAMP'], true]);
    // One that is broken is left out and said, the others are read
    const broken = deviceLib(), v = new DataView(broken.buffer);
    v.setUint32(v.getUint32(0x20 + 80 + 64, true), 0xffffff, true);
    expect([readProteusLib(broken).devices.length, readProteusLib(broken).bad.map((x) => x.name)]).toEqual([4, ['KBUF2']]);
    const later = deviceLib(); later[0x11] = 9;
    expect(() => readProteusLib(later)).toThrow(/version not known/);
    expect(() => readProteusLib(deviceLib().subarray(0, 900))).toThrow(/version not known/);
  });

  it('devices are symbols: elements as units, and a package that numbers the pins otherwise has its own', async () => {
    const r = await importProteus(files), lib = readSchLib(r.libraries.find((l) => l.name === 'USERDVC.SchLib')!.bytes, 'USERDVC.SchLib');
    expect(r.projects).toEqual([]);
    expect(lib.symbols.map((s) => s.libRef).sort()).toEqual(['KAMP', 'KAMP (SOT23-5)', 'KBUF2', 'KRELAY', 'KTIM8']);
    const part = (ref: string) => lib.symbols.find((x) => x.libRef === ref)!, bags = (ref: string) => part(ref).bags.filter((x) => x.get('RECORD') === '2');
    const pins = (ref: string) => bags(ref).map((x) => `${x.get('OWNERPARTID')}:${x.get('NAME')}=${x.get('DESIGNATOR')}`).sort();
    expect(pins('KBUF2')).toEqual(['1:A=1', '1:Y=2', '2:A=3', '2:Y=4']);
    expect(pins('KAMP')).toEqual(['1:+IP=3', '1:-IP=2', '1:OP=6']);
    expect(pins('KAMP (SOT23-5)')).toEqual(['1:+IP=1', '1:-IP=4', '1:OP=5']);
    expect(pins('KRELAY')).toEqual(['1:C1=1', '1:C2=2', '2:COM=3', '2:NC=5', '2:NO=4']);
    const models = (ref: string) => part(ref).bags.filter((x) => x.get('RECORD') === '45').map((x) => x.get('MODELNAME'));
    expect([models('KAMP'), models('KAMP (SOT23-5)')]).toEqual([['DIL08', 'DIL08W'], ['SOT23-5']]);
    // The one library of packages that came with them is where they are looked for
    expect(part('KAMP').bags.filter((x) => x.get('RECORD') === '45').map((x) => x.get('MODELDATAFILE0'))).toEqual(['USERPKG.PcbLib', 'USERPKG.PcbLib']);
    // A short pin stays short
    expect(bags('KAMP').map((x) => `${x.get('NAME')}:${x.get('PINLENGTH')}`).sort()).toEqual(['+IP:20', '-IP:10', 'OP:20']);
  });

  it('packages are footprints, with the pads\' own styles', async () => {
    const r = await importProteus(files), lib = readPcbLib(r.libraries.find((l) => l.name === 'USERPKG.PcbLib')!.bytes, 'USERPKG.PcbLib');
    expect(lib.footprints.map((f) => [f.name, f.prims.filter((p) => p.kind === 'pad').length])).toEqual([['0805', 2], ['CAP10', 2], ['DIL08', 8], ['LAMP', 4]]);
    const pads = lib.footprints[2]!.prims.filter((p): p is PcbPad => p.kind === 'pad');
    expect(pads.map((p) => p.name).sort()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(Math.round(pads.find((p) => p.name === '1')!.hole / 10_000)).toBe(30);
    expect(r.messages.filter((m) => m.level === 'info').map((m) => m.message)).toEqual(['Proteus library: 5 devices, 5 symbols, 1 of them for a package with other pin numbers', 'Proteus library: 4 packages, 4 footprints']);
  });
});
