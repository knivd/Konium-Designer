/**
 * What importers of schematics share: which points of a drawing are one net, and wires as the polylines
 * they are drawn as. Points are the other tool's own whole numbers.
 */
export interface Pt { x: number; y: number }
export const key = (p: Pt): string => `${p.x},${p.y}`;

/** Points joined to one another: `find` gives the same for all that are. */
export function joinPoints(): { find(a: string): string; join(a: string, b: string): void } {
  const parent = new Map<string, string>(), find = (a: string): string => { let r = a; while ((parent.get(r) ?? r) !== r) r = parent.get(r)!; parent.set(a, r); return r; };
  return { find, join: (a, b) => { parent.set(find(a), find(b)); } };
}

/** Whether a point is on a line, its ends among it. */
export const onLine = (p: Pt, a: Pt, b: Pt): boolean => (b.x - a.x) * (p.y - a.y) === (b.y - a.y) * (p.x - a.x) && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
/** The wires that run through a point, by their numbers: sought among those on its row and its column. */
export function linesAt(wires: readonly (readonly [Pt, Pt])[]): (p: Pt) => number[] {
  const rows = new Map<number, number[]>(), cols = new Map<number, number[]>(), rest: number[] = [], add = (m: Map<number, number[]>, k: number, i: number): void => { const l = m.get(k); if (l) l.push(i); else m.set(k, [i]); };
  wires.forEach(([a, b], i) => { if (a.y === b.y) add(rows, a.y, i); else if (a.x === b.x) add(cols, a.x, i); else rest.push(i); });
  return (p) => [...(rows.get(p.y) ?? []), ...(cols.get(p.x) ?? []), ...rest].filter((i) => onLine(p, wires[i]![0], wires[i]![1])).sort((a, b) => a - b);
}
/** Each wire once, none of no length. */
export function tidy(wires: [Pt, Pt][]): [Pt, Pt][] {
  const seen = new Set<string>();
  return wires.filter(([a, b]) => { const k = [key(a), key(b)].sort().join(' '); if (key(a) === key(b) || seen.has(k)) return false; seen.add(k); return true; });
}
/** Wires end to end as one, where nothing else is at the place they meet. */
export function runs(wires: [Pt, Pt][], keep: Set<string>): Pt[][] {
  const at = new Map<string, number[]>(), on = linesAt(wires);
  wires.forEach(([a, b], i) => { for (const p of [a, b]) at.set(key(p), [...(at.get(key(p)) ?? []), i]); });
  const through = (p: Pt) => !keep.has(key(p)) && at.get(key(p))!.length === 2 && !on(p).some((i) => wires[i]!.every((q) => key(q) !== key(p)));
  const done = new Set<number>(), out: Pt[][] = [];
  wires.forEach((w, i) => {
    if (done.has(i)) return;
    done.add(i);
    const l = [...w] as Pt[];
    for (const end of [1, 0]) for (;;) {
      const p = end ? l.at(-1)! : l[0]!;
      if (!through(p)) break;
      const j = at.get(key(p))!.find((x) => !done.has(x));
      if (j === undefined) break;
      done.add(j);
      const [a, b] = wires[j]!, next = key(a) === key(p) ? b : a;
      if (end) l.push(next); else l.unshift(next);
    }
    // (points in the middle of a straight run go)
    out.push(l.filter((p, k) => !k || k === l.length - 1 || !onLine(p, l[k - 1]!, l[k + 1]!)));
  });
  return out;
}
