/**
 * The starter library's footprints (R22), made from its table of packages: each a library footprint
 * with its pads, silkscreen, courtyard and 3D body, by the IPC-7351B generator, or from the maker's
 * own lands where IPC-7351B has no family for the package.
 */
import { ipcFootprint, ipcRecords, outlineFor, type IpcFootprint, type IpcSpec } from '../ipcFootprint';
import { canPieces } from '../packageBody';
import type { FootprintDef } from '../../formats/altium/pcblib';
import { STARTER_PACKAGES, footprintName, starterSpec, twoLands, type SharedPackage, type StarterPackage } from './packages';
import { ALL_PACKAGES } from './catalogue';

const mils = (mm: number): string => `${(mm / 0.0254).toFixed(2)}mil`;

/** A shared package's land pattern: worked out from its dimensions, or the two lands its maker gives. */
export function sharedFootprint(p: SharedPackage): { fp: IpcFootprint; spec: Pick<IpcSpec, 'silk' | 'courtyardLine'> & Partial<IpcSpec> } {
  if (p.spec) return { fp: ipcFootprint(p.spec), spec: p.spec };
  const l = p.layout!, o = outlineFor(l.pads, l.body, l.excess, 0.12);
  return {
    fp: { name: p.name.replace(/[^A-Za-z0-9]/g, ''), description: `${p.name}: the lands its maker recommends`, pads: l.pads, body: l.body, courtyard: o.courtyard, silk: l.silk ?? o.silk, pin1: o.pin1, height: l.height,
      ...(l.body3d ? { pieces: l.body3d } : {}), ...(l.silk && !l.silk.length && l.body3d && !l.body3d.length ? { noMark: true } : {}) },
    spec: { silk: 0.12, courtyardLine: 0.05, ...(l.family ? { family: l.family } : {}), ...l.pieces },
  };
}

const def = (fp: IpcFootprint, spec: Pick<IpcSpec, 'silk' | 'courtyardLine'> & Partial<IpcSpec>, name: string, description: string): FootprintDef =>
  ({ name, description: description.slice(0, 250), height: mils(fp.height), records: ipcRecords(fp, spec) });

/** An aluminium can's footprint: the lands its maker recommends, pad 1 the positive, and the can on its base. */
function canFootprint(p: StarterPackage): FootprintDef {
  const c = p.can!, base = (p.length.min + p.length.max) / 2, pads = twoLands(c.lands), body = { w: base, h: base };
  const o = outlineFor(pads, body, 0.25, 0.12);
  const fp: IpcFootprint = {
    name: footprintName(p), description: '', pads, body, courtyard: o.courtyard, silk: o.silk, pin1: o.pin1, height: p.height,
    pieces: canPieces({ diameter: c.diameter, base, height: p.height, over: c.over, lead: c.lead, gap: c.lands.gap }),
  };
  return def(fp, { silk: 0.12, courtyardLine: 0.05 }, fp.name, `Aluminium electrolytic capacitor, a ${c.diameter} mm can on a ${base} mm base, ${p.height} mm high; pad 1 the positive; the lands its maker recommends. Dimensions: ${p.source}. Lands: ${c.landsSource}`);
}
/** A chip, tantalum or can package's footprint: under IPC-7351B's name for it where its lands are IPC-7351B's. */
export function kindFootprint(p: StarterPackage): FootprintDef {
  if (p.can) return canFootprint(p);
  const spec = starterSpec(p), fp = ipcFootprint(spec);
  const what = p.kind === 'resistor' ? 'Chip resistor' : p.kind === 'capacitor' ? 'Ceramic chip capacitor' : p.kind === 'inductor' ? 'Multilayer chip inductor' : 'Moulded tantalum capacitor';
  return def(fp, spec, fp.name, `${what} ${p.name} (${p.metric} metric), ${p.height} mm high; lands by IPC-7351B, nominal. Dimensions: ${p.source}`);
}

/** A shared package's footprint, under the package's own name. */
export function packageFootprint(p: SharedPackage): FootprintDef {
  const { fp, spec } = sharedFootprint(p);
  const how = p.spec ? 'lands by IPC-7351B, nominal' : p.note ?? 'the lands its maker recommends';
  const also = p.also.filter((n) => !/^\d+x\d+$/.test(n));
  return def(fp, spec, p.name, `${p.name}${also.length ? ` (${also.join(', ')})` : ''}, ${p.pins} ${p.pins === 1 ? 'pin' : 'pins'}${p.polarised && !/pad 1/.test(how) ? `, pad 1 ${p.first ?? 'the cathode'}` : ''}; ${how}. Dimensions: ${p.source}`);
}

/** Every footprint of the starter library. */
export const starterFootprints = (): FootprintDef[] => [...STARTER_PACKAGES.map(kindFootprint), ...ALL_PACKAGES.map(packageFootprint)];
