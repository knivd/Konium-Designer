/**
 * The starter library's footprints as parts of the parts library (R22). They stand there as any
 * part does: published, by Konium Designer, and Unverified until two people have compared a
 * footprint with the sheet it was made from (Confirmed) and somebody has built a board with it
 * that works (Proven). Each footprint is one part: its number is KONIUM- and the footprint's
 * name, its symbol a plain box with a pin for each pad, its datasheet the sheet its dimensions
 * were read from. What is made here is what the library keeps: a part's record and its two files,
 * and the library's note beside them.
 */
import { SymbolBuilder } from '../../formats/synthetic/demoLib';
import { makePart, padNames, type PartPackage } from '../partPackage';
import { partKey } from '../partKey';
import { LIBRARY_LICENCE, type LibraryEntry } from '../worldLibrary';
import type { FootprintDef } from '../../formats/altium/pcblib';
import { STARTER_PACKAGES } from './packages';
import { ALL_PACKAGES } from './catalogue';
import { kindFootprint, packageFootprint } from './footprints';

/** Who published them, as the library shows it, and the contributor number that stands for the program itself (nobody signs in as it). */
export const STARTER_PUBLISHER = 'Konium Designer', STARTER_BY = 'k-00000000';
/** A starter footprint's number in the parts library, and its key there. */
export const starterNumber = (footprint: string): string => `KONIUM-${footprint}`;
export const starterKey = (footprint: string): string => partKey(starterNumber(footprint));

/** Where a sheet named as a source can be read: the copy its figures were read from, which is not always its maker's own site. */
const LINKS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Diodes Incorporated, .*, (\S+(?: \(\w+\)| Standard)?), Rev\./, (m) => `https://www.diodes.com/assets/Package-Files/${({ 'TO252 (DPAK)': 'TO252-DPAK', 'TO263AB (D2PAK)': 'TO263AB%20(D2PAK)', 'TO247 Standard': 'TO247_Standard' } as Record<string, string>)[m[1]!] ?? m[1]}.pdf`],
  [/^Nexperia, package information (SOT[\w-]+)/, (m) => `https://assets.nexperia.com/documents/package-information/${m[1]}.pdf`],
  [/^NXP, package information SOT758-1/, () => 'https://www.nxp.jp/docs/en/package-information/SOT758-1.pdf'], [/^NXP, package information SOT616-3/, () => 'https://nxp.com/docs/en/package-information/SOT616-3.pdf'],
  [/^NXP, package information SOT617-1/, () => 'https://cache.nxp.com/docs/en/package-information/SOT617-1.pdf'],
  [/^Renesas, package outline drawing Q32\.7x7/, () => 'https://renesas.com/en/document/psc/package-drawing-tqfp-32pin-q327x7'], [/^Renesas, package outline drawing M28\.209/, () => 'https://renesas.com/en/document/psc/package-drawing-ssop-28pin-m28209'],
  [/^Renesas, .*\b(Q48\.7x7A|Q64\.10x10A|M28\.3|M28\.173|MDP0031|E28\.6)\b/, (m) => `https://www.renesas.com/package-image/pdf/outdrawing/${m[1]!.toLowerCase()}.pdf`],
  [/^Analog Devices, package outline ST-100-1/, () => 'https://www.analog.com/media/en/package-pcb-resources/package/92490886st_100_1.pdf'], [/^Analog Devices, package outline N-28-1/, () => 'https://www.analog.com/media/en/package-pcb-resources/package/70961940n_28_1.pdf'],
  [/^Yageo, General purpose chip resistors/, () => 'https://www.mouser.com/datasheet/2/447/PYu_RC_Group_51_RoHS_L_11-1984063.pdf'], [/^Samsung Electro-Mechanics, CL series/, () => 'https://www.digikey.ca/en/htmldatasheets/production/1892602/0/0/1/cl02c330jo2annc'],
  [/^KEMET, Tantalum/, () => 'https://yageogroup.com/content/datasheet/asset/file/KEM_T2005_T491'], [/^TDK, MLF series/, () => 'https://www.farnell.com/datasheets/1829654.pdf'],
  [/^Panasonic, Surface mount aluminium/, () => 'https://www.digikey.cn/htmldatasheets/production/1915223/0/0/1/s-series-v-type.html'],
  [/^Panasonic, Aluminium electrolytic capacitors, FR-A/, () => 'https://sy-dep-epc-lpc.web.cern.ch/components/datasheets/epc-lpc%20(converters)/FR-A-Electrolytic-Capacitor-(PANASONIC).pdf'],
  [/^Yageo, Metal film resistors/, () => 'https://www.pdp8online.com/mfm/board/datasheets/Yageo_MFR.pdf'], [/^onsemi, CASE 59-10/, () => 'https://www.onsemi.com/pub/Collateral/59-10.PDF'],
  [/^ECS, HC-49US/, () => 'https://www.mouser.com/datasheet/2/122/ecs_hc_49us-1165411.pdf'], [/^Vishay, TLUR440/, () => 'https://www.vishay.com/docs/83054/tlur440.pdf'], [/^Vishay, TLUR540/, () => 'https://www.vishay.com/docs/83055/tlur540.pdf'],
  [/^Vishay, VLMS1300/, () => 'https://cdn.sparkfun.com/assets/f/2/f/b/5/VLMO1300_datasheet.pdf'], [/^Samtec, TSW series/, () => 'https://www.digikey.at/htmldatasheets/production/880347/0/0/1/tsw-104-07-t-d.html'],
  [/^JST, XH connector/, () => 'https://pcb.mit.edu/labs/lab_01_KiCAD/eXH.pdf'], [/^JST, PH connector/, () => 'https://cdn.sparkfun.com/assets/0/e/f/7/2/ePH.pdf'], [/^Renesas, .*\bE40\.6\b/, () => 'https://www.radiolocman.com/datasheet/data.html?di=459729&/E40.6'], [/^Phoenix Contact, MKDS/, () => 'https://www.phoenixcontact.com/us/products/1715721/pdf'],
];
export const sourceLink = (source: string): string => { for (const [re, to] of LINKS) { const m = source.match(re); if (m) return to(m); } return ''; };

export interface StarterPart { footprint: string; number: string; key: string; part: PartPackage; entry: LibraryEntry }

/** A footprint as a part: a box with a pin for each pad, half down each side, linked to the footprint by its name. */
function asPart(def: FootprintDef, o: { device: string; source: string; maker: boolean }, app: string, at: Date): StarterPart {
  const number = starterNumber(def.name), pads = [...new Set(padNames(def.records))], left = Math.ceil(pads.length / 2), h = Math.max(left, 1) * 10, about = def.description ?? '';
  const s = new SymbolBuilder(number, about).rect([0, -h], [40, 10]);
  pads.forEach((n, k) => (k < left ? s.pin(n, n, [0, -k * 10], 2, 10, { showName: false }) : s.pin(n, n, [40, -(k - left) * 10], 0, 10, { showName: false })));
  s.designator('U?', [0, 14]).comment(o.device, [0, -h - 10]).footprint(def.name, o.device);
  const part = makePart({
    mpn: number, maker: STARTER_PUBLISHER, device: o.device, description: about.slice(0, 400), packageName: o.device, from: o.maker ? 'datasheet' : 'ipc',
    symbol: { libRef: number, description: about, parts: 1, bags: s.bags }, footprint: def, pins: pads.map((n) => ({ number: n, name: n, type: 'passive' })),
    datasheet: { url: sourceLink(o.source), title: o.source.slice(0, 400), sha256: '', pages: 0, pinPages: [], packagePages: [] }, app, by: STARTER_PUBLISHER, at,
  });
  const key = partKey(number);
  return { footprint: def.name, number, key, part, entry: { key, mpn: number, status: 'unverified', by: STARTER_BY, name: STARTER_PUBLISHER, published: at.toISOString(), revision: 1, licence: LIBRARY_LICENCE, app } };
}

/** Every footprint of the starter library as a part of the parts library, as Konium Designer publishes it. */
export function starterParts(app: string, at: Date): StarterPart[] {
  return [
    ...STARTER_PACKAGES.map((p) => asPart(kindFootprint(p), { device: `${p.name} ${p.kind === 'aluminium' ? 'aluminium electrolytic capacitor' : p.kind === 'tantalum' ? 'tantalum capacitor' : `chip ${p.kind}`}`, source: p.source, maker: !!p.can }, app, at)),
    ...ALL_PACKAGES.map((p) => asPart(packageFootprint(p), { device: p.name, source: p.source, maker: !p.spec }, app, at)),
  ];
}
