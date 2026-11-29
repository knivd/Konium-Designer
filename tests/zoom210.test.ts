/**
 * 26.210: zooming by dragging, as the desktop software has it in its schematic and PCB editors.
 * With the wheel held down, or with Ctrl and the right button, the mouse moved forward zooms in
 * and moved back zooms out; the right button alone pans as before. (The wheel's button used to
 * pan like the right one.)
 */
import { describe, expect, it } from 'vitest';
import { ZOOM_DRAG_PX, chordZooms, dragZoomFactor, dragZooms } from '../src/render/dragZoom';
import { Camera } from '../src/render/Camera';
import { GUIDE_CHAPTERS } from '../src/help/guide';

describe('zooming by dragging (26.210)', () => {
  it('the wheel\'s button zooms; the right button pans, and zooms with Ctrl held; the left button does neither', () => {
    expect([dragZooms(1, false), dragZooms(1, true)]).toEqual([true, true]);
    expect([dragZooms(2, false), dragZooms(2, true)]).toEqual([false, true]);
    expect([dragZooms(0, false), dragZooms(0, true)]).toEqual([false, false]);
  });

  it('the right button held and then the left with it zooms while both are down, and no other pair does', () => {
    // (buttons as a pointer event gives them: 1 the left, 2 the right, 4 the wheel's)
    expect(chordZooms(2, 3)).toBe(true);
    expect(chordZooms(2, 2)).toBe(false);
    expect(chordZooms(2, 6)).toBe(false);
    // A drag begun with the left button is the left button's (a move, a box), whatever is pressed after
    expect(chordZooms(0, 3)).toBe(false);
    expect(chordZooms(1, 7)).toBe(false);
  });

  it('forward zooms in, back zooms out, a step of Preferences\' zoom for each stretch of travel, and the same whatever the pace', () => {
    const step = 1.12;
    expect(dragZoomFactor(ZOOM_DRAG_PX, step)).toBeCloseTo(step, 12);
    expect(dragZoomFactor(-ZOOM_DRAG_PX, step)).toBeCloseTo(1 / step, 12);
    expect(dragZoomFactor(0, step)).toBe(1);
    // (a hundred pixels forward: about twice as near)
    expect(dragZoomFactor(100, step)).toBeGreaterThan(1.9);
    expect(dragZoomFactor(100, step)).toBeLessThan(2.2);
    // (in one move or in many, there and back)
    let k = 1;
    for (const dy of [3, 7, -2, 11, 1, 30, -50]) k *= dragZoomFactor(dy, step);
    expect(k).toBeCloseTo(1, 12);
    expect(dragZoomFactor(40, step) * dragZoomFactor(60, step)).toBeCloseTo(dragZoomFactor(100, step), 12);
  });

  it('the point where the button went down stays under it as the view zooms', () => {
    const cam = new Camera();
    cam.width = 800; cam.height = 600;
    const at = { x: 250, y: 410 }, before = cam.toWorld(at), scale0 = cam.scale;
    for (const dy of [5, 12, 40, -8]) cam.zoomAt(at, dragZoomFactor(dy, 1.12));
    const after = cam.toWorld(at);
    expect(cam.scale / scale0).toBeCloseTo(dragZoomFactor(49, 1.12), 9);
    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(1e-3 * Math.max(1, Math.abs(before.x) + Math.abs(before.y)));
  });

  it('the guide says so, and no longer says that the wheel\'s button pans', () => {
    const all = JSON.stringify(GUIDE_CHAPTERS);
    expect(all).toContain('Hold the wheel down and move the mouse');
    expect(all).toContain('Ctrl+right-drag');
    expect(all).not.toContain('Middle-drag');
    expect(all).not.toContain('right or middle mouse button');
    expect(all).toContain('press the left with it');
  });
});
