/**
 * 26.210: the 3D view's light is on the eye's side of the board, so that the bottom side seen from
 * below is lit as the top side seen from above (the light came from above only: from a report).
 */
import { describe, expect, it } from 'vitest';
import { FS, LIGHT_TURN, lightUnder } from '../src/render/gl3d/Viewer3D';

/** The shader's light on a face, worked here as the shader works it (its two lamps and the light from all round). */
function lit(n: [number, number, number], under: number): number {
  const side = 1 - 2 * under;
  const unit = (v: number[]) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const l1 = unit([-0.35, -0.5, side]), l2 = unit([0.6, 0.45, 0.5 * side]);
  return 0.36 + 0.52 * Math.max(dot(n, l1), 0) + 0.22 * Math.max(dot(n, l2), 0);
}

describe('the 3D view lights the side that is looked at', () => {
  it('has the light above with the eye above, below with the eye below, turning over at the edge', () => {
    expect(lightUnder(1)).toBe(0);
    expect(lightUnder(LIGHT_TURN)).toBe(0);
    expect(lightUnder(0)).toBe(0.5);
    expect(lightUnder(-LIGHT_TURN)).toBe(1);
    expect(lightUnder(-1)).toBe(1);
    // No jump on the way over
    for (let z = -0.2; z < 0.2; z += 0.01) expect(Math.abs(lightUnder(z + 0.01) - lightUnder(z))).toBeLessThan(0.05);
  });
  it('lights the bottom face from below as much as the top face from above', () => {
    const top = lit([0, 0, 1], lightUnder(1)), bottom = lit([0, 0, -1], lightUnder(-1));
    expect(bottom).toBeCloseTo(top, 9);
    expect(top).toBeGreaterThan(0.85);
    // As it was: the bottom face under a light from above had only the light from all round
    expect(lit([0, 0, -1], 0)).toBeCloseTo(0.36, 9);
    // A wall of the board or of a part is lit the same from either side
    expect(lit([1, 0, 0], 1)).toBeCloseTo(lit([1, 0, 0], 0), 9);
  });
  it('is what the shader does', () => {
    expect(FS).toContain('uniform float uUnder');
    expect(FS).toContain('float side = 1.0 - 2.0 * uUnder;');
    expect(FS).toContain('normalize(vec3(-0.35, -0.5, side))');
    expect(FS).toContain('normalize(vec3(0.6, 0.45, 0.5 * side))');
    expect(FS).toContain('0.36 + 0.52 * max(dot(n, l1), 0.0) + 0.22 * max(dot(n, l2), 0.0)');
  });
});
