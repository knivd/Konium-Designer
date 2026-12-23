/**
 * Reads a GenCAD file back, for the tests: this project's own small reader, strict about sections, keywords
 * and how many words each has. It gives where each pin comes to lie on the board, its nets, vias and tracks.
 */
export interface GcPin { part: string; pin: string; x: number; y: number; side: 'TOP' | 'BOTTOM' | 'ALL'; stack: string; turn: number; net: string }
export interface GcFile {
  units: string; order: string[]; edge: string[][]; cutouts: number; pins: GcPin[]; parts: Map<string, { shape: string; device: string; layer: string; x: number; y: number; turn: number }>;
  nets: Map<string, string[]>; tracks: { net: string; layer: string; width: number; kind: string; v: number[] }[]; vias: { net: string; x: number; y: number; on: string; hole: number; stack: string }[]; testpads: { net: string; x: number; y: number }[]; planes: { net: string; layer: string; lines: number }[];
  holes: { x: number; y: number; d: number }[]; stacks: Map<string, { hole: number; on: Map<string, string> }>; pads: Map<string, { kind: string; prims: string[][] }>; heights: Map<string, number>; layers: Map<string, string>; sets: Map<string, string[]>; devices: Map<string, Map<string, string>>; errors: string[];
}
/** How many words follow a keyword, by section where it differs. */
const WORDS: Record<string, number[]> = {
  LINE: [4], ARC: [6], CIRCLE: [3], RECTANGLE: [4], THICKNESS: [1], CUTOUT: [1], PADSTACK: [2], INSERT: [1], HEIGHT: [1], PIN: [7], PLACE: [2], ROTATION: [1], PART: [1], PACKAGE: [1], VALUE: [1], DESC: [1], SIGNAL: [1], NODE: [2], DEFINE: [2], LAYERSET: [1], LAYER: [1], ROUTE: [1], VIA: [6], TESTPAD: [6], PLANE: [1], HOLE: [3], COMPONENT: [1], DEVICE: [1],
  UNITS: [1, 2], ORIGIN: [2], INTERTRACK: [1], GENCAD: [1], USER: [1], DRAWING: [1], REVISION: [1], SHEET: [1], TEXT: [11],
};
const words = (l: string): string[] => [...l.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!);

export function readGencad(text: string): GcFile {
  const f: GcFile = { units: '', order: [], edge: [], cutouts: 0, pins: [], parts: new Map(), nets: new Map(), tracks: [], vias: [], testpads: [], planes: [], holes: [], stacks: new Map(), pads: new Map(), heights: new Map(), layers: new Map(), sets: new Map(), devices: new Map(), errors: [] };
  const shapes = new Map<string, { pin: string; stack: string; x: number; y: number; layer: string; turn: number }[]>(), placed: { part: string; shape: string; mirror: string; flip: boolean }[] = [], widths = new Map<string, number>();
  let sec = '', a = '', layer = '', track = '', cut = false, plane: GcFile['planes'][number] | undefined;
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    const [k, ...v] = words(l) as [string, ...string[]], bad = (why: string): void => { f.errors.push(`line ${i + 1}: ${why}: ${l.slice(0, 60)}`); }, x = v.map(Number);
    if (k.startsWith('$END')) { if (k.slice(4) !== sec) bad('the end of another section'); sec = ''; return; }
    if (k.startsWith('$')) { if (sec) bad('a section in a section'); sec = k.slice(1); f.order.push(sec); a = layer = track = ''; cut = false; plane = undefined; return; }
    if (!sec) { bad('outside a section'); return; }
    const many = k === 'PAD' ? (sec === 'PADS' ? [3] : [4]) : k === 'SHAPE' ? (sec === 'SHAPES' ? [1] : [3]) : k === 'TRACK' ? (sec === 'TRACKS' ? [2] : [1]) : WORDS[k];
    if (!many) { bad('a word not known'); return; }
    if (!many.includes(v.length)) bad(`${v.length} words after it, not ${many.join(' or ')}`);
    if (['LINE', 'ARC', 'CIRCLE', 'RECTANGLE', 'HOLE', 'PLACE'].includes(k) && x.some((n) => !Number.isFinite(n))) bad('not numbers');
    switch (sec) {
      case 'HEADER': if (k === 'UNITS') f.units = v.join(' '); break;
      case 'BOARD': if (k === 'CUTOUT') { cut = true; f.cutouts++; } else if (!cut && k !== 'THICKNESS') f.edge.push([k, ...v]); break;
      case 'PADS': if (k === 'PAD') { a = v[0]!; f.pads.set(a, { kind: v[1]!, prims: [] }); } else f.pads.get(a)!.prims.push([k, ...v]); break;
      case 'PADSTACKS': if (k === 'PADSTACK') { a = v[0]!; f.stacks.set(a, { hole: x[1]!, on: new Map() }); } else { if (!f.pads.has(v[0]!)) bad('a pad that is not there'); f.stacks.get(a)!.on.set(v[1]!, v[0]!); } break;
      case 'SHAPES': if (k === 'SHAPE') { a = v[0]!; if (shapes.has(a)) bad('a shape twice'); shapes.set(a, []); } else if (k === 'HEIGHT') f.heights.set(a, x[0]!); else if (k === 'PIN') { if (!f.stacks.has(v[1]!)) bad('a padstack that is not there'); shapes.get(a)!.push({ pin: v[0]!, stack: v[1]!, x: x[2]!, y: x[3]!, layer: v[4]!, turn: x[5]! }); } break;
      case 'COMPONENTS':
        if (k === 'COMPONENT') { a = v[0]!; if (f.parts.has(a)) bad('a part twice'); f.parts.set(a, { shape: '', device: '', layer: '', x: 0, y: 0, turn: 0 }); } else {
          const p = f.parts.get(a)!;
          if (k === 'DEVICE') p.device = v[0]!; else if (k === 'PLACE') { p.x = x[0]!; p.y = x[1]!; } else if (k === 'LAYER') p.layer = v[0]!; else if (k === 'ROTATION') p.turn = x[0]!; else if (k === 'SHAPE') { p.shape = v[0]!; if (!shapes.has(v[0]!)) bad('a shape that is not there'); placed.push({ part: a, shape: v[0]!, mirror: v[1]!, flip: v[2] === 'FLIP' }); }
        }
        break;
      case 'DEVICES': if (k === 'DEVICE') { a = v[0]!; f.devices.set(a, new Map()); } else f.devices.get(a)!.set(k, v[0]!); break;
      case 'SIGNALS': if (k === 'SIGNAL') { a = v[0]!; f.nets.set(a, []); } else { if (!f.parts.has(v[0]!)) bad('a part that is not there'); f.nets.get(a)!.push(`${v[0]}.${v[1]}`); } break;
      case 'TRACKS': widths.set(v[0]!, x[1]!); break;
      case 'LAYERS': if (k === 'DEFINE') f.layers.set(v[0]!, v[1]!); else if (k === 'LAYERSET') { a = v[0]!; f.sets.set(a, []); } else f.sets.get(a)!.push(v[0]!); break;
      case 'ROUTES':
        if (k === 'ROUTE') { a = v[0]!; layer = track = ''; plane = undefined; } else if (k === 'TRACK') { track = v[0]!; plane = undefined; if (!widths.has(track)) bad('a track that is not there'); } else if (k === 'LAYER') layer = v[0]!; else if (k === 'VIA') { plane = undefined; if (!f.stacks.has(v[0]!)) bad('a padstack that is not there'); f.vias.push({ net: a, x: x[1]!, y: x[2]!, on: v[3]!, hole: x[4]!, stack: v[0]! }); } else if (k === 'TESTPAD') { plane = undefined; f.testpads.push({ net: a, x: x[1]!, y: x[2]! }); } else if (k === 'PLANE') f.planes.push(plane = { net: a, layer, lines: 0 });
        else if (plane) plane.lines++; else f.tracks.push({ net: a, layer, width: widths.get(track) ?? NaN, kind: k, v: x });
        break;
      case 'MECH': f.holes.push({ x: x[0]!, y: x[1]!, d: x[2]! }); break;
      default: bad('a section not known');
    }
  });
  const netOf = new Map([...f.nets].flatMap(([n, l]) => l.map((p): [string, string] => [p, n])));
  for (const c of placed) {
    const p = f.parts.get(c.part)!, g = (p.turn * Math.PI) / 180;
    // Reflected across its X axis (MIRRORX) or its Y axis (MIRRORY), then turned
    for (const s of shapes.get(c.shape) ?? []) { const u = c.mirror === 'MIRRORY' ? -s.x : s.x, v = c.mirror === 'MIRRORX' ? -s.y : s.y, side = s.layer === 'ALL' ? 'ALL' : (s.layer === 'TOP') !== c.flip ? 'TOP' : 'BOTTOM'; f.pins.push({ part: c.part, pin: s.pin, x: p.x + u * Math.cos(g) - v * Math.sin(g), y: p.y + u * Math.sin(g) + v * Math.cos(g), side, stack: s.stack, turn: c.mirror === '0' ? s.turn + p.turn : p.turn - s.turn, net: netOf.get(`${c.part}.${s.pin}`) ?? '' }); }
  }
  return f;
}
