/**
 * Editing handles of a selected schematic object, as the desktop software shows them: the vertices
 * of wires, lines and polygons; the corners and the middles of the sides of rectangles, frames,
 * pictures, masks and sheet symbols; the ends and the radius of arcs and pies; an ellipse's two
 * radii each way; a round rectangle's corner radii; a port's two ends. Dragging one reshapes the
 * object, and the rest of it stays put. The middles are where a body's centre is read from, too.
 */
import type { Vec2 } from '../core/geom';
import { SCH_UNIT } from '../core/units';
import type { PropertyBag } from '../formats/altium/props';
import { SR, setSchCoord, type SchObject } from './sch';

/** A box's handles: 0 … 3 its corners from the bottom left round, 4 … 7 the middles of its bottom, right, top and left sides. */
export function boxGrips(a: Vec2, b: Vec2): Vec2[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const xm = Math.round((x0 + x1) / 2), ym = Math.round((y0 + y1) / 2);
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: xm, y: y0 }, { x: x1, y: ym }, { x: xm, y: y1 }, { x: x0, y: ym }];
}

/** The box with handle k at p: a corner takes both its sides with it, a side's middle its own side alone. Never turned over itself: a side stops `least` short of the one across. */
export function moveBoxGrip(a: Vec2, b: Vec2, k: number, p: Vec2, least = SCH_UNIT): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  if (k === 0 || k === 3 || k === 7) x0 = Math.min(p.x, x1 - least);
  if (k === 1 || k === 2 || k === 5) x1 = Math.max(p.x, x0 + least);
  if (k === 0 || k === 1 || k === 4) y0 = Math.min(p.y, y1 - least);
  if (k === 2 || k === 3 || k === 6) y1 = Math.max(p.y, y0 + least);
  return { x0, y0, x1, y1 };
}

const RAD = Math.PI / 180;
/** A point of an ellipse at an angle (degrees). */
const onArc = (c: Vec2, rx: number, ry: number, deg: number): Vec2 => ({ x: Math.round(c.x + rx * Math.cos(deg * RAD)) + 0, y: Math.round(c.y + ry * Math.sin(deg * RAD)) + 0 });
/** An arc's middle angle (a full circle's: opposite its start). */
export const midAngle = (start: number, end: number): number => { let s = end - start; while (s <= 0) s += 360; return start + s / 2; };
/** The angle of p about c, on an ellipse of these radii (degrees, 0 to 360, to a thousandth). */
const angleAt = (c: Vec2, rx: number, ry: number, p: Vec2): number => {
  const d = Math.atan2((p.y - c.y) / (ry || 1), (p.x - c.x) / (rx || 1)) / RAD;
  return Math.round(((d + 360) % 360) * 1000) / 1000;
};

export function gripsOf(o: SchObject): Vec2[] {
  switch (o.kind) {
    case 'wire': case 'bus': case 'polyline': case 'polygon': case 'bezier': case 'blanket': case 'signalharness': return o.pts;
    case 'busentry': return [o.a, o.b];
    case 'textframe': case 'image': case 'compilemask': return boxGrips(o.a, o.b);
    case 'rect': {
      const g = boxGrips(o.a, o.b);
      // A round rectangle: where its top side's and its left side's straight runs begin, by the top left corner
      if (o.record === SR.ROUND_RECTANGLE && o.r > 0 && o.ry > 0) g.push({ x: g[3]!.x + o.r, y: g[3]!.y }, { x: g[3]!.x, y: g[3]!.y - o.ry });
      return g;
    }
    case 'ellipse': return [0, 90, 180, 270].map((d) => onArc(o.c, o.rx, o.ry, d));
    case 'arc': {
      const ends = [onArc(o.c, o.rx, o.ry, o.start), onArc(o.c, o.rx, o.ry, o.end)];
      // An elliptical arc has two radii; a round one's is taken at its middle
      return o.record === SR.ELLIPTICAL_ARC ? [...ends, onArc(o.c, o.rx, o.ry, 0), onArc(o.c, o.rx, o.ry, 90)] : [...ends, onArc(o.c, o.rx, o.ry, midAngle(o.start, o.end))];
    }
    case 'piechart': return [onArc(o.c, o.r, o.r, o.start), onArc(o.c, o.r, o.r, o.end), onArc(o.c, o.r, o.r, midAngle(o.start, o.end))];
    case 'sheetsymbol': case 'harness': return boxGrips({ x: o.at.x, y: o.at.y - o.h }, { x: o.at.x + o.w, y: o.at.y });
    case 'port': return o.style >= 4 ? [o.at, { x: o.at.x, y: o.at.y + o.width }] : [o.at, { x: o.at.x + o.width, y: o.at.y }];
    default: return [];
  }
}

/** The bag with grip k moved to p (a new bag). */
export function moveGrip(src: PropertyBag, o: SchObject, k: number, p: Vec2): PropertyBag {
  const bag = src.clone();
  const rec = bag.int('RECORD');
  const put = (key: string, v: number) => setSchCoord(bag, key, Math.round(v));
  const turn = (key: string, deg: number) => bag.set(key, deg.toFixed(3));
  switch (o.kind) {
    case 'wire': case 'bus': case 'polyline': case 'polygon': case 'bezier': case 'blanket': case 'signalharness':
      if (rec === SR.LINE) { const key = k === 0 ? 'LOCATION' : 'CORNER'; put(`${key}.X`, p.x); put(`${key}.Y`, p.y); }
      else { put(`X${k + 1}`, p.x); put(`Y${k + 1}`, p.y); }
      if (rec === SR.BLANKET) {
        // A blanket's LOCATION / CORNER bound its polygon
        const pts = o.pts.map((q, i) => (i === k ? p : q));
        put('LOCATION.X', Math.min(...pts.map((q) => q.x))); put('LOCATION.Y', Math.min(...pts.map((q) => q.y)));
        put('CORNER.X', Math.max(...pts.map((q) => q.x))); put('CORNER.Y', Math.max(...pts.map((q) => q.y)));
      }
      break;
    case 'busentry': { const key = k === 0 ? 'LOCATION' : 'CORNER'; put(`${key}.X`, p.x); put(`${key}.Y`, p.y); break; }
    case 'rect': case 'textframe': case 'image': case 'compilemask': {
      const x0 = Math.min(o.a.x, o.b.x), x1 = Math.max(o.a.x, o.b.x), y0 = Math.min(o.a.y, o.b.y), y1 = Math.max(o.a.y, o.b.y);
      if (k === 8) { put('CORNERXRADIUS', Math.max(1, Math.min(p.x - x0, (x1 - x0) / 2))); break; }
      if (k === 9) { put('CORNERYRADIUS', Math.max(1, Math.min(y1 - p.y, (y1 - y0) / 2))); break; }
      const m = moveBoxGrip(o.a, o.b, k, p);
      put('LOCATION.X', m.x0); put('LOCATION.Y', m.y0); put('CORNER.X', m.x1); put('CORNER.Y', m.y1);
      break;
    }
    case 'ellipse':
      if (k % 2 === 0) put('RADIUS', Math.max(1, Math.abs(p.x - o.c.x))); else put('SECONDARYRADIUS', Math.max(1, Math.abs(p.y - o.c.y)));
      break;
    case 'arc': case 'piechart': {
      const [rx, ry] = o.kind === 'arc' ? [o.rx, o.ry] : [o.r, o.r];
      if (k === 0) turn('STARTANGLE', angleAt(o.c, rx, ry, p));
      else if (k === 1) turn('ENDANGLE', angleAt(o.c, rx, ry, p));
      else if (rec === SR.ELLIPTICAL_ARC) { if (k === 2) put('RADIUS', Math.max(1, Math.abs(p.x - o.c.x))); else put('SECONDARYRADIUS', Math.max(1, Math.abs(p.y - o.c.y))); }
      else put('RADIUS', Math.max(1, Math.hypot(p.x - o.c.x, p.y - o.c.y)));
      break;
    }
    case 'sheetsymbol': case 'harness': {
      const m = moveBoxGrip({ x: o.at.x, y: o.at.y - o.h }, { x: o.at.x + o.w, y: o.at.y }, k, p, SCH_UNIT * 10);
      put('LOCATION.X', m.x0); put('LOCATION.Y', m.y1); put('XSIZE', m.x1 - m.x0); put('YSIZE', m.y1 - m.y0);
      break;
    }
    case 'port': {
      const wide = (w: number) => bag.set('WIDTH', String(Math.round(w / SCH_UNIT)));   // (whole units: a port has no part of one)
      const up = o.style >= 4, at = up ? o.at.y : o.at.x, end = at + o.width, to = up ? p.y : p.x, least = SCH_UNIT * 10;
      if (k === 0) { const from = Math.min(to, end - least); put(up ? 'LOCATION.Y' : 'LOCATION.X', from); wide(end - from); }
      else wide(Math.max(least, to - at));
      break;
    }
  }
  return bag;
}
