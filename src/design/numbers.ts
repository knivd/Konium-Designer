/**
 * Makers' part numbers for what the blocks take by its value: resistors, capacitors, lamps, headers and screw terminals. Each
 * was read on its maker's own page (private/blocks/passives.md says which and when); what is not here has no number, and the
 * bill says so. Any part of the same value, size and rating does as well.
 */
import type { Passive } from './block';

export interface Buy { maker: string; mpn: string }
const YAGEO = 'Yageo', SAMSUNG = 'Samsung Electro-Mechanics', WURTH = 'Würth Elektronik';

/** A resistance as Yageo's numbers have it: the letter stands for the decimal point, no zero after it (1K2, 60R4, 10K, 549R). */
export function resistanceCode(r: number): string {
  const [n, l] = r >= 1e6 ? [r / 1e6, 'M'] as const : r >= 1e3 ? [r / 1e3, 'K'] as const : [r, 'R'] as const, t = String(Number(n.toPrecision(4)));
  return t.includes('.') ? t.replace('.', l) : t + l;
}
/** RC series, 1%, 7 inch reel: every E24 and E96 value from 1 Ohm to 10 MOhm. */
const resistor = (r: number, pkg: string): Buy | null => (/^(0402|0603|0805|1206)$/.test(pkg) && r >= 1 && r <= 10e6 && String(Number(r.toPrecision(3))) === String(Number(r.toPrecision(9))) ? { maker: YAGEO, mpn: `RC${pkg}FR-07${resistanceCode(r)}L` } : null);

/** Farads, size, dielectric and volts of the parts chosen, all in production when they were read. */
const CAPS: [number, string, 'X7R' | 'X5R' | 'C0G', number, string, string?][] = [
  [6.8e-12, '0603', 'C0G', 50, 'CL10C6R8CB8NNWC'], [8.2e-12, '0603', 'C0G', 50, 'CL10C8R2CB8NNWC'], [15e-12, '0603', 'C0G', 50, 'CL10C150JB8NNNC'], [56e-12, '0603', 'C0G', 50, 'CL10C560JB8NNNC'], [75e-12, '0603', 'C0G', 50, 'CC0603JRNPO9BN750', YAGEO], [100e-12, '0603', 'C0G', 50, 'CL10C101JB8NNNC'],
  [4.7e-9, '0603', 'X7R', 100, 'CL10B472KC8NNNC'], [10e-9, '0603', 'X7R', 50, 'CL10B103KB8NNNC'], [22e-9, '0603', 'X7R', 50, 'CL10B223KB8NNNC'], [100e-9, '0603', 'X7R', 50, 'CL10B104KB8NNNC'], [100e-9, '0603', 'X7R', 100, 'CL10B104KC8NNNC'],
  [1e-6, '0603', 'X7R', 16, 'CL10B105KO8NNNC'], [1e-6, '0805', 'X7R', 50, 'CL21B105KBFNNNE'], [2.2e-6, '0805', 'X7R', 25, 'CL21B225KAFNNWE'], [2.2e-6, '1210', 'X7R', 100, 'CL32B225KCJSNNE'], [4.7e-6, '0805', 'X7R', 25, 'CL21B475KAFNNNE'],
  [10e-6, '1206', 'X5R', 50, 'CL31A106KBHNNNE'], [22e-6, '0805', 'X5R', 25, 'CL21A226MAYNNNE'], [22e-6, '1206', 'X5R', 25, 'CL31A226KAHNNNE'], [22e-6, '1210', 'X5R', 25, 'CL32A226KAJNNNE'], [47e-6, '1210', 'X5R', 16, 'CL32A476KOJNNNE'],
];
/** The part of that value and size whose dielectric is as asked and whose volts are the least that do. */
const capacitor = (c: number, pkg: string, diel: string, volts: number): Buy | null => {
  const k = CAPS.filter((x) => Math.abs(x[0] / c - 1) < 0.005 && x[1] === pkg && x[2] === diel && x[3] >= volts).sort((a, b) => a[3] - b[3])[0]; return k ? { maker: k[5] ?? SAMSUNG, mpn: k[4] } : null;
};
/** Lamps of 0603, with the volts they take at 20 mA: green is the yellowish one of 570 nm, which 3.3 V can light. */
const LAMPS: Record<string, string> = { Red: '150060RS75000', Green: '150060VS75000', Yellow: '150060YS75000', Blue: '150060BS75000' };
/** Aluminium cans by value and size, and the volts they stand. */
const CANS: Record<string, [string, number]> = { '47u Can 6.3x7.7': ['EEEHA1H470XP', 50], '47u Can 8x10.2': ['EEEHA1H470UP', 50], '1000u Can 10x10.2': ['EEEFK1A102P', 10] };
/** Shunts and sense resistors of 1 W in 2512. */
const SHUNTS: Record<string, Buy> = { 0.015: { maker: 'Vishay', mpn: 'WSL2512R0150FEA' }, 0.2: { maker: YAGEO, mpn: 'RL2512FK-070R2L' } };

/** What to buy for a part given by its value, or null where nothing was looked up. */
export function buyOf(p: Passive): Buy | null {
  if ('r' in p && p.r < 1) return (p.pkg === '2512' && SHUNTS[p.r]) || null;
  if ('r' in p) return !p.tol || p.tol === '1%' ? resistor(p.r, p.pkg ?? '0603') : null;
  if ('c' in p) return capacitor(p.c, p.pkg ?? '0603', p.diel ?? 'X7R', p.volts);
  if ('led' in p) return LAMPS[p.led] && (p.pkg ?? '0603') === '0603' ? { maker: WURTH, mpn: LAMPS[p.led]! } : null;
  if ('bead' in p) return null;
  if (p.can) { const c = CANS[`${p.value} ${p.can}`]; return c && (p.volts ?? 0) <= c[1] ? { maker: 'Panasonic', mpn: c[0] } : null; }
  const pins = /^HDR1X(\d+)$/.exec(p.pkg ?? ''); if (pins && Number(pins[1]) <= 40) return { maker: WURTH, mpn: `6130${pins[1]!.padStart(2, '0')}11121` };
  return p.pkg === 'Screw Terminal 5.08 mm 2' ? { maker: 'Phoenix Contact', mpn: '1715721' } : null;
}
