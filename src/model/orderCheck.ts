/**
 * Ready to Order (26.273): everything that decides whether a design can be sent to a board house
 * today, in one list, ending in go or no-go. Nothing here is a new check: the compiler, the
 * comparison with the schematic, the design rule check, the house's profile, the bill, the
 * suppliers' stock, the rotations and the files have each had a window of their own; what is new
 * is that all of them are run on the design as it stands, with their answers side by side.
 *
 * A row is `pass`, `look` (somebody should look at it: the design can be ordered as it is) or
 * `stop` (ordered as it is, the board or its assembly comes back wrong, or the house refuses it).
 * A row to look at can be ticked as looked at; one that stops cannot.
 *
 * Pure: the program (app/orderRun.ts) and the command-line tool gather what it goes by.
 */
import type { Vec2 } from '../core/geom';
import { UNITS_PER_MM } from '../core/units';
import { count, noun } from '../core/words';
import { jlcPart, lineChoices, type BomLine } from './activeBom';
import type { CompiledProject, ObjRef } from './compile';
import type { DrcReport, DrcViolation } from './drc';
import { FAB_PROFILES, type FabProfile } from './fabProfiles';
import { FAB_HOUSES } from './fabSets';
import type { FilesRead } from './orderFiles';
import type { PcbEcoItem } from './pcbEco';
import type { PcbDocument } from './pcb';
import type { FootprintTurn, ZeroId } from './partRotations';
import { SUPPLIER_NAMES, supplierIdOf, type SupplierId } from './suppliers';

export type OrderState = 'pass' | 'look' | 'stop';
/** One thing found, and where it can be shown. */
export interface OrderFinding { message: string; refs?: ObjRef[]; violation?: DrcViolation; parts?: string[]; at?: Vec2 }
export type OrderRowId = 'schematic' | 'match' | 'routed' | 'rules' | 'house' | 'parts' | 'stock' | 'rotations' | 'files';
export interface OrderRow { id: OrderRowId; title: string; state: OrderState; says: string; findings: OrderFinding[] }

/** What is ordered: the house, the limits it is held to ('' for none), bare boards or assembled ones, how many, and the variant. */
export interface OrderSetup { house: string; profile: string; assembly: boolean; boards: number; variant: string }
export const BOARDS_MOST = 1_000_000;

/** What a supplier said of one part number. */
export interface StockAnswer { found: boolean; stock?: number; lifecycle?: string; library?: string; error?: string }
/** The question for a line: who is asked, and by which number; null when there is nothing to ask by. */
export interface StockQuestion { at: SupplierId | 'jlc'; spn: string; mpn: string }
export const stockKey = (q: StockQuestion): string => `${q.at}:${q.spn.toLowerCase()}`;
export function stockQuestion(house: string, l: BomLine): StockQuestion | null {
  const lcsc = jlcPart(l);
  if (house === 'jlcpcb') return lcsc ? { at: 'jlc', spn: lcsc, mpn: '' } : null;
  for (const c of lineChoices(l)) {
    if (/lcsc|jlc/i.test(c.supplier) && /^C\d+$/i.test(c.spn)) return { at: 'jlc', spn: c.spn.toUpperCase(), mpn: c.mpn };
    const id = supplierIdOf(c.supplier);
    if (id && c.spn) return { at: id, spn: c.spn, mpn: c.mpn };
  }
  return null;
}
/** What is to be asked, each number once. */
export function stockQuestions(house: string, lines: BomLine[]): StockQuestion[] {
  const all = new Map<string, StockQuestion>();
  for (const l of lines) { const q = stockQuestion(house, l); if (q) all.set(stockKey(q), q); }
  return [...all.values()];
}

/** The profile a house's service is by the board's copper layers; for another house, the one chosen. */
export function profileFor(house: string, doc: PcbDocument, chosen = ''): FabProfile | null {
  const layers = doc.board.copperStack.length;
  if (house === 'jlcpcb') return FAB_PROFILES.find((p) => p.id === (layers <= 2 ? 'jlcpcb-2' : 'jlcpcb-4')) ?? null;
  if (house === 'pcbway') return FAB_PROFILES.find((p) => p.id === 'pcbway') ?? null;
  return FAB_PROFILES.find((p) => p.id === chosen) ?? null;
}
/** How many copper layers a profile's figures are published for. */
export const PROFILE_LAYERS: Record<string, number> = { 'jlcpcb-2': 2, 'jlcpcb-4': 6, pcbway: 6, 'oshpark-2': 2, 'oshpark-4': 4, 'oshpark-6': 6, 'aisler-hasl': 2, 'aisler-enig': 4 };

export interface OrderIn {
  setup: OrderSetup;
  doc: PcbDocument;
  /** The project's schematics compiled; null when the board stands alone. */
  compiled: CompiledProject | null;
  /** What bringing the board up to the schematic would change; null when there is no schematic. */
  plan: PcbEcoItem[] | null;
  drc: DrcReport;
  profile: FabProfile | null;
  fit: DrcReport | null;
  /** The bill's lines: the parts that are fitted. */
  lines: BomLine[];
  /** The suppliers' answers; null before they were asked. */
  stock: Map<string, StockAnswer> | null;
  /** How the parts are turned, and the zero the house counts from ('board': as they stand on the board). */
  turns: FootprintTurn[];
  zero: ZeroId;
  read: FilesRead;
}

const some = (list: string[], most = 6): string => `${list.slice(0, most).join(', ')}${list.length > most ? ` and ${list.length - most} more` : ''}`;
const nameOf = (l: BomLine): string => some(l.designators, 4);
const RISKY = /obsolete|end of life|\beol\b|nrnd|not recommended|not for new|last time buy|discontinued/i;

/** Changes that make the board another circuit than the schematic; the rest (a comment, a class, a room) only say it is not up to date. */
const CIRCUIT = new Set<PcbEcoItem['kind']>(['addComponent', 'addBlock', 'addNet', 'addPin', 'removePin', 'changeDesignator', 'changeFootprint', 'removeComponent']);

/** Rules about the silkscreen alone: broken, the board works and the house trims the ink, so they are to be looked at. */
const INK = new Set(['SilkToSolderMaskClearance', 'SilkToSilkClearance', 'SilkToBoardRegionClearance']);

export function orderRows(x: OrderIn): OrderRow[] {
  const rows: OrderRow[] = [], house = FAB_HOUSES.find((h) => h.id === x.setup.house)?.label ?? 'the house', theHouse = x.setup.house === 'generic' ? 'the house' : house;
  const row = (id: OrderRowId, title: string, state: OrderState, says: string, findings: OrderFinding[] = []) => { rows.push({ id, title, state, says, findings }); };

  // The schematic
  if (!x.compiled) row('schematic', 'Schematic', 'look', 'There is no schematic to check the board against: the board stands alone.');
  else {
    const bad = x.compiled.messages.filter((m) => m.level === 'error'), warn = x.compiled.messages.filter((m) => m.level === 'warn');
    row('schematic', 'Schematic', bad.length ? 'stop' : warn.length ? 'look' : 'pass',
      bad.length ? `${count(bad.length, 'error')}${warn.length ? ` and ${count(warn.length, 'warning')}` : ''}.` : warn.length ? `No errors, ${count(warn.length, 'warning')}.` : 'Compiled with no errors and no warnings.',
      [...bad, ...warn].map((m) => ({ message: `${m.sheet}: ${m.message}`, refs: m.refs })));
  }
  // The board against the schematic
  if (x.compiled) {
    const plan = x.plan ?? [], real = plan.filter((i) => CIRCUIT.has(i.kind)), rest = plan.filter((i) => !CIRCUIT.has(i.kind));
    row('match', 'Board and schematic', real.length ? 'stop' : rest.length ? 'look' : 'pass',
      real.length ? `The board is not the schematic's: ${count(real.length, 'difference')} in its parts and connections.` : rest.length ? `The same parts and connections; ${count(rest.length, 'smaller difference')}.` : 'The same parts and the same connections.',
      [...real, ...rest].map((i) => ({ message: `${i.group}: ${i.object}`, parts: 'designator' in i ? [i.designator] : undefined })));
  }
  // Routed, and by the rules
  const open = x.drc.violations.filter((v) => v.kind === 'UnRoutedNet'), other = x.drc.violations.filter((v) => v.kind !== 'UnRoutedNet');
  row('routed', 'Routing', open.length ? 'stop' : 'pass', open.length ? `${count(open.length, 'net')} not routed to the end.` : 'Every net is routed to the end.', open.map((v) => ({ message: v.message, violation: v, at: v.at })));
  const waived = x.drc.waived?.length ?? 0;
  const ink = other.filter((v) => INK.has(v.kind)).length;
  row('rules', 'Design rules', other.length > ink ? 'stop' : ink || waived || x.drc.notes.length ? 'look' : 'pass',
    other.length ? `${count(other.length, 'violation')}${ink === other.length ? ` of the silkscreen's rules and of no other` : ''}${waived ? `, and ${waived} waived` : ''}.` : waived ? `No violations but the ${waived} waived.` : x.drc.notes.length ? 'No violations; not everything could be checked.' : 'No violations of the board\'s own rules.',
    [...other.map((v) => ({ message: v.message, violation: v, at: v.at })), ...(x.drc.waived ?? []).map(({ v }) => ({ message: `Waived: ${v.message}`, violation: v, at: v.at })), ...x.drc.notes.map((message) => ({ message }))]);
  // What the house can make
  const layers = x.doc.board.copperStack.length;
  if (!x.profile || !x.fit) row('house', 'What the house makes', 'look', 'No house\'s limits are chosen: the board is held to its own rules alone.');
  else {
    const v = x.fit.violations, most = PROFILE_LAYERS[x.profile.id], over = most !== undefined && layers > most;
    const inked = v.filter((q) => INK.has(q.kind)).length;
    row('house', `What ${theHouse} makes`, v.length > inked ? 'stop' : inked || over ? 'look' : 'pass',
      `${v.length ? `${count(v.length, 'place')}${inked === v.length ? ' of the silkscreen' : ''} beyond` : 'Within'} the published limits of ${x.profile.name}'s service for ${x.profile.service} (read ${x.profile.read}).${over ? ` The board has ${layers} copper layers and those figures go up to ${most}.` : ''}`,
      v.map((q) => ({ message: q.message, violation: q, at: q.at })));
  }
  if (x.setup.assembly) {
    // Each part can be bought by a number
    const by = x.setup.house === 'jlcpcb' ? 'an LCSC part number' : 'a part number', none = x.lines.filter((l) => (x.setup.house === 'jlcpcb' ? !jlcPart(l) : !lineChoices(l).length));
    const odd = x.lines.filter((l) => new Set(l.parts.map((p) => p.Footprint ?? '')).size > 1);
    if (!x.lines.length) row('parts', 'Bill of materials', 'stop', 'There are no parts to assemble: the bill of materials comes from the schematic.');
    else row('parts', 'Bill of materials', none.length || odd.length ? 'look' : 'pass',
      none.length ? `${count(none.length, 'line')} of ${x.lines.length} without ${by}: ${none.every((l) => lineChoices(l).some((c) => c.mpn)) ? `each has its maker's, by which it is found on ${theHouse}'s page` : `${theHouse} will ask for ${none.length === 1 ? 'it' : 'them'} or choose by value`}.` : odd.length ? `${count(odd.length, 'line')} with parts of different footprints.` : `${count(x.lines.length, 'line')}, each with ${by}.`,
      [...none.map((l) => ({ message: `${nameOf(l)}: ${l.parts[0]?.Comment || 'no comment'}, ${l.parts[0]?.Footprint || 'no footprint'}`, parts: l.designators })), ...odd.map((l) => ({ message: `${nameOf(l)}: ${[...new Set(l.parts.map((p) => p.Footprint ?? ''))].join(' and ')}`, parts: l.designators }))]);
    if (x.lines.length) rows.push(stockRow(x));
    // How the parts are turned
    const ask = x.turns.filter((t) => t.ask.length), turned = x.turns.filter((t) => t.turn).reduce((n, t) => n + t.designators.length, 0), asked = ask.reduce((n, t) => n + t.ask.length, 0);
    row('rotations', 'Placement', ask.length ? 'look' : 'pass',
      x.zero === 'board' ? 'Rotations are given as the board has them.' : ask.length ? `${count(asked, 'part')} whose turn could not be worked out: look at ${asked === 1 ? 'it' : 'them'} in ${theHouse}'s placement preview.` : `Every part's turn is known${turned ? `: ${count(turned, 'part')} turned from as ${turned === 1 ? 'it is' : 'they are'} drawn` : ''}.`,
      ask.map((t) => ({ message: `${t.footprint}: ${some(t.ask)}`, parts: t.ask })));
  }
  // The files
  const r = x.read;
  row('files', 'Files', r.faults.length ? 'stop' : 'pass',
    r.faults.length ? `Written and read back, and ${count(r.faults.length, 'thing')} ${noun(r.faults.length, 'is', 'are')} not as on the board.`
      : `Written and read back: ${count(r.layers, 'layer')} and ${count(r.drills, 'drill file')}, with ${r.holes === 1 ? 'the one hole' : `all ${r.holes} holes`} and the copper of ${r.pads === 1 ? 'the one pad' : `all ${r.pads} pads`} where the board has them.`,
    r.faults.map((message) => ({ message })));
  return rows;
}

function stockRow(x: OrderIn): OrderRow {
  const title = 'Stock', asks = x.lines.map((l) => ({ l, q: stockQuestion(x.setup.house, l) })), can = asks.filter((a) => a.q);
  if (!can.length) return { id: 'stock', title, state: 'look', says: 'No line has a supplier\'s number to ask by.', findings: [] };
  if (!x.stock) return { id: 'stock', title, state: 'look', says: `Not asked yet: ${count(stockQuestions(x.setup.house, x.lines).length, 'part number')} to ask for.`, findings: [] };
  // (one number on several lines is bought together)
  const need = new Map<string, { q: StockQuestion; lines: BomLine[]; units: number }>();
  for (const { l, q } of can) { const k = stockKey(q!), n = need.get(k) ?? { q: q!, lines: [], units: 0 }; n.lines.push(l); n.units += l.designators.length * x.setup.boards; need.set(k, n); }
  const stop: OrderFinding[] = [], look: OrderFinding[] = [];
  let enough = 0, basic = 0;
  for (const [k, n] of need) {
    const a = x.stock.get(k), who = n.q.at === 'jlc' ? 'JLCPCB\'s list' : SUPPLIER_NAMES[n.q.at], parts = n.lines.flatMap((l) => l.designators), name = some(parts, 4);
    if (!a || a.error) { look.push({ message: `${name}: ${n.q.spn} not asked${a?.error ? ` (${a.error})` : ''}`, parts }); continue; }
    if (!a.found) { stop.push({ message: `${name}: ${n.q.spn} is not in ${who}`, parts }); continue; }
    if (a.library && a.library !== 'Extended') basic++;
    if (a.stock === undefined) { look.push({ message: `${name}: ${who} does not say how many it has of ${n.q.spn}`, parts }); continue; }
    if (a.stock < n.units) { stop.push({ message: `${name}: ${a.stock} of ${n.q.spn} in stock, ${n.units} needed`, parts }); continue; }
    enough++;
    if (a.lifecycle && RISKY.test(a.lifecycle)) look.push({ message: `${name}: ${n.q.mpn || n.q.spn} is ${a.lifecycle}`, parts });
    else if (a.stock < n.units * 2) look.push({ message: `${name}: ${a.stock} of ${n.q.spn} in stock, ${n.units} needed: little to spare`, parts });
  }
  const left = asks.length - can.length, kinds = x.setup.house === 'jlcpcb' && basic ? ` ${basic} of ${need.size} are Basic or Preferred parts there.` : '';
  return { id: 'stock', title, state: stop.length ? 'stop' : look.length || left ? 'look' : 'pass',
    says: `${stop.length ? `${count(stop.length, 'part')} short for ${count(x.setup.boards, 'board')}` : `Enough of ${enough === need.size ? need.size === 1 ? 'the one part asked for' : `all ${enough} parts` : `${enough} of ${need.size} parts`} for ${count(x.setup.boards, 'board')}`}${left ? `; ${count(left, 'line')} without a number to ask by` : ''}.${kinds}`,
    findings: [...stop, ...look] };
}

/** The end of it: go, go once what is left has been looked at, or not yet. */
export function orderVerdict(rows: OrderRow[], looked: ReadonlySet<string>): { go: boolean; stops: number; looks: number; says: string } {
  const stops = rows.filter((r) => r.state === 'stop').length, looks = rows.filter((r) => r.state === 'look' && !looked.has(r.id)).length;
  const says = stops ? `Not ready: ${count(stops, 'thing')} to put right first${looks ? ` and ${count(looks, 'thing')} to look at` : ''}`
    : looks ? `Nothing in the way: ${count(looks, 'thing')} to look at before you order` : 'Ready to order';
  return { go: !stops && !looks, stops, looks, says };
}

/** The board's size in millimetres, for the report and the order form. */
export function boardSize(doc: PcbDocument): { w: number; h: number } | null {
  const o = doc.board.outline;
  if (o.length < 3) return null;
  const xs = o.map((p) => p.x), ys = o.map((p) => p.y);
  return { w: (Math.max(...xs) - Math.min(...xs)) / UNITS_PER_MM, h: (Math.max(...ys) - Math.min(...ys)) / UNITS_PER_MM };
}
