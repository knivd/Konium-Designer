/**
 * LTspice's directives: the analyses as the project's simulation set-up, the rest as the text of a model
 * file. What this program's simulator writes otherwise is put its way (.step by decades as a list, .func).
 */
import { count } from '../../core/words';
import { engineering, spiceNumber } from '../../sim/num';
import { defaultSettings, type SimSettings } from '../../sim/settings';
import { standIn } from './models';

export interface Directives {
  settings: SimSettings;
  /** The models the directives have, by name in capitals. */
  models: Set<string>;
  vdmos: Set<string>;
  /** A file of parts is brought in: a model not found here may be in it. */
  outside: boolean;
  missingFiles: Set<string>;
  notes: string[]; warnings: string[];
  /** Brings a file in, as a symbol asks: `sub` the subcircuit wanted of it. */
  include(name: string, sub?: string): void;
  /** Adds a subcircuit. */
  add(text: string): void;
  /** The text of the model file, with these cards added and names put as the netlist has them. */
  text(cards: Iterable<string>, names: (t: string) => string): string;
}

const words = (s: string): string[] => s.match(/"[^"]*"|\{[^}]*\}|[^\s"{}]+/g) ?? [];
const SWEEP: Record<string, SimSettings['ac']['sweep']> = { dec: 'Decade', oct: 'Octave', lin: 'Linear' };

export function directivesOf(text: string, has: (name: string) => boolean): Directives {
  const s = defaultSettings(), rest: string[] = [], notes: string[] = [], warnings: string[] = [], models = new Set<string>(), vdmos = new Set<string>(), missingFiles = new Set<string>(), brought = new Set<string>();
  const out: Directives = { settings: s, models, vdmos, outside: false, missingFiles, notes, warnings, include, add: (t) => { if (!rest.includes(t)) rest.push(t); }, text: write };
  function include(raw: string, sub = ''): void {
    const name = raw.replace(/^"|"$/g, '').trim(), short = name.split(/[\\/]/).pop()!, k = has(short) ? short.toLowerCase() : `${short} ${sub}`.toLowerCase();
    if (!name || brought.has(k)) return;
    brought.add(k);
    if (has(short)) { rest.push(`.include "${short}"`); out.outside = true; return; }
    const own = standIn(short, sub);
    if (own) { if (!rest.includes(own)) rest.push(own); notes.push(`LTspice's ${short} is not among the files given: a model of Konium Designer's own with the same figures stands in for it`); } else missingFiles.add(short);
  }
  // Lines that go on (+) are one
  const lines: string[] = [];
  for (const l of text.split(/\r?\n/)) { if (/^\s*\+/.test(l) && lines.length) lines[lines.length - 1] += `\n${l.trim()}`; else if (l.trim()) lines.push(l.trim()); }
  const analyses = { tran: 0, ac: 0, dc: 0, noise: 0, tf: 0 }, dropped = new Map<string, number>();
  let depth = 0;
  for (const line of lines) {
    const w = words(line.replace(/\n\+/g, ' ')), card = (w[0] ?? '').toLowerCase();
    if (/^\.subckt$/.test(card)) depth++;
    if (depth) { rest.push(line); if (/^\.ends$/.test(card)) depth--; continue; }
    switch (card) {
      case '.tran': {
        if (analyses.tran++) break;
        const v = w.slice(1).filter((x) => !/^(uic|startup|steady|nodiscard|step)$/i.test(x)), one = v.length === 1, stop = (one ? v[0] : v[1]) ?? '1m', start = (one ? '0' : v[2]) ?? '0';
        const span = spiceNumber(stop) - spiceNumber(start), most = v[3];
        // LTspice finds its own steps: a thousandth of the run is kept, and no step is longer than a two hundredth
        const fine = span > 0 ? engineering(span / 1000) : '1u';
        s.tran = { ...s.tran, on: true, useDefaults: false, start: start || '0', stop, step: fine, maxStep: most ?? (span > 0 ? engineering(span / 200) : fine), uic: w.some((x) => /^uic$/i.test(x)) };
        if (w.some((x) => /^startup$/i.test(x))) s.options.RAMPTIME = '20.00u';
        if (w.some((x) => /^steady$/i.test(x))) notes.push('.tran … steady: the run is made to its stop time, not until it is steady');
        break;
      }
      case '.ac': if (analyses.ac++) break; if (/^list$/i.test(w[1] ?? '')) { s.ac = { ...s.ac, on: true, sweep: 'Decade', start: w[2] ?? '1', stop: w.at(-1)!, points: '10' }; notes.push('.ac list: swept by decades from its first frequency to its last'); } else s.ac = { ...s.ac, on: true, sweep: SWEEP[(w[1] ?? 'dec').toLowerCase()] ?? 'Decade', points: w[2] ?? '10', start: w[3] ?? '1', stop: w[4] ?? '1meg' }; break;
      case '.dc': if (analyses.dc++) break; s.dc = { ...s.dc, on: true, source: w[1] ?? '', start: w[2] ?? '0', stop: w[3] ?? '1', step: w[4] ?? '0.1', ...(w[5] ? { secondary: true, source2: w[5], start2: w[6] ?? '0', stop2: w[7] ?? '1', step2: w[8] ?? '0.1' } : {}) }; break;
      case '.op': break;
      case '.noise': {
        if (analyses.noise++) break;
        const m = /^\.noise\s+V\(\s*([^,)]+?)\s*(?:,\s*([^)]+?)\s*)?\)\s+(\S+)\s+(dec|oct|lin)\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(line);
        if (m) s.noise = { ...s.noise, on: true, output: m[1]!, reference: m[2] ?? '0', source: m[3]!, sweep: SWEEP[m[4]!.toLowerCase()]!, points: m[5]!, start: m[6]!, stop: m[7]! };
        break;
      }
      case '.tf': if (analyses.tf++) break; s.tf = { ...s.tf, on: true, source: w.at(-1) ?? '' }; break;
      case '.temp': { const v = w.slice(1).map(spiceNumber).filter(Number.isFinite); if (v.length === 1) s.options.TEMP = String(v[0]); else if (v.length) rest.push(`.step temp list ${v.join(' ')}`); break; }
      case '.options': case '.option': case '.opt': {
        for (const m of line.replace(/\n\+/g, ' ').matchAll(/(\w+)\s*=\s*(\S+)/g)) {
          const k = m[1]!.toUpperCase();
          if (k === 'METHOD') { if (/^gear/i.test(m[2]!)) s.method = 'Gear'; } else if (k in s.options) s.options[k] = m[2]!;
        }
        break;
      }
      case '.step': {
        // By decades or octaves: the values themselves
        const v = w.slice(1), by = /^(dec|oct|lin)$/i.exec(v[0] ?? '')?.[1]?.toLowerCase();
        if (by) v.shift();
        const param = /^param$/i.test(v[0] ?? ''), at = param ? 1 : 0, target = v[at] ?? '', [a, b, n] = v.slice(at + 1, at + 4).map(spiceNumber);
        if (/\(/.test(target) || (!param && !/^(temp|[vi]\S*)$/i.test(target))) { warnings.push(`Not simulated here: ${line}`); break; }
        if ((by === 'dec' || by === 'oct') && a! > 0 && b! > a! && n! > 0) {
          const list: string[] = [], ratio = (by === 'dec' ? 10 : 2) ** (1 / n!);
          for (let k = 0; k < 1000; k++) { const x = a! * ratio ** k; if (x > b! * (1 + 1e-9)) break; list.push(engineering(x)); }
          rest.push(`.step ${param ? 'param ' : ''}${target} list ${list.join(' ')}`);
        } else rest.push(`.step ${v.join(' ')}`);
        break;
      }
      case '.lib': case '.include': case '.inc': include(line.replace(/^\S+\s+/, '')); break;
      case '.model': { const n = (w[1] ?? '').toUpperCase(); models.add(n); if (/vdmos/i.test(w[2] ?? '')) vdmos.add(n); rest.push(line); break; }
      case '.function': case '.func': rest.push(line.replace(/^\S+/, '.func')); break;
      case '.param': case '.params': case '.parameter': rest.push(line.replace(/^\S+/, '.param')); break;
      case '.ic': case '.nodeset': case '.global': rest.push(line); break;
      // (what is kept is the set-up's to say)
      case '.save': break;
      case '.backanno': case '.end': case '.title': break;
      default:
        // (an element written out on the sheet is part of the circuit)
        if (/^[A-Z]\S*\s+\S+/i.test(line) && !line.startsWith('.')) rest.push(line); else if (/^[*;+]/.test(line)) break; else dropped.set(card, (dropped.get(card) ?? 0) + 1);
    }
  }
  const twice = Object.entries(analyses).filter(([, n]) => n > 1).map(([k]) => `.${k}`);
  if (twice.length) notes.push(`${count(twice.length, 'analysis', 'analyses')} given more than once (${twice.join(', ')}): the first is set up`);
  if (dropped.size) warnings.push(`Directives left out: ${[...dropped.keys()].join(', ')}`);
  if (!Object.values(analyses).some(Boolean)) s.op = true;
  function write(cards: Iterable<string>, names: (t: string) => string): string {
    const all = [...rest.map(names), ...cards];
    return all.length ? `* The directives of the LTspice schematic, and the models its parts call for\n${all.join('\n')}\n` : '';
  }
  return out;
}
