/**
 * The starter library's symbols (R22): one generic symbol for each kind of part, in the European
 * or the American drawing. A symbol carries a footprint model for every package its kind of part
 * may have, one of them current, so the package is a choice made in a placed part's properties
 * and the value is its Value parameter (shown as the comment): 10k becomes 11k by typing it, and
 * 0603 becomes 0805 by choosing it. Each also has its simulation model, as the simulation
 * library's parts have, so a circuit drawn with them runs.
 *
 * Pads follow the pins by their numbers: a two-pin part's pins are 1 and 2, and a diode's
 * cathode is pin 1, as its packages have pad 1. Where a package has its own order (a transistor's
 * base is pad 1 of a SOT-23 and its collector pad 3), the footprint model for that package carries
 * a pin map, as the desktop software's files keep one, and its description says which pin is on
 * each pad: the order is the usual one for the package, and a part's own datasheet has the last word.
 *
 * The transistors, the amplifiers, the regulator, the timer and the gates are the simulation parts'
 * drawings and models under the starter library's names, so what is placed from here also runs.
 */
import { SR } from '../sch';
import type { PropertyBag } from '../../formats/altium/props';
import { uniqueId } from '../schEdit';
import { SimSymbolBuilder, ZIGZAG, coil, curvedPlate, inStyle, simPartSymbols, type SymbolStyle } from '../../formats/synthetic/simLib';
import { footprintName, packagesOf, type PackageKind } from './packages';
import { packageNamed } from './catalogue';
import { JST_PINS } from './throughHole';

export const STARTER_PCB_LIB = 'Konium Footprints.PcbLib';
export const STARTER_PASSIVES_LIB = 'Konium Passives.SchLib';
export const STARTER_DIODES_LIB = 'Konium Diodes.SchLib';
export const STARTER_TRANSISTORS_LIB = 'Konium Transistors.SchLib';
export const STARTER_ANALOGUE_LIB = 'Konium Analogue.SchLib';
export const STARTER_LOGIC_LIB = 'Konium Logic.SchLib';
export const STARTER_SWITCHES_LIB = 'Konium Switches.SchLib';
export const STARTER_CONNECTORS_LIB = 'Konium Connectors.SchLib';

/**
 * A package a symbol may have: the name it is chosen by, and its footprint's name in the footprint library. Where the
 * package has its own order: `map`, each pin's pads (pin designator → pad names), and `order`, the same said for a reader.
 */
export interface PackageChoice { package: string; footprint: string; map?: Record<string, string[]>; order?: string }
/** The packages of a chip, tantalum or can kind, each with its footprint's name. */
export const kindChoices = (kind: PackageKind): PackageChoice[] => packagesOf(kind).map((p) => ({ package: p.name, footprint: footprintName(p) }));
/** A polarised capacitor's packages: the moulded tantalum cases, then the aluminium cans. */
export const polarisedChoices = (): PackageChoice[] => [...kindChoices('tantalum'), ...kindChoices('aluminium')];
/** Shared packages by their names (their footprints carry the same names). */
export const sharedChoices = (names: string[]): PackageChoice[] => names.map((n) => { const p = packageNamed(n); if (!p) throw new Error(`No package ${n}`); return { package: p.name, footprint: p.name }; });

/** What a new part's package is, by kind, until Preferences say otherwise. */
export interface StarterDefaults { resistor: string; capacitor: string; inductor: string; tantalum: string; diode: string; transistor: string }
export const STARTER_DEFAULTS: StarterDefaults = { resistor: '0603', capacitor: '0603', inductor: '0603', tantalum: 'Case A', diode: 'SOD-123', transistor: 'SOT-23' };

const GRAPHICS = new Set<string>([SR.POLYLINE, SR.POLYGON, SR.ELLIPSE, SR.ARC, SR.LINE, SR.RECTANGLE].map(String));
const isPin = (b: PropertyBag) => b.get('RECORD') === String(SR.PIN);

export class StarterSymbol extends SimSymbolBuilder {
  /**
   * A simulation part under a starter library's name: its drawing, its pins and its simulation model, with the comment
   * shown and, where given, pins named anew (by their designators).
   */
  static from(kit: SimSymbolBuilder, libRef: string, description: string, o: { comment?: string; designator?: string; names?: Record<string, string>; /** The pins' numbers shown (they are the package's), or hidden (the package has its own). */ numbers?: boolean } = {}): StarterSymbol {
    const s = new StarterSymbol(libRef, description, kit.parts), id = s.bags[0]!.get('UNIQUEID')!;
    s.bags = kit.bags.map((b) => b.clone());
    const head = s.bags[0]!;
    head.set('LIBREFERENCE', libRef); head.set('COMPONENTDESCRIPTION', description); head.set('DESIGNITEMID', libRef); head.set('UNIQUEID', id);
    s.bags.forEach((b, i) => {
      const rec = Number(b.get('RECORD'));
      if (rec === SR.IMPLEMENTATION_LIST && s.list < 0) s.list = i;
      if (rec === SR.IMPLEMENTATION) b.set('UNIQUEID', uniqueId());
      if (rec === SR.PARAMETER && b.get('NAME') === 'Comment' && !b.has('OWNERINDEX')) { b.set('TEXT', o.comment ?? libRef); b.delete('ISHIDDEN'); }
      if (rec === SR.DESIGNATOR && o.designator) b.set('TEXT', o.designator);
      if (rec === SR.PIN) {
        const n = o.names?.[b.get('DESIGNATOR') ?? ''];
        if (n) b.set('NAME', n);
        if (o.numbers !== undefined) b.set('PINCONGLOMERATE', String(o.numbers ? b.int('PINCONGLOMERATE', 0) | 0x10 : b.int('PINCONGLOMERATE', 0) & ~0x10));
      }
    });
    return s;
  }

  /**
   * One part of a multi-part symbol from a simulation part: its drawing, and its pins under the numbers the package has
   * them (`pins`: the simulation part's pin → this part's; a pin not named is left out). The numbers show.
   */
  part(kit: SimSymbolBuilder, part: number, pins: Record<string, string>): this {
    for (const b of kit.bags) {
      if (b.get('OWNERPARTID') !== '1' || b.has('OWNERPARTDISPLAYMODE')) continue;
      const rec = b.get('RECORD') ?? '';
      if (GRAPHICS.has(rec)) { const c = b.clone(); c.set('OWNERPARTID', String(part)); this.bags.push(c); }
      else if (isPin(b)) {
        const d = pins[b.get('DESIGNATOR') ?? ''];
        if (d === undefined) continue;
        const c = b.clone();
        c.set('OWNERPARTID', String(part)); c.set('DESIGNATOR', d); c.set('PINCONGLOMERATE', String(c.int('PINCONGLOMERATE', 0) | 0x10));
        this.bags.push(c);
      }
    }
    return this;
  }

  /** The packages this kind of part may have, as footprint models: the description is the package's name (and its order of pins, where it has its own), and `current` is the one a new part comes with. */
  packages(choices: PackageChoice[], current: string): this {
    if (!choices.length) return this;
    if (this.list < 0) this.list = this.add({ RECORD: SR.IMPLEMENTATION_LIST, OWNERPARTID: -1 });
    const chosen = choices.find((c) => c.package === current) ?? choices[0];
    for (const c of choices) {
      const impl = this.add({ RECORD: SR.IMPLEMENTATION, OWNERINDEX: this.list, OWNERPARTID: -1, DESCRIPTION: c.order ? `${c.package} (${c.order})` : c.package, MODELNAME: c.footprint, MODELTYPE: 'PCBLIB', DATAFILECOUNT: 1,
        MODELDATAFILE0: STARTER_PCB_LIB, MODELDATAFILEENTITY0: c.footprint, MODELDATAFILEKIND0: 'PCBLib', ...(c === chosen ? { ISCURRENT: true } : {}), UNIQUEID: uniqueId() });
      const maps = this.add({ RECORD: SR.MAP_DEFINER_LIST, OWNERINDEX: impl, OWNERPARTID: -1 });
      // The pin map, where a pin goes to another pad than the one of its number: every pin's pads then, as the desktop software writes a map
      const map = c.map && Object.entries(c.map).some(([pin, pads]) => pads.length !== 1 || pads[0] !== pin) ? c.map : null;
      for (const [pin, pads] of Object.entries(map ?? {})) {
        this.add({ RECORD: SR.MAP_DEFINER, OWNERINDEX: maps, OWNERPARTID: -1, DESINTF: pin, DESIMPCOUNT: pads.length, ...Object.fromEntries(pads.map((pad, k) => [`DESIMP${k}`, pad])), ...(pads.length === 1 && pads[0] === pin ? { ISTRIVIAL: true } : {}) });
      }
      this.add({ RECORD: SR.IMPL_PARAMS, OWNERINDEX: impl, OWNERPARTID: -1 });
    }
    return this;
  }

  /**
   * Packages given by which pin is on each pad: `order[k]` names the pin on pad k + 1 ('nc': none). The map and the
   * words of the description come from it. A pad name the symbol has no pin for, or a count that is not the package's, is a fault in the table.
   */
  packagesBy(choices: [string, string[]][], current: string): this { return this.packages(this.choicesBy(choices), current); }
  choicesBy(choices: [string, string[]][]): PackageChoice[] {
    const pins = new Map(this.bags.filter(isPin).map((b) => [b.get('DESIGNATOR') ?? '', b.get('NAME') ?? '']));
    return choices.map(([pkg, order]) => {
      const p = packageNamed(pkg);
      if (!p) throw new Error(`${this.libRef}: no package ${pkg}`);
      if (order.length !== p.pins) throw new Error(`${this.libRef}: ${pkg} has ${p.pins} pads, ${order.length} are named`);
      for (const n of order) if (n !== 'nc' && ![...pins.values()].includes(n)) throw new Error(`${this.libRef}: ${pkg} names a pin ${n} the symbol has not`);
      const map = Object.fromEntries([...pins].map(([d, name]) => [d, order.flatMap((n, k) => (n === name ? [String(k + 1)] : []))]));
      return { package: p.name, footprint: p.name, map, order: order.map((n, k) => `${k + 1} ${n === 'nc' ? 'no pin' : n}`).join(', ') };
    });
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
    .packages([...kindChoices('resistor'), ...sharedChoices(AXIAL)], d.resistor);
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
    .packages([...polarisedChoices(), ...sharedChoices(RADIAL)], d.tantalum);
  const ind = coil(new StarterSymbol('Inductor', 'Inductor'), american);
  valued(two(ind, 10, -10), 'L?', '10u', 8)
    .sim({ name: 'INDUCTOR', description: 'Inductor', kind: 'General', subKind: 'Inductor', prefix: 'L', netlist: '@DESIGNATOR %1 %2 @VALUE ?"INITIAL CURRENT"¦IC=@"INITIAL CURRENT"¦', params: [['Value', '*'], ['Initial Current', '']] })
    .packages(kindChoices('inductor'), d.inductor);
  // The rest: the simulation parts under the library's names where there is one, and plain drawings for the others
  const kit = new Map(simPartSymbols(style).map((s) => [s.libRef, s]));
  const K = (ref: string, libRef: string, description: string, designator: string) => StarterSymbol.from(kit.get(ref)!, libRef, description, { designator });
  const boxed = (libRef: string, description: string, designator: string, draw: (s: StarterSymbol) => void) => {
    const s = new StarterSymbol(libRef, description).rect([-3, -10], [3, 10]);
    draw(s);
    return two(s, 10, -10).designator(designator, [10, 4]).param('Comment', libRef, [10, -6], true);
  };
  const ntc = boxed('Thermistor NTC', 'Thermistor, negative temperature coefficient', 'RT?', (s) => s.line([-8, -8], [6, 8]).line([-12, -8], [-8, -8]));
  const ptc = boxed('Thermistor PTC', 'Thermistor, positive temperature coefficient', 'RT?', (s) => s.line([-8, -8], [6, 8]).line([6, 8], [10, 8]));
  const varistor = boxed('Varistor', 'Varistor', 'RV?', (s) => s.line([-8, -8], [6, 8]).line([-8, -8], [-8, -12]));
  const bead = boxed('Ferrite Bead', 'Ferrite bead', 'FB?', (s) => s.line([0, -10], [0, 10], 1, 2));
  const trimcap = new StarterSymbol('Variable Capacitor', 'Variable capacitor').line([-8, 2], [8, 2], 1, 2).line([-8, -2], [8, -2], 1, 2);
  arrow(trimcap, [-9, -8], [9, 8]);
  two(trimcap, 2, -2).designator('C?', [14, 4]).param('Comment', 'Variable Capacitor', [14, -6], true);
  // Four resistors in one package, each between the pins facing each other (1 and 8, 2 and 7 …)
  const array = new StarterSymbol('Resistor Array 4', 'Four resistors in one package, each on its own two pins');
  for (let k = 0; k < 4; k++) {
    const y = 15 - 10 * k;
    array.rect([-8, y - 2], [8, y + 2]).pin(String(k + 1), String(k + 1), [-8, y], 2, 12, { showName: false }).pin(String(8 - k), String(8 - k), [8, y], 0, 12, { showName: false });
  }
  array.designator('RN?', [-8, 22]).param('Comment', '=Value', [-8, -28], true).param('Value', '10k', [-8, -28]);
  return [res, cap, pol, ind,
    K('POT', 'Potentiometer', 'Potentiometer', 'RV?'), K('POT', 'Trimmer', 'Trimmer potentiometer', 'RV?'), ntc, ptc, varistor, trimcap, array, bead,
    K('TRANSFORMER', 'Transformer', 'Transformer, two windings', 'T?'), K('TRANSFORMER', 'Common-Mode Choke', 'Common-mode choke, two windings on one core', 'L?'),
    K('XTAL', 'Crystal', 'Crystal', 'Y?').packages(sharedChoices(['HC-49US']), 'HC-49US'),
    K('FUSE', 'Fuse', 'Fuse', 'F?'), K('FUSE', 'Resettable Fuse', 'Resettable fuse (PTC)', 'F?')];
}

export const DIODE_PACKAGES = ['SOD-123', 'SOD-323', 'SOD-523', 'SOD-882', 'SOD-80', 'SMA', 'SMB', 'SMC'];
/** The through-hole packages of the passive parts and the diodes. */
const AXIAL = ['Axial 3.4 mm', 'Axial 6.3 mm', 'Axial 9 mm', 'Axial 11.5 mm', 'Axial 15.5 mm'];
const RADIAL = ['Radial 5 mm', 'Radial 6.3 mm', 'Radial 8 mm', 'Radial 10 mm', 'Radial 12.5 mm', 'Radial 16 mm'];
const AXIAL_DIODE = ['DO-35', 'DO-41'];

/** The diodes: pin 1 the cathode (at the bottom, where the bar is), pin 2 the anode. */
export function diodeSymbols(d: StarterDefaults = STARTER_DEFAULTS): StarterSymbol[] {
  const diode = (libRef: string, description: string, model: string, kind: '' | 'schottky' | 'zener' | 'tvs' | 'tvs2' = '') => {
    const s = new StarterSymbol(libRef, description).polygon([[-6, 5], [6, 5], [0, -5]]).line([-6, -5], [6, -5], 1, 2);
    // The cathode's bar: hooked at both ends for a Schottky, bent at both for a Zener and a suppressor
    if (kind === 'schottky') s.line([-6, -5], [-6, -2]).line([-6, -2], [-4, -2]).line([6, -5], [6, -8]).line([6, -8], [4, -8]);
    if (kind === 'zener' || kind === 'tvs' || kind === 'tvs2') s.line([-6, -5], [-6, -2]).line([6, -5], [6, -8]);
    // (a suppressor for both ways: a second diode under the first, the other way up, sharing the bar)
    if (kind === 'tvs2') s.polygon([[-6, -15], [6, -15], [0, -5]]);
    const low = kind === 'tvs2' ? -15 : -5;
    s.pin('1', 'K', [0, low], 3, 20 + low, QUIET).pin('2', 'A', [0, 5], 1, 15, QUIET)
      .designator('D?', [10, 4]).param('Comment', libRef, [10, -6], true);
    if (model) s.sim({ name: model, description, kind: 'Diode', subKind: 'Diode', prefix: 'D', netlist: '@DESIGNATOR %1 %2 @MODEL ?AREA¦@AREA¦ ?OFF¦OFF¦ ?"INITIAL VOLTAGE"¦IC=@"INITIAL VOLTAGE"¦ ?TEMPERATURE¦TEMP=@TEMPERATURE¦',
      file: { entity: model, kind: 'MDL' }, params: [['Area', ''], ['Off', ''], ['Initial Voltage', ''], ['Temperature', '']], portMap: [['1', '2'], ['2', '1']] });
    // (one diode in a three-lead package: anode on pad 1, cathode on pad 3, pad 2 with no pin)
    const three = kind === '' || kind === 'schottky' || kind === 'zener' ? s.choicesBy(every(['SOT-23', 'SC-70'], ['A', 'nc', 'K'])) : [];
    return s.packages([...sharedChoices(DIODE_PACKAGES), ...three, ...(kind === 'tvs2' ? [] : sharedChoices(AXIAL_DIODE))], d.diode);
  };
  // Two diodes in a three-lead package, numbered as the package has them (as BAV99, BAV70 and BAW56)
  const pair = (libRef: string, description: string, draw: (s: StarterSymbol) => StarterSymbol) =>
    draw(new StarterSymbol(libRef, description)).designator('D?', [12, 12]).param('Comment', libRef, [12, -22], true).packages(sharedChoices(['SOT-23', 'SC-70']), 'SOT-23');
  const NUMBERED = { showName: false };
  const series = pair('Dual Diode Series', 'Two diodes in series, the middle brought out', (s) => s.polygon([[-5, 2], [5, 2], [0, 10]]).line([-5, 10], [5, 10], 1, 2).polygon([[-5, -10], [5, -10], [0, -2]]).line([-5, -2], [5, -2], 1, 2)
    .line([0, -2], [0, 2]).line([0, 0], [10, 0]).pin('1', 'A', [0, -10], 3, 10, NUMBERED).pin('2', 'K', [0, 10], 1, 10, NUMBERED).pin('3', 'M', [10, 0], 0, 10, NUMBERED));
  const side = (libRef: string, description: string, cathodes: boolean) => pair(libRef, description, (s) => {
    for (const m of [-1, 1]) {
      if (cathodes) s.polygon([[m * 10, 5], [m * 10, -5], [m * 2, 0]]).line([m * 2, -5], [m * 2, 5], 1, 2);
      else s.polygon([[m * 2, 5], [m * 2, -5], [m * 10, 0]]).line([m * 10, -5], [m * 10, 5], 1, 2);
    }
    return s.line([-2, 0], [2, 0]).line([0, 0], [0, -10]).pin('1', cathodes ? 'A1' : 'K1', [-10, 0], 2, 10, NUMBERED).pin('2', cathodes ? 'A2' : 'K2', [10, 0], 0, 10, NUMBERED).pin('3', cathodes ? 'K' : 'A', [0, -10], 3, 10, NUMBERED);
  });
  // A light-emitting diode from the simulation parts (it lights in Live Simulation); a photodiode; three LEDs on one anode; a bridge
  const kit = new Map(simPartSymbols().map((s) => [s.libRef, s]));
  const led = StarterSymbol.from(kit.get('LED_VF')!, 'LED', 'Light-emitting diode', { designator: 'D?' }).packagesBy(every(['LED 0603', 'LED 3 mm', 'LED 5 mm'], ['K', 'A']), 'LED 0603');
  const photo = new StarterSymbol('Photodiode', 'Photodiode').polygon([[-6, 5], [6, 5], [0, -5]]).line([-6, -5], [6, -5], 1, 2);
  arrow(arrow(photo, [-18, 9], [-9, 3]), [-18, 3], [-9, -3]);
  photo.pin('1', 'K', [0, -5], 3, 15, QUIET).pin('2', 'A', [0, 5], 1, 15, QUIET).designator('D?', [10, 4]).param('Comment', 'Photodiode', [10, -6], true);
  const rgb = new StarterSymbol('RGB LED', 'Three light-emitting diodes on one anode (red, green, blue)').line([-20, 12], [20, 12]);
  for (const [k, n] of ['R', 'G', 'B'].entries()) {
    const x = (k - 1) * 20;
    rgb.line([x, 12], [x, 5]).polygon([[x - 5, 5], [x + 5, 5], [x, -4]]).line([x - 5, -4], [x + 5, -4], 1, 2).pin(n, n, [x, -4], 3, 16, { showName: false });
    arrow(rgb, [x + 6, 2], [x + 10, 6]);
  }
  rgb.pin('A', 'A', [0, 12], 1, 8, { showName: false }).designator('D?', [28, 8]).param('Comment', 'RGB LED', [28, -2], true);
  const bridge = new StarterSymbol('Bridge Rectifier', 'Bridge rectifier').polygon([[0, 15], [15, 0], [0, -15], [-15, 0]], 1, false).polygon([[-4, -3], [4, -3], [0, 4]]).line([-4, 4], [4, 4], 1, 2);
  bridge.line([4, 17], [8, 17]).line([6, 15], [6, 19]).line([4, -17], [8, -17]);
  bridge.pin('1', '+', [0, 15], 1, 5, QUIET).pin('2', 'AC1', [-15, 0], 2, 5, QUIET).pin('3', 'AC2', [15, 0], 0, 5, QUIET).pin('4', '-', [0, -15], 3, 5, QUIET)
    .designator('D?', [18, 14]).param('Comment', 'Bridge Rectifier', [18, -24], true);
  return [
    diode('Diode', 'Diode', '1N4148'),
    diode('Schottky Diode', 'Schottky diode', '', 'schottky'),
    diode('Zener Diode', 'Zener diode', '', 'zener'),
    diode('TVS Diode', 'Transient voltage suppressor, one way', '', 'tvs'),
    diode('TVS Diode Bidirectional', 'Transient voltage suppressor, both ways', '', 'tvs2'),
    led, photo, rgb, series,
    side('Dual Diode Common Cathode', 'Two diodes on one cathode', true), side('Dual Diode Common Anode', 'Two diodes on one anode', false),
    bridge,
  ];
}

/* ─── Transistors, analogue parts and logic ──────────────────────────────────────────────────────── */

const HIDDEN = { showName: false, showDesignator: false };
const every = (pkgs: string[], order: string[]): [string, string[]][] => pkgs.map((p) => [p, order]);
const SMALL = ['SOT-23', 'SC-70', 'SC-75', 'SOT-523'];
const arrow = (s: StarterSymbol, from: XY, to: XY): StarterSymbol => {
  const dx = to[0] - from[0], dy = to[1] - from[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  return s.line(from, to).polygon([to, [to[0] - 3 * ux - 1.5 * uy, to[1] - 3 * uy + 1.5 * ux], [to[0] - 3 * ux + 1.5 * uy, to[1] - 3 * uy - 1.5 * ux]]);
};
type XY = [number, number];

/** The transistors and their relations. Pin numbers are the simulator's order (collector, base, emitter; drain, gate, source): the pads are by each package's pin map. */
export function transistorSymbols(style: SymbolStyle = 'european', d: StarterDefaults = STARTER_DEFAULTS): StarterSymbol[] {
  const kit = new Map(simPartSymbols(style).map((s) => [s.libRef, s]));
  const K = (ref: string, libRef: string, description: string, o: Parameters<typeof StarterSymbol.from>[3] = {}) => StarterSymbol.from(kit.get(ref)!, libRef, description, { designator: 'Q?', ...o });
  const bjt: [string, string[]][] = [...every(SMALL, ['B', 'E', 'C']), ['SOT-223', ['B', 'C', 'E', 'C']], ['SOT-89', ['B', 'C', 'E']], ['SOT-89', ['E', 'C', 'B']], ...every(['DPAK', 'D2PAK'], ['B', 'C', 'E']),
    ['TO-92', ['E', 'B', 'C']], ['TO-92', ['C', 'B', 'E']], ...every(['TO-220', 'TO-247'], ['B', 'C', 'E'])];
  const mos: [string, string[]][] = [...every(SMALL, ['G', 'S', 'D']), ['SOT-223', ['G', 'D', 'S', 'D']], ['SOT-89', ['G', 'D', 'S']], ...every(['DPAK', 'D2PAK'], ['G', 'D', 'S']), ['SOIC-8', ['S', 'S', 'S', 'G', 'D', 'D', 'D', 'D']],
    ['TO-92', ['S', 'G', 'D']], ['TO-92', ['D', 'G', 'S']], ...every(['TO-220', 'TO-247'], ['G', 'D', 'S'])];
  const igbt = new StarterSymbol('IGBT', 'Insulated-gate bipolar transistor').line([-6, -6], [-6, 6], 1, 2).line([-3, -7], [-3, 7], 1, 2).line([-3, 3], [10, 10]).line([-3, -3], [10, -10]).polygon([[10, -10], [5, -9.6], [7.5, -6]]);
  igbt.pin('1', 'C', [10, 10], 1, 10, HIDDEN).pin('2', 'G', [-6, 0], 2, 14, HIDDEN).pin('3', 'E', [10, -10], 3, 10, HIDDEN).designator('Q?', [18, 4]).param('Comment', 'IGBT', [18, -6], true);
  const photo = new StarterSymbol('Phototransistor', 'Phototransistor (NPN)').circle([3, 0], 12).line([-4, -7], [-4, 7], 1, 2).line([-4, 3], [10, 10]).line([-4, -3], [10, -10]).polygon([[10, -10], [5, -9.6], [7.5, -6]]);
  arrow(arrow(photo, [-20, 11], [-11, 5]), [-20, 5], [-11, -1]);
  photo.pin('1', 'C', [10, 10], 1, 10, HIDDEN).pin('2', 'E', [10, -10], 3, 10, HIDDEN).designator('Q?', [18, 4]).param('Comment', 'Phototransistor', [18, -6], true);
  return [
    K('NPN_BETA', 'NPN', 'NPN bipolar transistor').packagesBy(bjt, d.transistor),
    K('PNP_BETA', 'PNP', 'PNP bipolar transistor').packagesBy(bjt, d.transistor),
    K('DARLINGTON', 'Darlington', 'Darlington pair (NPN)').packagesBy(bjt, d.transistor),
    K('NMOS_VT', 'N-MOSFET', 'N-channel MOSFET').packagesBy(mos, d.transistor),
    K('PMOS_VT', 'P-MOSFET', 'P-channel MOSFET').packagesBy(mos, d.transistor),
    K('NJFET', 'N-JFET', 'N-channel JFET').packagesBy(every(['SOT-23', 'TO-92'], ['D', 'S', 'G']), d.transistor),
    K('PJFET', 'P-JFET', 'P-channel JFET').packagesBy(every(['SOT-23', 'TO-92'], ['D', 'S', 'G']), d.transistor),
    igbt.packagesBy(every(['DPAK', 'D2PAK', 'TO-220', 'TO-247'], ['G', 'C', 'E']), d.transistor),
    photo,
    K('OPTO', 'Optocoupler', 'Optocoupler: an LED and a phototransistor', { designator: 'U?' }),
    K('SCR', 'Thyristor', 'Thyristor (SCR)', { names: { 1: 'A', 2: 'K' } }).packagesBy([['SOT-223', ['K', 'A', 'G', 'A']], ...every(['DPAK', 'TO-220'], ['K', 'A', 'G'])], d.transistor),
    K('TRIAC', 'TRIAC', 'TRIAC', { names: { 1: 'T2', 2: 'T1' } }).packagesBy([['SOT-223', ['T1', 'T2', 'G', 'T2']], ...every(['DPAK', 'TO-220'], ['T1', 'T2', 'G'])], d.transistor),
  ];
}

/** The analogue parts: amplifiers and comparators numbered as their usual packages have them, the regulators, a shunt reference, the 555. */
export function analogueSymbols(style: SymbolStyle = 'european'): StarterSymbol[] {
  const kit = new Map(simPartSymbols(style).map((s) => [s.libRef, s]));
  const amp = kit.get('OPAMP')!;
  const SO8 = ['SOIC-8', 'MSOP-8', 'TSSOP-8', 'DIP-8'], FIVE = ['SOT-25', 'SC-70-5'];
  const titled = (s: StarterSymbol) => s.designator('U?', [0, 24]).param('Comment', s.libRef, [24, 16], true);
  // (a comparator's mark inside the triangle: a step)
  const step = (s: StarterSymbol, parts: number) => { for (let k = 1; k <= parts; k++) s.polyline([[12, -4], [16, -4], [16, 4], [20, 4]], k); return s; };
  const single = StarterSymbol.from(amp, 'Op-Amp', 'Operational amplifier', { designator: 'U?', numbers: false })
    .packagesBy([...every(SO8, ['nc', '-', '+', 'V-', 'nc', 'OUT', 'V+', 'nc']), ...FIVE.flatMap((p): [string, string[]][] => [[p, ['OUT', 'V-', '+', '-', 'V+']], [p, ['+', 'V-', '-', 'OUT', 'V+']]])], 'SOIC-8');
  // Two and four in a package: each amplifier a part, the supply pins on the first, numbered as the eight- and fourteen-pin packages have them
  const dual = (libRef: string, description: string) => titled(new StarterSymbol(libRef, description, 2).part(amp, 1, { 3: '3', 2: '2', 6: '1', 7: '8', 4: '4' }).part(amp, 2, { 3: '5', 2: '6', 6: '7' }));
  const quad = titled(new StarterSymbol('Op-Amp Quad', 'Operational amplifier, four in a package', 4)
    .part(amp, 1, { 3: '3', 2: '2', 6: '1', 7: '4', 4: '11' }).part(amp, 2, { 3: '5', 2: '6', 6: '7' }).part(amp, 3, { 3: '10', 2: '9', 6: '8' }).part(amp, 4, { 3: '12', 2: '13', 6: '14' }));
  const comparator = step(titled(new StarterSymbol('Comparator', 'Comparator').part(amp, 1, { 3: '1', 2: '3', 6: '4', 7: '5', 4: '2' })), 1);
  const reg = StarterSymbol.from(kit.get('REGULATOR')!, 'Voltage Regulator', 'Voltage regulator, fixed, three pins', { designator: 'U?' })
    .packagesBy([['SOT-223', ['GND', 'OUT', 'IN', 'OUT']], ...every(['DPAK', 'D2PAK'], ['IN', 'GND', 'OUT']), ['SOT-23', ['GND', 'OUT', 'IN']], ['SOT-89', ['OUT', 'GND', 'IN']], ['SOT-89', ['GND', 'IN', 'OUT']], ['TO-220', ['IN', 'GND', 'OUT']], ['TO-92', ['OUT', 'GND', 'IN']]], 'SOT-223');
  const NAMED = { showDesignator: false };
  const adj = new StarterSymbol('Voltage Regulator Adjustable', 'Voltage regulator, adjustable, three pins').rect([-15, -10], [15, 10]);
  adj.pin('3', 'IN', [-15, 0], 2, 15, NAMED).pin('1', 'ADJ', [0, -10], 3, 10, NAMED).pin('2', 'OUT', [15, 0], 0, 15, NAMED).designator('U?', [-15, 13]).param('Comment', 'Adjustable Regulator', [6, -20], true);
  adj.packagesBy([['SOT-223', ['ADJ', 'OUT', 'IN', 'OUT']], ...every(['DPAK', 'D2PAK', 'TO-220', 'TO-92'], ['ADJ', 'OUT', 'IN'])], 'SOT-223');
  // A shunt reference: a Zener's drawing with its reference pin at the side, the cathode up
  const ref = new StarterSymbol('Voltage Reference', 'Voltage reference, shunt, adjustable').polygon([[-6, -5], [6, -5], [0, 5]]).line([-6, 5], [6, 5], 1, 2).line([-6, 5], [-6, 2]).line([6, 5], [6, 8]).line([-10, 0], [-3, 0]);
  ref.pin('1', 'K', [0, 5], 1, 15, HIDDEN).pin('2', 'A', [0, -5], 3, 15, HIDDEN).pin('3', 'REF', [-10, 0], 2, 10, HIDDEN).designator('U?', [10, 4]).param('Comment', 'Voltage Reference', [10, -6], true);
  ref.packagesBy([['SOT-23', ['K', 'REF', 'A']], ['SOT-23', ['REF', 'K', 'A']], ['TO-92', ['REF', 'A', 'K']]], 'SOT-23');
  return [
    single,
    dual('Op-Amp Dual', 'Operational amplifier, two in a package').packages(sharedChoices(SO8), 'SOIC-8'),
    quad.packages(sharedChoices(['SOIC-14', 'TSSOP-14', 'DIP-14']), 'SOIC-14'),
    comparator.packages(sharedChoices(FIVE), 'SOT-25'),
    step(dual('Comparator Dual', 'Comparator, two in a package'), 2).packages(sharedChoices(SO8), 'SOIC-8'),
    reg, adj, ref,
    StarterSymbol.from(kit.get('NE555')!, '555 Timer', '555 timer', { designator: 'U?', comment: '555', numbers: true }).packages(sharedChoices(['SOIC-8', 'DIP-8']), 'SOIC-8'),
  ];
}

/** The gates: one to a package with its supply pins, and four (or six) to a fourteen-pin package, numbered as the 74 series has them. */
export function logicSymbols(style: SymbolStyle = 'european'): StarterSymbol[] {
  const kit = new Map(simPartSymbols(style).map((s) => [s.libRef, s]));
  const POWER = { electrical: 7, showName: false, showDesignator: false };
  const FIVE = ['SOT-25', 'SC-70-5'];
  // One gate: the simulation part with its supply pins added (they stand at the top and the bottom of the shape)
  const one = (ref: string, libRef: string, description: string, reach: number) => {
    const s = StarterSymbol.from(kit.get(ref)!, libRef, description, { designator: 'U?' });
    s.pin('VCC', 'VCC', [0, reach], 1, 20 - reach, POWER).pin('GND', 'GND', [0, -reach], 3, 20 - reach, POWER);
    const two = s.bags.filter(isPin).some((b) => b.get('NAME') === 'B');
    return s.packagesBy(every(FIVE, two ? ['A', 'B', 'GND', 'OUT', 'VCC'] : ['nc', 'IN', 'GND', 'OUT', 'VCC']), 'SOT-25');
  };
  const buffer = new StarterSymbol('Buffer', 'Buffer, one in a package').polygon([[-10, 10], [-10, -10], [8, 0]], 1, false);
  buffer.pin('1', 'IN', [-10, 0], 2, 10, HIDDEN).pin('2', 'OUT', [8, 0], 0, 12, HIDDEN).pin('VCC', 'VCC', [0, 4], 1, 16, POWER).pin('GND', 'GND', [0, -4], 3, 16, POWER)
    .designator('U?', [-10, 14]).param('Comment', 'Buffer', [-10, -22], true);
  buffer.packagesBy(every(FIVE, ['nc', 'IN', 'GND', 'OUT', 'VCC']), 'SOT-25');
  // Several gates: each a part, and the supply a part of its own (a small box, pin 14 above and pin 7 below)
  const many = (ref: string, libRef: string, description: string, gates: string[][]) => {
    const s = new StarterSymbol(libRef, description, gates.length + 1), g = kit.get(ref)!;
    gates.forEach((pins, k) => s.part(g, k + 1, pins.length === 3 ? { 1: pins[0]!, 2: pins[1]!, 3: pins[2]! } : { 1: pins[0]!, 2: pins[1]! }));
    const p = gates.length + 1;
    // (room for both names, and the texts beside its pins, not across them)
    s.rect([-10, -30], [10, 30], p).pin('14', 'VCC', [0, 30], 1, 10, { part: p, electrical: 7 }).pin('7', 'GND', [0, -30], 3, 10, { part: p, electrical: 7 });
    return s.designator('U?', [4, 32]).param('Comment', libRef, [4, -40], true).packages(sharedChoices(['SOIC-14', 'TSSOP-14', 'DIP-14']), 'SOIC-14');
  };
  const QUAD = [['1', '2', '3'], ['4', '5', '6'], ['9', '10', '8'], ['12', '13', '11']];
  const HEX = [['1', '2'], ['3', '4'], ['5', '6'], ['9', '8'], ['11', '10'], ['13', '12']];
  return [
    one('AND', 'AND Gate', 'AND gate, two inputs, one in a package', 14), one('NAND', 'NAND Gate', 'NAND gate, two inputs, one in a package', 14),
    one('OR', 'OR Gate', 'OR gate, two inputs, one in a package', 14), one('NOR', 'NOR Gate', 'NOR gate, two inputs, one in a package', 14),
    one('XOR', 'XOR Gate', 'Exclusive-OR gate, two inputs, one in a package', 14),
    one('NOT', 'Inverter', 'Inverter, one in a package', 4), one('SCHMITT_NOT', 'Schmitt Inverter', 'Schmitt-trigger inverter, one in a package', 4), buffer,
    many('AND', 'Quad AND Gate', 'AND gates, two inputs, four in a package (as 74x08)', QUAD), many('NAND', 'Quad NAND Gate', 'NAND gates, two inputs, four in a package (as 74x00)', QUAD),
    many('OR', 'Quad OR Gate', 'OR gates, two inputs, four in a package (as 74x32)', QUAD),
    many('NOR', 'Quad NOR Gate', 'NOR gates, two inputs, four in a package (as 74x02)', [['2', '3', '1'], ['5', '6', '4'], ['8', '9', '10'], ['11', '12', '13']]),
    many('XOR', 'Quad XOR Gate', 'Exclusive-OR gates, two inputs, four in a package (as 74x86)', QUAD),
    many('NOT', 'Hex Inverter', 'Inverters, six in a package (as 74x04)', HEX), many('SCHMITT_NOT', 'Hex Schmitt Inverter', 'Schmitt-trigger inverters, six in a package (as 74x14)', HEX),
  ];
}

/* ─── Switches and what a circuit drives; connectors and board parts ─────────────────────────────── */

/** Switches, a relay, and the things a circuit drives or is fed by. Their footprints are their makers', so they come without one. */
export function switchSymbols(style: SymbolStyle = 'european'): StarterSymbol[] {
  const kit = new Map(simPartSymbols(style).map((s) => [s.libRef, s]));
  const K = (ref: string, libRef: string, description: string, designator: string) => StarterSymbol.from(kit.get(ref)!, libRef, description, { designator });
  const NUM = { showName: false };
  // Two changeover switches thrown together: 1, 2 (common), 3 and 4, 5 (common), 6
  const dpdt = new StarterSymbol('Switch DPDT', 'Switch, two poles, two ways');
  for (const [k, x] of [-20, 20].entries()) {
    dpdt.circle([x - 10, 8], 1.5).circle([x + 10, 8], 1.5).circle([x, -8], 1.5).line([x, -8], [x - 9, 7], 1, 2);
    dpdt.pin(String(3 * k + 1), String(3 * k + 1), [x - 10, 8], 1, 12, NUM).pin(String(3 * k + 2), String(3 * k + 2), [x, -8], 3, 12, NUM).pin(String(3 * k + 3), String(3 * k + 3), [x + 10, 8], 1, 12, NUM);
  }
  dpdt.line([-24, 0], [16, 0]).designator('SW?', [34, 4]).param('Comment', 'Switch DPDT', [34, -6], true);
  // A relay with a changeover contact: the coil on 1 and 2, then common, the contact it rests on, the contact it makes
  const relay = new StarterSymbol('Relay SPDT', 'Relay, one changeover contact').rect([-26, -6], [-14, 6]).line([-26, -6], [-14, 6])
    .circle([10, -8], 1.5).circle([0, 8], 1.5).circle([20, 8], 1.5).line([10, -8], [1, 7], 1, 2).line([-14, 0], [5, 0]);
  relay.pin('1', 'A1', [-20, 6], 1, 14, NUM).pin('2', 'A2', [-20, -6], 3, 14, NUM).pin('3', 'COM', [10, -8], 3, 12, NUM).pin('4', 'NC', [0, 8], 1, 12, NUM).pin('5', 'NO', [20, 8], 1, 12, NUM)
    .designator('K?', [28, 4]).param('Comment', 'Relay SPDT', [28, -6], true);
  const dome = Array.from({ length: 13 }, (_, k): XY => [10 * Math.cos((Math.PI * k) / 12), 10 * Math.sin((Math.PI * k) / 12)]);
  const buzzer = new StarterSymbol('Buzzer', 'Buzzer').polyline([...dome, [-10, 0], [10, 0]]).line([4, 14], [8, 14]).line([6, 12], [6, 16]);
  buzzer.pin('1', '+', [10, 0], 3, 10, HIDDEN).pin('2', '-', [-10, 0], 3, 10, HIDDEN).designator('BZ?', [14, 10]).param('Comment', 'Buzzer', [14, 0], true);
  const mic = new StarterSymbol('Microphone', 'Microphone').circle([0, 0], 8).line([8, -9], [8, 9], 1, 2);
  mic.pin('1', '+', [0, 8], 1, 12, HIDDEN).pin('2', '-', [0, -8], 3, 12, HIDDEN).designator('MK?', [14, 4]).param('Comment', 'Microphone', [14, -6], true);
  const motor = new StarterSymbol('Motor', 'Motor').circle([0, 0], 10).polyline([[-5, -5], [-5, 5], [0, -1], [5, 5], [5, -5]]);
  motor.pin('1', '+', [0, 10], 1, 10, HIDDEN).pin('2', '-', [0, -10], 3, 10, HIDDEN).designator('M?', [14, 4]).param('Comment', 'Motor', [14, -6], true);
  const battery = new StarterSymbol('Battery', 'Battery').line([-8, 6], [8, 6]).line([-4, 2], [4, 2], 1, 2).line([-8, -2], [8, -2]).line([-4, -6], [4, -6], 1, 2).line([-12, 12], [-8, 12]).line([-10, 10], [-10, 14]);
  battery.pin('1', '+', [0, 6], 1, 14, HIDDEN).pin('2', '-', [0, -6], 3, 14, HIDDEN).designator('BT?', [14, 4]).param('Comment', 'Battery', [14, -6], true);
  return [
    K('SWITCH', 'Switch', 'Switch, one pole, on and off', 'SW?'), K('SWITCH_SPDT', 'Switch SPDT', 'Switch, one pole, two ways', 'SW?'), dpdt, K('PUSHBUTTON', 'Push Button', 'Push button', 'SW?'),
    K('RELAY', 'Relay', 'Relay, one contact that closes', 'K?'), relay, buzzer, K('SPEAKER', 'Speaker', 'Speaker', 'LS?'), mic, motor, battery, K('LAMP', 'Lamp', 'Lamp', 'DS?'),
  ];
}

/** How many pins a row of a header may have. */
export const HEADER_PINS = 40;
/** Pin headers of one row and of two (each with its footprint), and what a board has besides parts: a jumper, a test point, a hole for a screw, a fiducial mark, an antenna. */
export function connectorSymbols(style: SymbolStyle = 'european'): StarterSymbol[] {
  const kit = new Map(simPartSymbols(style).map((s) => [s.libRef, s]));
  const PASSIVE = { showName: false };
  const header = (rows: 1 | 2, n: number) => {
    const name = `Header ${rows}x${n}`, w = rows === 1 ? 15 : 20, low = -(n - 1) * 10 - 5;
    const s = new StarterSymbol(name, rows === 1 ? `Pin header, one row of ${n}` : `Pin header, two rows of ${n}`).rect([0, low], [w, 5]);
    for (let k = 0; k < n; k++) {
      if (rows === 1) s.pin(String(k + 1), String(k + 1), [0, -k * 10], 2, 10, PASSIVE);
      else s.pin(String(2 * k + 1), String(2 * k + 1), [0, -k * 10], 2, 10, PASSIVE).pin(String(2 * k + 2), String(2 * k + 2), [w, -k * 10], 0, 10, PASSIVE);
    }
    // (a row of 2 to 16 also comes as a JST header of 2.5 or 2.0 mm, its circuits counted the same way)
    const jst = rows === 1 && n >= JST_PINS[0] && n <= JST_PINS[1] ? [`JST XH ${n}`, `JST PH ${n}`] : [];
    return s.designator('J?', [0, 8]).param('Comment', name, [0, low - 10], true).packages(sharedChoices([`HDR${rows}X${n}`, ...jst]), '');
  };
  // A named connector: a box with its contacts down the left by their names (a contact number may stand for several pins of one name)
  const named = (libRef: string, description: string, contacts: [string, string][], width = 40) => {
    const low = -(contacts.length - 1) * 10 - 5, s = new StarterSymbol(libRef, description).rect([0, low], [width, 5]);
    contacts.forEach(([number, name], k) => s.pin(number, name, [0, -k * 10], 2, 10));
    return s.designator('J?', [0, 8]).param('Comment', libRef, [0, low - 10], true);
  };
  const terminal = named('Screw Terminal 2', 'Screw terminal block, two positions', [['1', '1'], ['2', '2']], 15).packages(sharedChoices(['Screw Terminal 5.08 mm 2']), '');
  const board = (s: StarterSymbol, designator: string, at: XY = [10, 4]) => { s.bags[0]!.set('COMPONENTKIND', '5'); return s.designator(designator, at).param('Comment', s.libRef, [at[0], at[1] - 10], true); };
  const jumper = new StarterSymbol('Jumper', 'Jumper: two pins and the link over them').circle([-5, 0], 1.5).circle([5, 0], 1.5).polyline([[-5, 2], [-3, 5], [3, 5], [5, 2]]);
  jumper.pin('1', '1', [-5, 0], 2, 5, HIDDEN).pin('2', '2', [5, 0], 0, 5, HIDDEN).designator('JP?', [-8, 8]).param('Comment', 'Jumper', [-8, -12], true).packages(sharedChoices(['HDR1X2']), '');
  const bridge = new StarterSymbol('Solder Bridge', 'Solder bridge: two lands a blob of solder joins').rect([-5, -3], [-1, 3]).rect([1, -3], [5, 3]);
  bridge.pin('1', '1', [-5, 0], 2, 5, HIDDEN).pin('2', '2', [5, 0], 0, 5, HIDDEN).designator('SB?', [-8, 6]).param('Comment', 'Solder Bridge', [-8, -14], true);
  const tp = StarterSymbol.from(kit.get('TESTPOINT')!, 'Test Point', 'Test point', { designator: 'TP?' }).packages(sharedChoices(['Test Point 1.0 mm', 'Test Point 1.5 mm', 'Test Point 2.0 mm', 'Test Point Hole 1 mm']), 'Test Point 1.0 mm');
  tp.bags[0]!.set('COMPONENTKIND', '5');
  const hole = new StarterSymbol('Mounting Hole', 'Hole for a screw, its land a pin (for the chassis or ground)').circle([0, 0], 6).circle([0, 0], 3).pin('1', '1', [0, -6], 3, 4, HIDDEN);
  board(hole, 'H?').packages(sharedChoices(['Hole M2', 'Hole M2.5', 'Hole M3', 'Hole M4']), 'Hole M3');
  const fid = new StarterSymbol('Fiducial', 'Fiducial mark for the assembly machine\'s camera').circle([0, 0], 5).polygon([[-2, 0], [0, 2], [2, 0], [0, -2]]);
  board(fid, 'FID?').packages(sharedChoices(['Fiducial 1 mm']), '');
  const antenna = new StarterSymbol('Antenna', 'Antenna').line([0, 0], [0, 16]).line([0, 10], [-6, 16]).line([0, 10], [6, 16]);
  antenna.pin('1', '1', [0, 0], 3, 10, HIDDEN).designator('AE?', [10, 12]).param('Comment', 'Antenna', [10, 2], true);
  // Sockets by their standards' contacts. Their footprints are their makers', one for each part number: they come without one
  const USB2: [string, string][] = [['1', 'VBUS'], ['2', 'D-'], ['3', 'D+'], ['4', 'GND'], ['S', 'SHIELD']];
  const sockets = [
    named('USB-C Receptacle', 'USB Type-C receptacle, USB 2.0: its sixteen contacts and the shell', [['A4', 'VBUS'], ['A9', 'VBUS'], ['B4', 'VBUS'], ['B9', 'VBUS'], ['A5', 'CC1'], ['B5', 'CC2'], ['A6', 'D+'], ['B6', 'D+'], ['A7', 'D-'], ['B7', 'D-'],
      ['A8', 'SBU1'], ['B8', 'SBU2'], ['A1', 'GND'], ['A12', 'GND'], ['B1', 'GND'], ['B12', 'GND'], ['S', 'SHIELD']]),
    named('USB-A Receptacle', 'USB Type-A receptacle, USB 2.0', USB2), named('USB-B Receptacle', 'USB Type-B receptacle, USB 2.0', USB2),
    named('USB Micro-B Receptacle', 'USB Micro-B receptacle, USB 2.0', [['1', 'VBUS'], ['2', 'D-'], ['3', 'D+'], ['4', 'ID'], ['5', 'GND'], ['S', 'SHIELD']]),
    named('microSD Socket', 'microSD card socket: the card\'s eight contacts in SD mode', [['1', 'DAT2'], ['2', 'CD/DAT3'], ['3', 'CMD'], ['4', 'VDD'], ['5', 'CLK'], ['6', 'VSS'], ['7', 'DAT0'], ['8', 'DAT1'], ['S', 'SHIELD']]),
    named('SD Socket', 'SD card socket: the card\'s nine contacts in SD mode', [['1', 'CD/DAT3'], ['2', 'CMD'], ['3', 'VSS1'], ['4', 'VDD'], ['5', 'CLK'], ['6', 'VSS2'], ['7', 'DAT0'], ['8', 'DAT1'], ['9', 'DAT2'], ['S', 'SHIELD']]),
    named('RJ45 Jack', 'RJ45 jack, eight contacts and the shield', [...Array.from({ length: 8 }, (_, k): [string, string] => [String(k + 1), String(k + 1)]), ['S', 'SHIELD']], 30),
  ];
  return [...Array.from({ length: HEADER_PINS }, (_, k) => header(1, k + 1)), ...Array.from({ length: HEADER_PINS - 1 }, (_, k) => header(2, k + 2)), jumper, bridge, tp, hole, fid, antenna, terminal, ...sockets];
}
