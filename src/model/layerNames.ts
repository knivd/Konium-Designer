/**
 * PCB layer identity. Internal ids follow Altium's V6 numbering (1 = Top … 82), which is
 * what most binary primitives carry. Mechanical layers above 16 (V7+) map to 1000 + n.
 * V7/V8 32-bit ids are converted at load and converted back at save.
 */
export type LayerId = number;

export const L = {
  TOP: 1, MID1: 2, MID30: 31, BOTTOM: 32,
  TOP_OVERLAY: 33, BOTTOM_OVERLAY: 34,
  TOP_PASTE: 35, BOTTOM_PASTE: 36,
  TOP_SOLDER: 37, BOTTOM_SOLDER: 38,
  PLANE1: 39, PLANE16: 54,
  DRILL_GUIDE: 55, KEEPOUT: 56,
  MECH1: 57, MECH16: 72,
  DRILL_DRAWING: 73, MULTI: 74,
} as const;

export const isSignal = (l: LayerId): boolean => l >= L.TOP && l <= L.BOTTOM;
export const isPlane = (l: LayerId): boolean => l >= L.PLANE1 && l <= L.PLANE16;
export const isCopper = (l: LayerId): boolean => isSignal(l) || isPlane(l);
export const isMech = (l: LayerId): boolean => (l >= L.MECH1 && l <= L.MECH16) || l > 1000;
export const mechNumber = (l: LayerId): number => (l > 1000 ? l - 1000 : l - L.MECH1 + 1);
export const mechLayer = (n: number): LayerId => (n <= 16 ? L.MECH1 + n - 1 : 1000 + n);

export function layerName(l: LayerId): string {
  if (l === L.TOP) return 'Top Layer';
  if (l === L.BOTTOM) return 'Bottom Layer';
  if (l > L.TOP && l < L.BOTTOM) return `Mid-Layer ${l - 1}`;
  if (isPlane(l)) return `Internal Plane ${l - L.PLANE1 + 1}`;
  if (isMech(l)) return `Mechanical ${mechNumber(l)}`;
  return ({
    [L.TOP_OVERLAY]: 'Top Overlay', [L.BOTTOM_OVERLAY]: 'Bottom Overlay',
    [L.TOP_PASTE]: 'Top Paste', [L.BOTTOM_PASTE]: 'Bottom Paste',
    [L.TOP_SOLDER]: 'Top Solder', [L.BOTTOM_SOLDER]: 'Bottom Solder',
    [L.DRILL_GUIDE]: 'Drill Guide', [L.KEEPOUT]: 'Keep-Out Layer',
    [L.DRILL_DRAWING]: 'Drill Drawing', [L.MULTI]: 'Multi-Layer',
  } as Record<number, string>)[l] ?? `Layer ${l}`;
}
