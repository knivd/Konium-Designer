import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { boardScene } from '../src/formats/scene3d';
import { metalColour, pictureMesh } from '../src/render/gl3d/boardPicture';
import { STUDIO_FS, STUDIO_VS } from '../src/render/gl3d/studio';
import { BOARD_PICTURE } from '../src/app/boardPictureDialog';
import { commands } from '../src/core/commands';
import '../src/app/commands';

/**
 * 26.236 (R26): a picture of the board, drawn by the studio renderer. What can be held without a
 * graphics card: which surfaces are taken for metal, how a scene's meshes are handed to the
 * renderer (the faces with their pictures and as the ground the parts' shadows fall on), and
 * where the picture is offered. (The picture itself is drawn and measured in the browser run.)
 */
describe('a picture of the board (26.236)', () => {
  it('takes bright greys and golds for metal, and the colours of plastic for plastic', () => {
    for (const c of [[0.8, 0.8, 0.82], [0.75, 0.75, 0.75], [0.83, 0.66, 0.3], [0.85, 0.65, 0.2], [0.72, 0.45, 0.2]]) expect(metalColour(c), c.join()).toBe(true);
    for (const c of [[0.25, 0.25, 0.27], [0.1, 0.1, 0.1], [0.78, 0.72, 0.52], [0.9, 0.2, 0.2], [0.1, 0.4, 0.2], [0.95, 0.9, 0.8], [0.2, 0.3, 0.8]]) expect(metalColour(c), c.join()).toBe(false);
  });

  it('hands the renderer the faces with their pictures as the ground shadows fall on, plating as metal, bodies by their colour', async () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const tex = { width: 2, height: 2, rgba: new Uint8Array(16).fill(255) };
    const scene = await boardScene(doc, { textures: { top: tex, bottom: tex } });
    const board = scene.parts[0]!.meshes.map((m) => pictureMesh(m, 'Demo PCB', true));
    expect(board.map((m) => [m.texture, m.receives, m.ground, !!m.uv])).toEqual([['top', 'above', true, true], ['bottom', 'below', true, true], [undefined, undefined, true, false], [undefined, undefined, true, false]]);
    expect(board[3]!.material!.metal).toBeGreaterThan(0.8);
    expect(board[2]!.material!.metal).toBe(0);
    // The faces' own sheen is not a metal's
    expect(board[0]!.material).toMatchObject({ metal: 0 });
    expect(board[0]!.material!.spec).toBeGreaterThan(board[2]!.material!.spec);
    // Without a picture a face is its plain colour, still the ground
    const plain = pictureMesh(scene.parts[0]!.meshes[0]!, 'Demo PCB', false);
    expect([plain.texture, plain.uv, plain.receives]).toEqual([undefined, null, 'above']);
    // A part's meshes cast (they are not ground) and take their material from their colour
    const parts = scene.parts.slice(1).flatMap((p) => p.meshes.map((m) => pictureMesh(m, p.name, false)));
    expect(parts.every((m) => !m.ground && !m.receives)).toBe(true);
    expect(parts.some((m) => m.material!.metal > 0.8)).toBe(true);     // the header's pins
    expect(parts.some((m) => m.material!.metal === 0)).toBe(true);    // its plastic
    expect(new Set(parts.map((m) => m.key))).toEqual(new Set(['J1', 'C1', 'U1', 'C2']));
  });

  it('the studio shader takes a face\'s picture for its colour and leaves its holes out', () => {
    expect(STUDIO_VS).toContain('in vec2 aUv');
    expect(STUDIO_FS).toContain('uniform int uTex; uniform sampler2D uSampler;');
    expect(STUDIO_FS).toMatch(/if \(uTex == 1\) \{ vec4 t = texture\(uSampler, vUv\); if \(t\.a < 0\.5\) discard;/);
  });

  it('is File › Export › 3D Picture, in the window the enclosure\'s pictures use, with the sides of a board', () => {
    expect(commands.get('file.exportPicture3d')?.label).toBe('3D Picture');
    expect(BOARD_PICTURE.title).toBe('Picture of the Board');
    expect(BOARD_PICTURE.views.map((v) => v[0])).toEqual(['iso', 'top', 'under', 'front', 'back', 'left', 'right']);
    expect(BOARD_PICTURE.views.map((v) => v[1])).toEqual(['Isometric', 'Top', 'Bottom', 'Front', 'Back', 'Left', 'Right']);
    expect(BOARD_PICTURE.view).toBe('iso');
  });
});
