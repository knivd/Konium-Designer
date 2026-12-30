/** The circuit blocks as a model reads them (the Design Builder's job, src/ai/jobs.ts), and as the window lists them. */
import { defaults, type Block, type Port } from './block';
import { BLOCKS } from './blocks';
import { ownBlockList } from './shelf';

const kindOf: Record<Port['kind'], string> = { 'supply in': 'needs', 'supply out': 'gives', ground: '', input: 'in', output: 'out', both: 'in/out', line: 'leads out' };
const range = (v?: [number, number]): string => (v ? ` ${Number(v[0].toFixed(2))} to ${Number(v[1].toFixed(2))} V` : '');
function lines(b: Block): string {
  const v = defaults(b), ports = b.make(v).ports.filter((p) => p.kind !== 'ground'), free = b.functions ? b.functions(v) : null, asked = b.params.filter((p) => !p.auto);
  // (a run of nets of one kind, PWM0 to PWM15, is said once)
  const nets: string[] = []; let last = { stem: '', n: -9, says: '', from: '' };
  for (const p of ports.filter((q) => !(free && q.kind === 'both'))) {
    const says = `(${kindOf[p.kind]}${range(p.volts)}${p.wants && p.wants !== 'pin' ? `, ${p.wants}` : ''}${p.spare || p.loose ? ', may stay unused' : ''})`, m = /^(.*?)(\d+)$/.exec(p.net), n = Number(m?.[2] ?? -9);
    if (m && m[1] === last.stem && n === last.n + 1 && says === last.says) { nets[nets.length - 1] = `${last.from} to ${p.net} ${says}`; last = { ...last, n }; } else { nets.push(`${p.net} ${says}`); last = { stem: m?.[1] ?? '', n: m ? n : -9, says, from: p.net }; }
  }
  return [`${b.id}: ${b.does}`,
    asked.length ? `  values: ${asked.map((p) => `${p.name} = ${p.label}${p.unit ? `, ${p.unit}` : ''}${p.choices ? ` (${p.choices.join(' | ')})` : typeof p.default === 'boolean' ? ' (true | false)' : p.min !== undefined ? ` (${p.min} to ${p.max})` : ''}, usually ${JSON.stringify(p.default)}`).join('; ')}` : '',
    nets.length ? `  nets: ${nets.join(', ')}` : '',
    free ? `  pins, named as nets of the block: ${Object.entries(free).map(([p, f]) => `${p}${f.filter((x) => x !== 'pin').length ? `[${f.filter((x) => x !== 'pin').join(' ')}]` : ''}`).join(' ')}` : '',
    b.careful ? `  care: ${Object.entries(b.careful).map(([p, w]) => `${p}: ${w}`).join('; ')}` : '',
    b.mind.length ? `  know: ${b.mind.map((m) => m.text).join(' ')}` : ''].filter(Boolean).join('\n');
}
let text = '';
/** Every block: what it does, the values it is asked with, its nets, a microcontroller's pins with what each can do. */
export const catalogue = (): string => (text ||= BLOCKS.map(lines).join('\n\n'));
/** The user's own blocks told in the same way ('' for none), as many as the job takes. */
export function ownCatalogue(most: number): string { let out = ''; for (const b of ownBlockList()) { const t = lines(b); if (out.length + t.length + 2 > most) break; out += `${out ? '\n\n' : ''}${t}`; } return out; }
