/** What is read off a drawn schematic page, in sheet units (10 mil, y upwards), before it becomes a document. */
import type { Vec2 } from '../core/geom';
import type { Stroke } from './ink';

export interface TextRead { text: string; at: Vec2; angle: number; size: number; width: number; color: number; font: string; bold: boolean; italic: boolean }
/** `at`: the end that connects; `dir`: the way it points away from the body (0 right, 1 up, 2 left, 3 down). */
export interface PinRead { at: Vec2; dir: number; length: number; number: string; name: string; /** As they stand in the drawing. */ numberText: TextRead | null; nameText: TextRead | null; showNumber: boolean; showName: boolean; /** Its number is not in the drawing. */ assumed: boolean; /** And the number it has now is a guess by where it stands. */ guessed?: boolean; color: number; width?: number }
export interface PartRead { /** Pins that are only written beside it, as words: hidden pins on a net. */ supplies?: { number: string; name: string; net: string }[]; designator: string; /** The component it is one part of, where the PDF says so (U3 for U3F). */ whole?: string; /** The drawing names it nowhere. */ unnamed: boolean; desText: TextRead | null; value: string; valueText: TextRead | null; /** Other text of its own (a package, a tolerance). */ notes: TextRead[]; shapes: Stroke[]; texts: TextRead[]; pins: PinRead[]; box: Box }
export interface PowerRead { at: Vec2; dir: number; name: string; text: TextRead | null; ground: boolean; shapes: Stroke[] }
export interface PortRead { at: Vec2; dir: number; name: string; text: TextRead; reach: number; height: number; /** Its name stands inside its outline. */ boxed: boolean; /** A mark for another page of a flat design, not a port of a sheet. */ offpage: boolean; arrow: 'none' | 'in' | 'out' | 'both'; fill: number | null; color: number; shapes: Stroke[] }
export interface LabelRead { at: Vec2; quarter: number; text: TextRead }
/** A box that stands for another sheet. `side`: 0 left, 1 right, 2 top, 3 bottom. */
export interface SheetRead { /** The read page it stands for, when its name or its file is in that page's title block. */ child?: number; box: Box; name: string; file: string; nameText: TextRead | null; fileText: TextRead | null; entries: { at: Vec2; side: number; name: string; text: TextRead }[]; shape: Stroke; others: Stroke[] }
export interface WireRead { a: Vec2; b: Vec2; color: number; width: number; bus: boolean }
export interface Doubt { at: Vec2; what: string; /** What to look at: a word for the list. */ kind: 'part' | 'pin' | 'net' | 'text' | 'drawing' }
export interface PageRead {
  page: number; width: number; height: number;
  /** Sheet units for one point of the page. */
  scale: number; /** Where the grid's first lines cross, and whether the drawing keeps to a grid. */ origin: Vec2; grid: boolean; /** Where the page lies on the sheet: a point of the page times `k`, then moved. */ place: { k: number; x: number; y: number };
  wires: WireRead[]; /** From a wire's end into a bus. */ entries: { a: Vec2; b: Vec2; color: number }[]; dots: (Vec2 & { r: number; color: number })[]; parts: PartRead[]; powers: PowerRead[]; ports: PortRead[]; labels: LabelRead[]; sheets: SheetRead[]; shapes: Stroke[]; texts: TextRead[]; /** Marks for a pin left open. */ crosses: (Vec2 & { color: number; r: number })[]; doubts: Doubt[];
  /** The paper's colour. */
  ground: number;
  /** Where pictures lie on it (they aren't redrawn). */
  images: Box[]; /** What of `shapes` and `texts` is its border and title block. */ border: { shapes: Set<Stroke>; texts: Set<TextRead> };
  /** The words of its frame and title block. */
  frame: string[];
  /** It has no schematic on it (a cover, a list, a layout). */
  empty: boolean;
}
export interface Box { x0: number; y0: number; x1: number; y1: number }
