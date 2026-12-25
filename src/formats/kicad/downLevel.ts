/**
 * KiCad's files for an older KiCad. The writers write KiCad 8's files, which KiCad 8 and later
 * open; an older KiCad refuses a file whose version is newer than its own. For KiCad 7 and KiCad 6
 * each file's text is read back as lists and written again in the older version's words: the
 * version it knows, identifiers and flags spelt its way (tstamp for uuid, a bare hide and locked,
 * a footprint's reference and value as texts), and what it has no word for left out or drawn
 * with what it has (KiCad 6: line widths for strokes, texts for text boxes, polylines for a
 * sheet's shapes, field numbers, and the instances of symbols and sheets listed in the root
 * sheet). What was left out is counted, one line a kind.
 *
 * The forms are the ones KiCad 6.0 and 7.0 read; every file kind is opened with KiCad 7 itself
 * when it is installed (tests/kicadOpen229.test.ts).
 */
import { Bare, writeSexpr } from './sexpr';

export type KicadOlder = 7 | 6;
/** The oldest KiCad that must open the files. */
export type KicadTarget = 8 | KicadOlder;
export type KicadKind = 'pcb' | 'fp' | 'sch' | 'sym';
/** The file versions of each KiCad release written. */
export const KICAD_FILE_VERSIONS: Record<KicadTarget, Record<'pcb' | 'sch' | 'sym', number>> = {
  8: { pcb: 20240108, sch: 20231120, sym: 20231120 },
  7: { pcb: 20221018, sch: 20230121, sym: 20220914 },
  6: { pcb: 20211014, sch: 20211123, sym: 20211014 },
};

type N = { k: string; items: (N | Bare)[] };
type Item = N | Bare;
const isN = (x: Item | undefined): x is N => x !== undefined && !(x instanceof Bare);
const tok = (x: Item | undefined): string | undefined => (x instanceof Bare ? x.s : undefined);
const B = (s: string) => new Bare(s);
const node = (k: string, ...items: Item[]): N => ({ k, items });
const q = (s: string) => B(`"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`);
/** A token's text without its quotes. */
const unq = (s: string | undefined): string => (s === undefined ? '' : s.startsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c)) : s);
const child = (n: N, k: string): N | undefined => n.items.find((x): x is N => isN(x) && x.k === k);
const children = (n: N, k: string): N[] => n.items.filter((x): x is N => isN(x) && x.k === k);
const numAt = (n: N | undefined, i: number): number => Number(tok(n?.items[i]) ?? 0) || 0;
/** (flag yes), (flag) and (flag true) are set; (flag no) is not. */
const on = (n: N): boolean => { const v = tok(n.items[0]); return v === undefined || (v !== 'no' && v !== 'false'); };
const r4 = (v: number): Bare => { const r = Math.round(v * 1e4) / 1e4; return B(String(Object.is(r, -0) ? 0 : r)); };

/** A file's text as lists; every atom kept as it is written (a string with its quotes). */
export function readLists(text: string): N {
  const top: N = { k: '', items: [] };
  const stack: N[] = [top];
  const n = text.length;
  const ws = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
  let i = 0;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (ws(c)) { i++; continue; }
    if (c === 40) {
      let j = i + 1;
      while (j < n) { const d = text.charCodeAt(j); if (ws(d) || d === 40 || d === 41) break; j++; }
      const made: N = { k: text.slice(i + 1, j), items: [] };
      stack[stack.length - 1]!.items.push(made);
      stack.push(made);
      i = j;
    } else if (c === 41) { if (stack.length > 1) stack.pop(); i++; } else if (c === 34) {
      let j = i + 1;
      while (j < n && text.charCodeAt(j) !== 34) j += text.charCodeAt(j) === 92 ? 2 : 1;
      stack[stack.length - 1]!.items.push(B(text.slice(i, j + 1)));
      i = j + 1;
    } else {
      let j = i;
      while (j < n) { const d = text.charCodeAt(j); if (ws(d) || d === 40 || d === 41) break; j++; }
      stack[stack.length - 1]!.items.push(B(text.slice(i, j)));
      i = j;
    }
  }
  return (top.items.find(isN) as N | undefined) ?? top;
}

/** What a rewrite left out, counted by kind. */
export class Left {
  private m = new Map<string, number>();
  add(what: string): void { this.m.set(what, (this.m.get(what) ?? 0) + 1); }
  lines(): string[] { return [...this.m].map(([k, v]) => (v > 1 ? `${k} (${v})` : k)); }
}

interface Ctx { t: KicadTarget; kind: KicadKind; left: Left; path: string[]; sch?: SchInstances }

/* ── boards and footprints ── */

/** Words KiCad 9 and 10 added (kept from a file of theirs): KiCad 8's board reader refuses them, so they are left out for every target. */
const PCB_AFTER_8 = new Set(['embedded_fonts', 'embedded_files', 'component_classes', 'tenting', 'covering', 'plugging', 'capping', 'padstack', 'backdrill', 'tertiary_drill',
  'front_post_machining', 'back_post_machining', 'duplicate_pad_numbers_are_jumpers', 'jumper_pad_groups', 'arrow_direction', 'barcode', 'point']);
/** Words KiCad 8 added: left out for KiCad 7 and 6. */
const PCB_AFTER_7 = new Set(['generator_version', 'legacy_teardrops', 'teardrops']);
const PCB_SHAPES = new Set(['gr_line', 'gr_arc', 'gr_poly', 'gr_rect', 'gr_circle', 'gr_curve', 'fp_line', 'fp_arc', 'fp_poly', 'fp_rect', 'fp_circle', 'fp_curve']);
const ATTR_6 = new Set(['through_hole', 'smd', 'virtual', 'board_only', 'exclude_from_pos_files', 'exclude_from_bom']);
const PCB_NOT_IN_6 = new Set(['allow_soldermask_bridges_in_footprints', 'net_tie_pad_groups', 'private_layers', 'zone_layer_connections', 'thermal_bridge_angle', 'render_cache', 'face', 'line_spacing', 'href']);

function pcbChild(n: N, p: N, c: Ctx): Item[] {
  const k = n.k, pk = p.k, six = c.t === 6, old = c.t <= 7;
  if (PCB_AFTER_8.has(k)) { if (k === 'padstack') c.left.add('Pads and vias shaped layer by layer written with their top layer\'s shape (KiCad 9 was the first to keep the others)'); return []; }
  // Words common enough to need their place checked
  if (k === 'table') { c.left.add('Tables left out (KiCad 9 was the first to keep them)'); return []; }
  if ((k === 'placement' && pk === 'zone') || (k === 'filling' && pk === 'via') || (k === 'lib_id' && pk === 'group') || (k === 'units' && pk === 'footprint')) return [];
  // KiCad 9 spells a dimension's flags (keep_text_aligned yes); KiCad 8 and older take the bare word
  if ((k === 'keep_text_aligned' && pk === 'style') || (k === 'suppress_zeroes' && pk === 'format')) return on(n) ? [B(k)] : [];
  if (k === 'fill' && PCB_SHAPES.has(pk)) { const v = tok(n.items[0]); return [node('fill', B(v === 'yes' || v === 'solid' ? 'solid' : 'none'))]; }
  if (!old) return [n];
  if (PCB_AFTER_7.has(k)) return [];
  if (six && PCB_NOT_IN_6.has(k)) return [];
  switch (k) {
    case 'uuid': return [node(pk === 'group' || pk === 'generated' ? 'id' : 'tstamp', ...n.items)];
    case 'hide': return on(n) ? [B('hide')] : [];
    case 'bold': case 'italic': return pk === 'font' ? (on(n) ? [B(k)] : []) : [n];
    case 'unlocked': return on(n) ? [B('unlocked')] : [];
    case 'locked': return on(n) ? [B('locked')] : [];
    case 'remove_unused_layers': case 'keep_end_layers': return on(n) ? [node(k)] : [];
    case 'free': return on(n) ? [node(k)] : [];
    case 'generated': c.left.add('Generated objects (length tunings as KiCad 8 keeps them) left as their plain tracks'); return [];
    case 'net':
      if (PCB_SHAPES.has(pk)) { c.left.add('Nets of copper drawings left out (KiCad 8 was the first to keep them)'); return []; }
      return [n];
    case 'sheetname': case 'sheetfile': return tok(n.items[0]) && unq(tok(n.items[0])) ? [node('property', q(k === 'sheetname' ? 'Sheetname' : 'Sheetfile'), n.items[0]!)] : [];
    case 'attr':
      // (KiCad 6 knows six words here and refuses any other; KiCad 7 all but KiCad 8's dnp)
      if (pk === 'footprint') return [{ k, items: n.items.filter((x) => { const s = tok(x) ?? ''; return six ? ATTR_6.has(s) : s !== 'dnp'; }) }].filter((a) => a.items.length > 0);
      if (pk === 'zone' && six) return [];
      return [n];
    case 'stroke':
      if (six && (PCB_SHAPES.has(pk) || pk === 'gr_text_box' || pk === 'fp_text_box')) return [node('width', child(n, 'width')?.items[0] ?? B('0'))];
      return [n];
    case 'layer':
      if (six && n.items.some((x) => tok(x) === 'knockout')) return [{ k, items: n.items.filter((x) => tok(x) !== 'knockout') }];
      return [n];
    case 'thermal_bridge_width': return six && (pk === 'pad' || pk === 'footprint') ? [node('thermal_width', ...n.items)] : [n];
    case 'image': if (six) { c.left.add('Pictures on the board left out (KiCad 7 was the first to keep them)'); return []; } return [n];
    case 'color': return six && pk === 'font' ? [] : [n];
    case 'dimension':
      if (six && tok(child(n, 'type')?.items[0]) === 'radial') { c.left.add('Radial dimensions left out (KiCad 7 was the first to keep them)'); return []; }
      return [n];
    case 'gr_text_box': case 'fp_text_box': return six ? [textFromBox(n, k === 'fp_text_box', c)] : [n];
    case 'property': return pk === 'footprint' ? footprintField(n, c) : [n];
    default: return [n];
  }
}

/** A footprint's field as KiCad 7 and 6 keep it: the reference and value as texts, another as a name and a value. */
function footprintField(n: N, _c: Ctx): Item[] {
  const name = unq(tok(n.items[0])), value = n.items[1] ?? q('');
  const lists = n.items.slice(2).filter(isN);
  if (!lists.length) return unq(tok(value)) === '' ? [] : [n];
  if (name !== 'Reference' && name !== 'Value') return name === 'Footprint' || unq(tok(value)) === '' ? [] : [node('property', n.items[0]!, value)];
  const at = child(n, 'at') ?? node('at', B('0'), B('0'));
  const flags = n.items.slice(2).map(tok);
  const out = node('fp_text', B(name === 'Reference' ? 'reference' : 'value'), value, { k: 'at', items: [...at.items, ...(flags.includes('unlocked') ? [B('unlocked')] : [])] });
  if (flags.includes('locked')) out.items.splice(1, 0, B('locked'));
  const layer = child(n, 'layer'); if (layer) out.items.push(layer);
  if (flags.includes('hide')) out.items.push(B('hide'));
  const fx = child(n, 'effects'); if (fx) out.items.push(fx);
  const id = child(n, 'tstamp'); if (id) out.items.push(id);
  return [out];
}

/** A text box as a text at its first corner (KiCad 6 has no text boxes). */
function textFromBox(n: N, inFootprint: boolean, c: Ctx): N {
  c.left.add('Text boxes written as plain texts (KiCad 7 was the first to keep boxes)');
  const s = child(n, 'start'), pts = child(n, 'pts'), first = pts ? children(pts, 'xy')[0] : undefined;
  const x = s ? numAt(s, 0) : numAt(first, 0), y = s ? numAt(s, 1) : numAt(first, 1);
  const text = n.items.find((i) => !isN(i) && tok(i) !== 'locked') ?? q('');
  const out = inFootprint ? node('fp_text', B('user'), text) : node('gr_text', text);
  out.items.push(node('at', r4(x), r4(y), ...(child(n, 'angle') ? [child(n, 'angle')!.items[0]!] : [])));
  for (const k of ['layer', 'effects', 'tstamp']) { const v = child(n, k); if (v) out.items.push(v); }
  return out;
}

/** After its items are rewritten: flags moved to where the older reader takes them. */
function pcbAfter(n: N, c: Ctx): void {
  const k = n.k;
  if (k === 'kicad_pcb' || (k === 'footprint' && c.path.length === 0)) setVersion(n, KICAD_FILE_VERSIONS[c.t].pcb);
  if (c.t > 7) return;
  // A bare "unlocked" belongs inside (at …)
  if (k === 'fp_text') {
    const i = n.items.findIndex((x) => tok(x) === 'unlocked');
    if (i >= 0) { n.items.splice(i, 1); const at = child(n, 'at'); if (at && !at.items.some((x) => tok(x) === 'unlocked')) at.items.push(B('unlocked')); }
  }
  // A bare "locked": after a footprint's name and a pad's shape, after a footprint text's kind, first for everything else
  const li = n.items.findIndex((x) => tok(x) === 'locked');
  // (KiCad 6 has no locked board text)
  if (li >= 0 && k === 'gr_text' && c.t === 6) n.items.splice(li, 1);
  else if (li >= 0 && k !== 'attr' && k !== 'layers') {
    const want = k === 'footprint' || k === 'fp_text' || k === 'group' ? 1 : k === 'pad' ? 3 : 0;
    if (li !== want) { n.items.splice(li, 1); n.items.splice(Math.min(want, n.items.length), 0, B('locked')); }
  }
  if (k === 'group') {
    // name, then (id …), then (members …) and nothing else
    const id = child(n, 'id'), m = child(n, 'members');
    n.items = [...n.items.filter((x) => !isN(x)), ...(id ? [id] : []), ...(m ? [m] : [])];
  }
}

function setVersion(n: N, v: number): void {
  const ver = child(n, 'version');
  if (ver) ver.items = [B(String(v))];
}

/* ── schematics and symbol libraries ── */

/** Words KiCad 9 and 10 added: KiCad 8's schematic reader refuses them. */
const SCH_AFTER_8 = new Set(['embedded_fonts', 'embedded_files', 'rule_area', 'table', 'body_styles', 'jumper_pin_groups', 'duplicate_pin_numbers_are_jumpers', 'in_pos_files']);
/** Words KiCad 8 added. */
const SCH_AFTER_7 = new Set(['generator_version', 'exclude_from_sim', 'margins']);
const SCH_NOT_IN_6 = new Set(['dnp', 'face', 'line_spacing', 'href', 'show_name', 'do_not_autoplace', 'netclass_flag']);

/** The instances of symbols and sheets, gathered from every sheet for KiCad 6's root sheet. */
interface Placed { o: N; paths: N[] }
export interface SchInstances { symbols: Placed[]; sheets: Placed[] }
/** A KiCad 7 path (/root/sheet…) as KiCad 6 has it (/sheet…), with the object's own identifier added. */
const path6 = (p: string, own: string): string => `${p.replace(/^\/[^/]*/, '')}/${own}`;

function schChild(n: N, p: N, c: Ctx): Item[] {
  const k = n.k, pk = p.k, six = c.t === 6, old = c.t <= 7;
  if (SCH_AFTER_8.has(k)) { if (k === 'table' || k === 'rule_area') c.left.add(k === 'table' ? 'Tables left out (KiCad 9 was the first to keep them)' : 'Rule areas left out (KiCad 9 was the first to keep them)'); return []; }
  // KiCad 9's flags as KiCad 8 and older take them
  if (k === 'show_name' || k === 'do_not_autoplace') return on(n) ? [node(k)] : [];
  if (k === 'hide' && (pk === 'pin' || pk === 'pin_numbers' || pk === 'pin_names' || pk === 'property')) return on(n) ? [B('hide')] : [];
  // KiCad 10: (power global) for a power symbol, (body_style 2) for its alternate drawing
  if (k === 'power' && n.items.length) return [node('power')];
  if (k === 'body_style' && pk === 'symbol') return Number(tok(n.items[0])) > 1 ? [node('convert', n.items[0]!)] : [];
  // (a sheet symbol's simulation, BOM, board and fitted flags are KiCad 9's)
  if (pk === 'sheet' && (k === 'in_bom' || k === 'on_board' || k === 'dnp' || k === 'exclude_from_sim')) return [];
  if (!old) return [n];
  if (SCH_AFTER_7.has(k)) return [];
  if (six && SCH_NOT_IN_6.has(k)) { if (k === 'netclass_flag') c.left.add('Net class directives left out (KiCad 7 was the first to keep them)'); return []; }
  const inLib = c.path.includes('lib_symbols') || c.path[0] === 'kicad_symbol_lib';
  switch (k) {
    case 'hide': return on(n) ? [B('hide')] : [];
    case 'bold': case 'italic': return pk === 'font' ? (on(n) ? [B(k)] : []) : [n];
    case 'fields_autoplaced': return on(n) ? [node(k)] : [];
    case 'color': return six && pk === 'font' ? [] : six && pk === 'fill' && child(p, 'type') ? [] : [n];
    case 'type':
      if (six && pk === 'fill' && tok(n.items[0]) === 'color') return [node('type', B('background'))];
      if (six && pk === 'stroke' && tok(n.items[0]) === 'dash_dot_dot') return [node('type', B('dash_dot'))];
      return [n];
    case 'text_box':
      if (!six) return [n];
      c.left.add('Text boxes written as plain texts (KiCad 7 was the first to keep boxes)');
      return [node('text', n.items.find((x) => !isN(x)) ?? q(''), ...['at', 'effects', ...(inLib ? [] : ['uuid'])].map((x) => child(n, x)).filter(isN))];
    case 'rectangle': case 'circle': case 'arc': case 'bezier':
      if (six && pk === 'kicad_sch') { const pl = polylineOf(n); if (pl) return twoPointLines(pl); c.left.add('Drawings a sheet of KiCad 6 cannot hold left out'); return []; }
      return [n];
    case 'polyline': return six && pk === 'kicad_sch' ? twoPointLines(n) : [n];
    case 'instances':
      if (!six) return [n];
      if (pk === 'symbol' || pk === 'sheet') c.sch?.[pk === 'symbol' ? 'symbols' : 'sheets'].push({ o: p, paths: children(n, 'project').flatMap((x) => children(x, 'path')) });
      return [];
    case 'property':
      if (inLib && pk === 'symbol' && unq(tok(n.items[0])) === 'Description') return [{ k, items: [q('ki_description'), ...n.items.slice(1)] }];
      if (six && (pk === 'label' || pk === 'hierarchical_label')) return [];
      if (six && pk === 'global_label') return /^Intersheet/i.test(unq(tok(n.items[0]))) ? [{ k, items: [q('Intersheet References'), ...n.items.slice(1)] }] : [];
      if (six && pk === 'sheet') { const nm = unq(tok(n.items[0])); return [{ k, items: [nm === 'Sheetname' ? q('Sheet name') : nm === 'Sheetfile' ? q('Sheet file') : n.items[0]!, ...n.items.slice(1)] }]; }
      return [n];
    default: return [n];
  }
}

/** A sheet's rectangle, circle, arc or curve as a polyline (KiCad 6 draws only polylines on a sheet). */
function polylineOf(n: N): N | undefined {
  const pt = (m: N | undefined): [number, number] => [numAt(m, 0), numAt(m, 1)];
  let p: [number, number][] = [];
  if (n.k === 'rectangle') { const [x1, y1] = pt(child(n, 'start')), [x2, y2] = pt(child(n, 'end')); p = [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]; }
  if (n.k === 'circle') {
    const [cx, cy] = pt(child(n, 'center')), r = numAt(child(n, 'radius'), 0);
    for (let i = 0; i <= 36; i++) p.push([cx + r * Math.cos((i * Math.PI) / 18), cy + r * Math.sin((i * Math.PI) / 18)]);
  }
  if (n.k === 'arc') {
    const [ax, ay] = pt(child(n, 'start')), [bx, by] = pt(child(n, 'mid')), [ex, ey] = pt(child(n, 'end'));
    const d = 2 * (ax * (by - ey) + bx * (ey - ay) + ex * (ay - by));
    if (Math.abs(d) < 1e-9) p = [[ax, ay], [ex, ey]];
    else {
      const cx = ((ax * ax + ay * ay) * (by - ey) + (bx * bx + by * by) * (ey - ay) + (ex * ex + ey * ey) * (ay - by)) / d;
      const cy = ((ax * ax + ay * ay) * (ex - bx) + (bx * bx + by * by) * (ax - ex) + (ex * ex + ey * ey) * (bx - ax)) / d;
      const r = Math.hypot(ax - cx, ay - cy), a0 = Math.atan2(ay - cy, ax - cx), am = Math.atan2(by - cy, bx - cx), a1 = Math.atan2(ey - cy, ex - cx);
      const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const ccw = norm(am - a0) <= norm(a1 - a0);
      const sweep = ccw ? norm(a1 - a0) : -norm(a0 - a1);
      const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 18)));
      for (let i = 0; i <= steps; i++) p.push([cx + r * Math.cos(a0 + (sweep * i) / steps), cy + r * Math.sin(a0 + (sweep * i) / steps)]);
    }
  }
  if (n.k === 'bezier') {
    const c = children(child(n, 'pts') ?? node('pts'), 'xy').map(pt);
    if (c.length === 4) for (let i = 0; i <= 16; i++) {
      const t = i / 16, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      p.push([0, 1].map((a) => c.reduce((s, q2, j) => s + q2[a]! * w[j]!, 0)) as [number, number]);
    }
  }
  if (p.length < 2) return undefined;
  return node('polyline', node('pts', ...p.map(([x, y]) => node('xy', r4(x), r4(y)))), ...['stroke', 'uuid'].map((x) => child(n, x)).filter(isN));
}

/** A sheet's polyline as KiCad 6 has it: a line of two points, so one for each of its sides (the first keeps the identifier). */
function twoPointLines(n: N): N[] {
  const pts = child(n, 'pts'), xy = pts ? children(pts, 'xy') : [];
  if (xy.length <= 2) return [n];
  const rest = n.items.filter((x) => x !== pts && !(isN(x) && (x.k === 'uuid' || x.k === 'fill')));
  const id = child(n, 'uuid');
  return xy.slice(1).map((b, i) => node('polyline', node('pts', xy[i]!, b), ...rest, ...(i === 0 && id ? [id] : [])));
}

const FIELD_IDS: Record<string, number> = { Reference: 0, Value: 1, Footprint: 2, Datasheet: 3 };

function schAfter(n: N, c: Ctx): void {
  const k = n.k, six = c.t === 6;
  if (k === 'kicad_sch') setVersion(n, KICAD_FILE_VERSIONS[c.t].sch);
  if (k === 'kicad_symbol_lib') setVersion(n, KICAD_FILE_VERSIONS[c.t].sym);
  // A field's "hide" (KiCad 9 writes it beside the effects) belongs in its effects: (hide yes) for KiCad 8, bare for older
  if (k === 'property') {
    const i = n.items.findIndex((x) => tok(x) === 'hide');
    if (i >= 2) {
      n.items.splice(i, 1);
      let fx = child(n, 'effects');
      if (!fx) { fx = node('effects', node('font', node('size', B('1.27'), B('1.27')))); n.items.push(fx); }
      if (!fx.items.some((x) => tok(x) === 'hide' || (isN(x) && x.k === 'hide'))) fx.items.push(c.t > 7 ? node('hide', B('yes')) : B('hide'));
    }
  }
  if (c.t > 7) return;
  if (k === 'effects') {
    // hide last, as the reader of KiCad 6 and 7 takes it
    const i = n.items.findIndex((x) => tok(x) === 'hide');
    if (i >= 0 && i !== n.items.length - 1) { n.items.splice(i, 1); n.items.push(B('hide')); }
  }
  if (six && (k === 'symbol' || k === 'sheet' || k === 'global_label')) {
    // KiCad 6 numbers a symbol's fields: the four it always has, then the rest in their order
    let next = k === 'symbol' ? 4 : k === 'sheet' ? 2 : 1;
    for (const f of children(n, 'property')) {
      if (child(f, 'id') || f.items.length < 2) continue;
      const nm = unq(tok(f.items[0]));
      const id = k === 'symbol' ? FIELD_IDS[nm] ?? next++ : k === 'sheet' ? (nm === 'Sheet name' ? 0 : nm === 'Sheet file' ? 1 : next++) : 0;
      f.items.splice(2, 0, node('id', B(String(id))));
    }
  }
}

/** KiCad 6's root sheet lists every sheet's page and every symbol's designator, by their paths. */
function rootInstances(root: N, all: SchInstances): void {
  const own = (o: N) => unq(tok(child(o, 'uuid')?.items[0]));
  const field = (o: N, name: string) => children(o, 'property').find((f) => unq(tok(f.items[0])) === name)?.items[1] ?? q('');
  const sheets = node('sheet_instances', node('path', q('/'), node('page', q('1'))));
  const seen = new Set<string>(['/']);
  for (const { o: s, paths } of all.sheets) for (const p of paths) {
    const at = path6(unq(tok(p.items[0])), own(s));
    if (seen.has(at)) continue;
    seen.add(at);
    sheets.items.push(node('path', q(at), node('page', child(p, 'page')?.items[0] ?? q(String(seen.size)))));
  }
  const symbols = node('symbol_instances');
  for (const { o: s, paths } of all.symbols) for (const p of paths) {
    symbols.items.push(node('path', q(path6(unq(tok(p.items[0])), own(s))), node('reference', child(p, 'reference')?.items[0] ?? field(s, 'Reference')),
      node('unit', child(p, 'unit')?.items[0] ?? child(s, 'unit')?.items[0] ?? B('1')), node('value', field(s, 'Value')), node('footprint', field(s, 'Footprint'))));
  }
  root.items = [...root.items.filter((x) => !(isN(x) && (x.k === 'sheet_instances' || x.k === 'symbol_instances'))), sheets, symbols];
}

/* ── the rewrite ── */

function rewrite(n: N, c: Ctx): void {
  const board = c.kind === 'pcb' || c.kind === 'fp';
  c.path.push(n.k);
  const out: Item[] = [];
  for (const x of n.items) {
    if (!isN(x)) { out.push(x); continue; }
    rewrite(x, c);
    for (const y of board ? pcbChild(x, n, c) : schChild(x, n, c)) out.push(y);
  }
  n.items = out;
  c.path.pop();
  if (board) pcbAfter(n, c); else schAfter(n, c);
}

const AFTER_8 = new RegExp(`\\((?:${[...new Set([...PCB_AFTER_8, ...SCH_AFTER_8, 'table', 'placement', 'filling', 'units(?=\\s*\\()', 'body_style', 'power global', 'power local', 'keep_text_aligned', 'suppress_zeroes'])].join('|')})[\\s)]|\\((?:pin_numbers|pin_names)[^()]*\\(hide |\\((?:show_name|do_not_autoplace) (?:yes|no)\\)|\\(fill (?:yes|no)\\)|"\\s*\\(at [^()]*\\)\\s*\\(hide `);
/** Whether a file holds anything KiCad 9 or 10 added (its version, or one of their words). */
function newerThan8(text: string, kind: KicadKind): boolean {
  const v = Number(/\(version (\d+)\)/.exec(text.slice(0, 400))?.[1] ?? 0);
  return v > KICAD_FILE_VERSIONS[8][kind === 'fp' ? 'pcb' : kind] || AFTER_8.test(text);
}
/** Whether any of the files holds what KiCad 9 or 10 added (a project read from theirs keeps it): KiCad 8 refuses such a file. */
export function holdsNewerKicad(files: { path: string; text: string }[]): boolean {
  return files.some((f) => { const kind = kindOf(f.path); return kind !== undefined && newerThan8(f.text, kind); });
}

const kindOf = (path: string): KicadKind | undefined => (/\.kicad_pcb$/i.test(path) ? 'pcb' : /\.kicad_mod$/i.test(path) ? 'fp' : /\.kicad_sch$/i.test(path) ? 'sch' : /\.kicad_sym$/i.test(path) ? 'sym' : undefined);

/**
 * KiCad 8's files as an older KiCad reads them. Files that are not KiCad's lists (the project,
 * models) are given back as they are; KiCad 6's library tables lose their version line.
 */
export function downLevel(files: { path: string; text: string }[], target: KicadTarget): { files: { path: string; text: string }[]; left: string[] } {
  const left = new Left();
  const sch: SchInstances = { symbols: [], sheets: [] };
  const trees = files.map((f) => {
    const kind = kindOf(f.path);
    if (!kind) return undefined;
    // For KiCad 8 the writers' own files stand as they are: only one that holds a later KiCad's words is rewritten
    if (target === 8 && !newerThan8(f.text, kind)) return undefined;
    return { kind, tree: readLists(f.text) };
  });
  const roots: N[] = [];
  trees.forEach((t) => {
    if (!t) return;
    if (t.kind === 'sch' && child(t.tree, 'sheet_instances')) roots.push(t.tree);
    rewrite(t.tree, { t: target, kind: t.kind, left, path: [], sch: t.kind === 'sch' ? sch : undefined });
  });
  if (target === 6) for (const r of roots) rootInstances(r, sch);
  return {
    files: files.map((f, i) => {
      const t = trees[i];
      if (t) return { path: f.path, text: `${writeSexpr(t.tree)}\n` };
      if (target === 6 && /(^|\/)(fp|sym)-lib-table$/.test(f.path)) return { path: f.path, text: f.text.replace(/\s*\(version \d+\)/, '') };
      return f;
    }),
    left: left.lines(),
  };
}
