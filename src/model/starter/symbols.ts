/**
 * The starter library's symbols (R22): one generic symbol for each kind of part, in the European
 * or the American drawing. A symbol carries a footprint model for every package its kind of part
 * may have, one of them current, so the package is a choice made in a placed part's properties
 * and the value is its Value parameter (shown as the comment): 10k becomes 11k by typing it, and
 * 0603 becomes 0805 by choosing it. Each also has its simulation model, as the simulation
 * library's parts have, so a circuit drawn with them runs.
 *
 * Pads follow the pins by their numbers: a two-pin part's pins are 1 and 2, and a diode's
 * cathode is pin 1, as its packages have pad 1.
 */
import { SR } from '../sch';
import { uniqueId } from '../schEdit';
import { SimSymbolBuilder, ZIGZAG, coil, curvedPlate, inStyle, type SymbolStyle } from '../../formats/synthetic/simLib';
import { SHARED_PACKAGES, footprintName, packagesOf, type PackageKind } from './packages';

export const STARTER_PCB_LIB = 'Konium Footprints.PcbLib';
export const STARTER_PASSIVES_LIB = 'Konium Passives.SchLib';
export const STARTER_DIODES_LIB = 'Konium Diodes.SchLib';

/** A package a symbol may have: the name it is chosen by, and its footprint's name in the footprint library. */
export interface PackageChoice { package: string; footprint: string }
/** The packages of a chip, tantalum or can kind, each with its footprint's name. */
export const kindChoices = (kind: PackageKind): PackageChoice[] => packagesOf(kind).map((p) => ({ package: p.name, footprint: footprintName(p) }));
/** A polarised capacitor's packages: the moulded tantalum cases, then the aluminium cans. */
export const polarisedChoices = (): PackageChoice[] => [...kindChoices('tantalum'), ...kindChoices('aluminium')];
/** Shared packages by their names (their footprints carry the same names). */
export const sharedChoices = (names: string[]): PackageChoice[] => names.map((n) => { const p = SHARED_PACKAGES.find((q) => q.name === n); if (!p) throw new Error(`No package ${n}`); return { package: p.name, footprint: p.name }; });

/** What a new part's package is, by kind, until Preferences say otherwise. */
export interface StarterDefaults { resistor: string; capacitor: string; inductor: string; tantalum: string; diode: string }
export const STARTER_DEFAULTS: StarterDefaults = { resistor: '0603', capacitor: '0603', inductor: '0603', tantalum: 'Case A', diode: 'SOD-123' };

export class StarterSymbol extends SimSymbolBuilder {
  /** The packages this kind of part may have, as footprint models: the description is the package's name, and `current` is the one a new part comes with. */
  packages(choices: PackageChoice[], current: string): this {
    if (this.list < 0) this.list = this.add({ RECORD: SR.IMPLEMENTATION_LIST, OWNERPARTID: -1 });
    const chosen = choices.some((c) => c.package === current) ? current : choices[0]?.package;
    for (const c of choices) {
      const impl = this.add({ RECORD: SR.IMPLEMENTATION, OWNERINDEX: this.list, OWNERPARTID: -1, DESCRIPTION: c.package, MODELNAME: c.footprint, MODELTYPE: 'PCBLIB', DATAFILECOUNT: 1,
        MODELDATAFILE0: STARTER_PCB_LIB, MODELDATAFILEENTITY0: c.footprint, MODELDATAFILEKIND0: 'PCBLib', ...(c.package === chosen ? { ISCURRENT: true } : {}), UNIQUEID: uniqueId() });
      this.add({ RECORD: SR.MAP_DEFINER_LIST, OWNERINDEX: impl, OWNERPARTID: -1 });
      this.add({ RECORD: SR.IMPL_PARAMS, OWNERINDEX: impl, OWNERPARTID: -1 });
    }
    return this;
  }
}

const QUIET = { showName: false, showDesignator: false };
/** Pins 1 at the top and 2 at the bottom of a part standing up. */
const two = (s: StarterSymbol, top: number, bottom: number) => s.pin('1', '1', [0, top], 1, 20 - top, QUIET).pin('2', '2', [0, bottom], 3, 20 + bottom, QUIET);
const valued = (s: StarterSymbol, designator: string, value: string, x: number) => s.designator(designator, [x, 4]).param('Comment', '=Value', [x, -6], true).param('Value', value, [x, -6]);

/** The passive parts: resistor, capacitor, polarised capacitor, inductor. */
export function passiveSymbols(style: SymbolStyle = 'european', d: StarterDefaults = STARTER_DEFAULTS): StarterSymbol[] {
  const american = style === 'american';
  const res = new StarterSymbol('Resistor', 'Resistor');
  if (american) res.polyline(ZIGZAG); else res.rect([-3, -10], [3, 10]);
  valued(two(res, 10, -10), 'R?', '10k', 8)
    .sim({ name: 'RESISTOR', description: 'Resistor', kind: 'General', subKind: 'Resistor', prefix: 'R', netlist: '@DESIGNATOR %1 %2 @VALUE', params: [['Value', '*']] })
    .packages(kindChoices('resistor'), d.resistor);
  const cap = new StarterSymbol('Capacitor', 'Capacitor').line([-8, 2], [8, 2], 1, 2);
  if (american) curvedPlate(cap); else cap.line([-8, -2], [8, -2], 1, 2);
  valued(two(cap, 2, -2), 'C?', '100n', 12)
    .sim({ name: 'CAP', description: 'Capacitor', kind: 'General', subKind: 'Capacitor', prefix: 'C', netlist: '@DESIGNATOR %1 %2 @VALUE ?"INITIAL VOLTAGE"¦IC=@"INITIAL VOLTAGE"¦', params: [['Value', '*'], ['Initial Voltage', '']] })
    .packages(kindChoices('capacitor'), d.capacitor);
  // A polarised capacitor: pin 1 is its positive plate (the straight one, with the plus beside it), as pad 1 of its packages is
  const pol = new StarterSymbol(inStyle('Polarised Capacitor', style), inStyle('Polarised capacitor (tantalum or aluminium electrolytic)', style)).line([-8, 2], [8, 2], 1, 2);
  if (american) curvedPlate(pol); else pol.rect([-8, -4], [8, -2]);
  pol.line([-8, 7], [-4, 7]).line([-6, 5], [-6, 9]);
  valued(two(pol, 2, american ? -2 : -4), 'C?', '10u', 12)
    .sim({ name: 'CAP', description: 'Capacitor', kind: 'General', subKind: 'Capacitor', prefix: 'C', netlist: '@DESIGNATOR %1 %2 @VALUE ?"INITIAL VOLTAGE"¦IC=@"INITIAL VOLTAGE"¦', params: [['Value', '*'], ['Initial Voltage', '']] })
    .packages(polarisedChoices(), d.tantalum);
  const ind = coil(new StarterSymbol('Inductor', 'Inductor'), american);
  valued(two(ind, 10, -10), 'L?', '10u', 8)
    .sim({ name: 'INDUCTOR', description: 'Inductor', kind: 'General', subKind: 'Inductor', prefix: 'L', netlist: '@DESIGNATOR %1 %2 @VALUE ?"INITIAL CURRENT"¦IC=@"INITIAL CURRENT"¦', params: [['Value', '*'], ['Initial Current', '']] })
    .packages(kindChoices('inductor'), d.inductor);
  return [res, cap, pol, ind];
}

export const DIODE_PACKAGES = ['SOD-123', 'SOD-323', 'SOD-523', 'SOD-882', 'SOD-80', 'SMA', 'SMB', 'SMC'];

/** The diodes: pin 1 the cathode (at the bottom, where the bar is), pin 2 the anode. */
export function diodeSymbols(d: StarterDefaults = STARTER_DEFAULTS): StarterSymbol[] {
  const diode = (libRef: string, description: string, model: string, kind: '' | 'schottky' | 'zener' | 'tvs' | 'tvs2' = '') => {
    const s = new StarterSymbol(libRef, description).polygon([[-6, 5], [6, 5], [0, -5]]).line([-6, -5], [6, -5], 1, 2);
    // The cathode's bar: hooked at both ends for a Schottky, bent at both for a Zener and a suppressor
    if (kind === 'schottky') s.line([-6, -5], [-6, -3], 1, 2).line([-6, -3], [-4, -3], 1, 2).line([6, -5], [6, -7], 1, 2).line([6, -7], [4, -7], 1, 2);
    if (kind === 'zener' || kind === 'tvs' || kind === 'tvs2') s.line([-6, -5], [-8, -3], 1, 2).line([6, -5], [8, -7], 1, 2);
    // (a suppressor for both ways: a second diode under the first, the other way up, sharing the bar)
    if (kind === 'tvs2') s.polygon([[-6, -15], [6, -15], [0, -5]]);
    const low = kind === 'tvs2' ? -15 : -5;
    s.pin('1', 'K', [0, low], 3, 20 + low, QUIET).pin('2', 'A', [0, 5], 1, 15, QUIET)
      .designator('D?', [10, 4]).param('Comment', libRef, [10, -6], true);
    if (model) s.sim({ name: model, description, kind: 'Diode', subKind: 'Diode', prefix: 'D', netlist: '@DESIGNATOR %1 %2 @MODEL ?AREA¦@AREA¦ ?OFF¦OFF¦ ?"INITIAL VOLTAGE"¦IC=@"INITIAL VOLTAGE"¦ ?TEMPERATURE¦TEMP=@TEMPERATURE¦',
      file: { entity: model, kind: 'MDL' }, params: [['Area', ''], ['Off', ''], ['Initial Voltage', ''], ['Temperature', '']], portMap: [['1', '2'], ['2', '1']] });
    return s.packages(sharedChoices(DIODE_PACKAGES), d.diode);
  };
  return [
    diode('Diode', 'Diode', '1N4148'),
    diode('Schottky Diode', 'Schottky diode', '', 'schottky'),
    diode('Zener Diode', 'Zener diode', '', 'zener'),
    diode('TVS Diode', 'Transient voltage suppressor, one way', '', 'tvs'),
    diode('TVS Diode Bidirectional', 'Transient voltage suppressor, both ways', '', 'tvs2'),
  ];
}
