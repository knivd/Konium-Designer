/**
 * VRML 97 (a .wrl file, "#VRML V2.0 utf8") written from a scene (scene.ts): the format the
 * older mechanical tools and KiCad's 3D viewer take.
 *
 * - Z stays up and the board lies in the XY plane, as boards are written in VRML by custom
 *   (the standard's own up is Y; a viewer that insists shows the board on its edge, and none of
 *   the tools this is for do).
 * - The unit is the caller's: the standard has metres, and the tools differ (KiCad takes a
 *   model's unit as a tenth of an inch), so the file says in its first lines which was used.
 * - A part is a Transform named by DEF, its meshes Shapes of an IndexedFaceSet with a Material
 *   and the normals the scene has.
 * - A face of the board carries its picture as a PixelTexture, inside the file, made smaller
 *   to at most `maxTexture` pixels a side (a picture in a text file is large). Its holes are
 *   cut in the mesh, so the picture is written without alpha.
 */
import type { Scene3D, SceneLook, SceneMesh, SceneTexture } from './scene';

export type VrmlUnit = 'mm' | 'm' | 'in' | 'tenths';
const PER_MM: Record<VrmlUnit, number> = { mm: 1, m: 0.001, in: 1 / 25.4, tenths: 1 / 2.54 };
const UNIT_WORDS: Record<VrmlUnit, string> = { mm: 'millimetres', m: 'metres', in: 'inches', tenths: 'tenths of an inch' };

export interface VrmlOptions { unit?: VrmlUnit; maxTexture?: number; generator?: string }

const SHINE: Record<SceneLook, { specular: number; shininess: number }> = {
  face: { specular: 0.25, shininess: 0.4 },
  laminate: { specular: 0.05, shininess: 0.1 },
  copper: { specular: 0.8, shininess: 0.7 },
  body: { specular: 0.2, shininess: 0.3 },
  wire: { specular: 0.7, shininess: 0.6 },
};

/** A number as short as it can be written without losing what matters at a board's size. */
const num = (v: number, digits = 5): string => {
  if (!Number.isFinite(v)) return '0';
  const s = v.toFixed(digits).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
};
/** A DEF name: letters, digits and underscores, not beginning with a digit, and no two alike. */
function defName(used: Set<string>, name: string): string {
  let s = name.replace(/[^A-Za-z0-9_]/g, '_');
  if (!s || /^[0-9]/.test(s)) s = `_${s}`;
  let out = s;
  for (let n = 2; used.has(out); n++) out = `${s}_${n}`;
  used.add(out);
  return out;
}
const quoted = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** A picture made smaller by whole steps (each pixel the mean of those it covers), over white where it is see-through. */
export function shrunk(t: SceneTexture, max: number): { width: number; height: number; rgb: Uint8Array } {
  const step = Math.max(1, Math.ceil(Math.max(t.width, t.height) / Math.max(1, max)));
  const width = Math.max(1, Math.floor(t.width / step)), height = Math.max(1, Math.floor(t.height / step));
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) {
      const at = ((y * step + j) * t.width + (x * step + i)) * 4, a = t.rgba[at + 3]! / 255;
      // (a pixel in a hole is see-through: it counts for nothing unless all of them are)
      if (a <= 0) continue;
      r += t.rgba[at]!; g += t.rgba[at + 1]!; b += t.rgba[at + 2]!; n++;
    }
    const o = (y * width + x) * 3;
    if (n) { rgb[o] = Math.round(r / n); rgb[o + 1] = Math.round(g / n); rgb[o + 2] = Math.round(b / n); } else { rgb[o] = rgb[o + 1] = rgb[o + 2] = 0; }
  }
  return { width, height, rgb };
}

function pixelTexture(t: SceneTexture, max: number, lines: string[], pad: string): void {
  const s = shrunk(t, max);
  lines.push(`${pad}texture PixelTexture { repeatS FALSE repeatT FALSE image ${s.width} ${s.height} 3`);
  // (its rows from the bottom up, as the standard has them; the scene's are from the top)
  for (let y = s.height - 1; y >= 0; y--) {
    const row: string[] = [];
    for (let x = 0; x < s.width; x++) { const o = (y * s.width + x) * 3; row.push(`0x${((s.rgb[o]! << 16) | (s.rgb[o + 1]! << 8) | s.rgb[o + 2]!).toString(16).toUpperCase().padStart(6, '0')}`); }
    lines.push(`${pad} ${row.join(' ')}`);
  }
  lines.push(`${pad}}`);
}

function shape(m: SceneMesh, k: number, tex: SceneTexture | undefined, max: number, lines: string[]): void {
  const s = SHINE[m.look], c = m.colour, textured = !!tex && !!m.uv;
  // (with a picture the standard has the picture for the colour; a reader that passes pictures over, as KiCad's does, shows this one)
  const diffuse = [c[0], c[1], c[2]];
  lines.push('    Shape {');
  lines.push(`      appearance Appearance {`);
  lines.push(`        material Material { diffuseColor ${diffuse.map((v) => num(v, 3)).join(' ')} ambientIntensity 0.3 specularColor ${num(s.specular, 3)} ${num(s.specular, 3)} ${num(s.specular, 3)} shininess ${num(s.shininess, 3)} transparency ${num(1 - Math.min(1, Math.max(0, c[3])), 3)} }`);
  if (textured) pixelTexture(tex!, max, lines, '        ');
  lines.push('      }');
  lines.push('      geometry IndexedFaceSet {');
  lines.push('        solid FALSE ccw TRUE normalPerVertex TRUE');
  const pts: string[] = [], nrm: string[] = [], uv: string[] = [], idx: string[] = [];
  for (let i = 0; i < m.pos.length; i += 3) {
    pts.push(`${num(m.pos[i]! * k)} ${num(m.pos[i + 1]! * k)} ${num(m.pos[i + 2]! * k)}`);
    let x = m.nrm[i] ?? 0, y = m.nrm[i + 1] ?? 0, z = m.nrm[i + 2] ?? 0;
    const l = Math.hypot(x, y, z);
    if (l > 1e-9 && Number.isFinite(l)) { x /= l; y /= l; z /= l; } else { x = 0; y = 0; z = 1; }
    nrm.push(`${num(x, 4)} ${num(y, 4)} ${num(z, 4)}`);
  }
  // (texture coordinates from the bottom left here; the scene's are from the top left)
  if (textured) for (let i = 0; i < m.uv!.length; i += 2) uv.push(`${num(m.uv![i]!)} ${num(1 - m.uv![i + 1]!)}`);
  for (let i = 0; i + 2 < m.idx.length; i += 3) idx.push(`${m.idx[i]} ${m.idx[i + 1]} ${m.idx[i + 2]} -1`);
  const block = (name: string, items: string[]) => { lines.push(`        ${name} [`); for (let i = 0; i < items.length; i += 6) lines.push(`          ${items.slice(i, i + 6).join(', ')}${i + 6 < items.length ? ',' : ''}`); lines.push('        ]'); };
  lines.push('        coord Coordinate { point ['); for (let i = 0; i < pts.length; i += 4) lines.push(`          ${pts.slice(i, i + 4).join(', ')}${i + 4 < pts.length ? ',' : ''}`); lines.push('        ] }');
  lines.push('        normal Normal { vector ['); for (let i = 0; i < nrm.length; i += 4) lines.push(`          ${nrm.slice(i, i + 4).join(', ')}${i + 4 < nrm.length ? ',' : ''}`); lines.push('        ] }');
  if (textured) { lines.push('        texCoord TextureCoordinate { point ['); for (let i = 0; i < uv.length; i += 6) lines.push(`          ${uv.slice(i, i + 6).join(', ')}${i + 6 < uv.length ? ',' : ''}`); lines.push('        ] }'); }
  block('coordIndex', idx);
  lines.push('      }');
  lines.push('    }');
}

export function writeVrml(scene: Scene3D, o: VrmlOptions = {}): Uint8Array {
  const unit = o.unit ?? 'mm', k = PER_MM[unit], max = o.maxTexture ?? 1024;
  const lines: string[] = ['#VRML V2.0 utf8', `# ${o.generator ?? 'Konium Designer'}: ${scene.name.replace(/[\r\n]/g, ' ')}`, `# Units: ${UNIT_WORDS[unit]}, from the board's origin; Z up, the board's underside at 0`, ''];
  lines.push(`WorldInfo { title ${quoted(scene.name)} info [ ${quoted(`units: ${UNIT_WORDS[unit]}`)} ] }`);
  const used = new Set<string>();
  let shapes = 0;
  for (const part of scene.parts) {
    const meshes = part.meshes.filter((m) => m.idx.length >= 3);
    if (!meshes.length) continue;
    lines.push(`DEF ${defName(used, part.name)} Transform {`);
    lines.push('  children [');
    for (const m of meshes) { shape(m, k, m.texture ? scene.textures[m.texture] : undefined, max, lines); shapes++; }
    lines.push('  ]');
    lines.push('}');
  }
  if (!shapes) throw new Error('nothing to write');
  lines.push('');
  return new TextEncoder().encode(lines.join('\n'));
}
