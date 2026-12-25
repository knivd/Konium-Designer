/** What the import reads of KiCad's project file (.kicad_pro): its rules, net classes and text variables; and how a file of KiCad's is kept in a PrjPcb. */
import type { KicadRules } from './board';

/** A text kept in the PrjPcb on one line (a JSON string, its characters past ASCII escaped): KiCad's project files for the way back. */
export const keepLine = (t: string): string => JSON.stringify(t).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** KiCad's project settings (.kicad_pro, JSON): the board's rules and net classes, and the text variables. */
export function projectSettings(json: string): { rules: KicadRules; variables: { name: string; value: string }[] } {
  let j: Record<string, any>;
  try { j = JSON.parse(json) as Record<string, any>; } catch { return { rules: {}, variables: [] }; }
  const r = j.board?.design_settings?.rules ?? {};
  const ns = j.net_settings ?? {};
  const classes: NonNullable<KicadRules['classes']> = (ns.classes ?? []).map((c: Record<string, any>) => ({
    name: String(c.name ?? ''), clearance: num(c.clearance), trackWidth: num(c.track_width), viaDiameter: num(c.via_diameter), viaDrill: num(c.via_drill),
    nets: Array.isArray(c.nets) ? c.nets.map(String) : [], patterns: [] as string[],
  }));
  const byName = new Map(classes.map((c) => [c.name, c]));
  for (const p of ns.netclass_patterns ?? []) byName.get(String(p.netclass))?.patterns!.push(String(p.pattern));
  for (const [net, cls] of Object.entries(ns.netclass_assignments ?? {})) for (const c of Array.isArray(cls) ? cls : [cls]) byName.get(String(c))?.nets.push(net);
  const def = byName.get('Default');
  return {
    rules: {
      clearance: def?.clearance, trackWidth: def?.trackWidth, viaDiameter: def?.viaDiameter, viaDrill: def?.viaDrill,
      minTrack: num(r.min_track_width), minClearance: num(r.min_clearance), minVia: num(r.min_via_diameter), minDrill: num(r.min_through_hole_diameter),
      holeToHole: num(r.min_hole_to_hole), copperEdge: num(r.min_copper_edge_clearance), classes,
    },
    variables: Object.entries(j.text_variables ?? {}).map(([name, value]) => ({ name, value: String(value) })),
  };
}
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
