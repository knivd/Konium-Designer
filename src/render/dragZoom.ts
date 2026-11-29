/**
 * Zooming by dragging, as the desktop software has it in its schematic and PCB editors: with the
 * wheel held down, or with Ctrl and the right button, or with the right button held and then the
 * left with it, the mouse moved forward zooms in and moved back zooms out. Shared by the 2D viewport
 * and the 3D view.
 */

/** How far the mouse travels, in pixels, for one step of zoom (Preferences' zoom step) while it zooms by dragging. */
export const ZOOM_DRAG_PX = 16;
/**
 * The zoom of a drag with the wheel held down (or with Ctrl and the right button), as the desktop software has it:
 * the mouse moved forward (up the screen, `dy` > 0) zooms in, moved back zooms out.
 */
export const dragZoomFactor = (dy: number, step: number): number => Math.pow(step, dy / ZOOM_DRAG_PX);
/** Which drag a button starts: the wheel's button zooms, the right button pans, or zooms with Ctrl held. */
export const dragZooms = (button: number, ctrl: boolean): boolean => button === 1 || (button === 2 && ctrl);
/**
 * The third way: a drag begun with the right button zooms while the left button is held with it (`buttons`: the
 * buttons down now, as a pointer event gives them: 1 the left, 2 the right). Let the left go and it pans again.
 */
export const chordZooms = (button: number, buttons: number): boolean => button === 2 && (buttons & 3) === 3;
