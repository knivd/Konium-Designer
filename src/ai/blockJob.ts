/**
 * The block job: one chip's datasheet to a circuit block as data (src/design/data.ts). The model says what each pin is joined
 * to, which parts stand about the chip and where in the datasheet it read that, in the datasheet's own words; the program
 * holds the words against the pages, checks the block, draws it and lays it out. What is wrong goes back to the model.
 */
import type { JobSpec, PageText, Picture } from './jobs';
import { MAX_PICTURES, withPictures } from './pictures';
import type { BlockData, DataGive, DataPart, DataSignal, DataStrap, DataSupply, DataTie } from '../design/data';

export interface BlockInput {
  mpn: string; maker: string; description: string;
  /** The chip's pins, as its symbol has them. */
  pins: { number: string; name: string; type: string }[];
  /** What the user wants of it, in their own words ('' for the usual use). */
  wish: string;
  title: string; pageCount: number; pages: PageText[]; pictures?: Picture[];
  /** The block so far, when it is to be put right, and what the program found wrong with it. */
  previous: string; faults: string[];
}
/** One thing the datasheet says, by the place it was read at: what the block takes from it, the page, and the page's words. */
export interface BlockFact { what: string; page: number; words: string }
export interface BlockAnswer { /** Why no block can be made of it. */ cannot: string; data: Omit<BlockData, 'id' | 'sources' | 'part'> | null; facts: BlockFact[]; /** As it was answered, for the next round. */ raw: string }

const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const list = (v: unknown, most: number): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, most).map(obj) : []);
const words = (v: unknown, most: number): string[] => (Array.isArray(v) ? v.slice(0, most).map((x) => str(x, 20)).filter(Boolean) : str(v, 20) ? [str(v, 20)] : []);
const amount = (v: unknown): number => { const n = typeof v === 'number' ? v : Number.parseFloat(str(v).replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const netName = (v: unknown): string => str(v, 40).toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);

const STEP: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, '': 1, r: 1, R: 1, k: 1e3, K: 1e3, M: 1e6 };
/** A value as it is written: "100nF", "4.7 µF", "10k", "4k7", "1M", "120 Ohm", "0.1uF". NaN where it is none. */
export function valueOf(what: string, v: unknown): number {
  if (typeof v === 'number') return v;
  const t = str(v, 30).replace(/ohms?|Ω|Ω/gi, '').replace(/F\b/, '').replace(',', '.').replace(/\s+/g, ''), m = /^(\d+(?:\.\d+)?)([pnuµμmrRkKM]?)(\d*)$/.exec(t); if (!m) return NaN;
  const cap = what === 'capacitor', step = STEP[cap && m[2] === '' ? 'x' : m[2]!]; if (step === undefined && !(cap && m[2] === '')) return NaN;
  return Number(((m[3] ? Number(`${m[1]}.${m[3]}`) : Number(m[1])) * (step ?? 1)).toPrecision(6));
}

const SYSTEM = `You are a senior electronics engineer. You get one chip's datasheet and its pins, and you make a circuit block of it: the chip with the few parts it needs, ready to be joined to others by named nets. A program draws the block, checks it and asks a person to compare it with the datasheet, so say for every fact where it stands.

What you give:
- "supplies": what feeds it. "net" is the rail's name by its volts: 3V3 where its range takes 3.3 V (3.135 to 3.465), else 5V or 1V8; VIN for a regulator's input, BAT for a chip that stands on a lithium cell. All pins of one rail in one entry (VDD and VDDIO both on 3V3), with the range that suits all of them: the recommended operating conditions, never the absolute maximum. "mean_mA" is what it takes in normal use, "peak_mA" the most at any moment, what its outputs give included.
- "gives": only for a linear regulator or a reference: the rail it makes, its volts and tolerance, the most it gives, its dropout in volts at that current, and its degrees a watt (junction to ambient).
- "ground": every ground pin, the exposed pad too where it is to be soldered to ground.
- "signals": the pins other blocks are joined to. "kind": input (into the chip), output, both (a data line, a line several chips share), line (a wire that leaves the board or an analogue path). "wants" says what the microcontroller's pin must be able to do: i2c.scl, i2c.sda, spi.sck, spi.mosi, spi.miso, uart.tx (the microcontroller sends on it), uart.rx, i2s.bclk, i2s.lrclk, i2s.data, adc, or pin (any digital one); leave it out for what no microcontroller drives or reads. The names I2C_SCL, I2C_SDA, SPI_SCK, SPI_MOSI, SPI_MISO, UART_TX, UART_RX are fixed; others are short and say what they are for, starting with the chip's job: MOTION_INT, LIGHT_READY. "spare": why the pin may stay open when nobody uses it, only where the datasheet or its kind (an output) allows that. "loose": true where the block holds the pin at a level itself, so that nothing need be joined.
- "ties": pins joined for good to a rail, to GND or to a net of the block's own (a bypass, a charge pump). A pin that chooses the interface or a mode is tied to what the usual use asks.
- "choices": a pin whose level is worth choosing, such as an address pin: "sides" with what each is called and where the pin goes then; "add" is how much higher the I2C address is on that side.
- "parts": capacitors, resistors and ferrite beads about the chip, with the values the datasheet asks for: bypass capacitors at every supply pin, what a reset, a bypass pin or an open-drain output needs. "a" and "b" are the nets of its two ends, "near" the chip's pin it must stand by. "volts" only where more is needed than its rail's.
- "open": pins that stay unconnected, and where the datasheet says so.
- "i2c": its lowest address as 7 bits, its fastest clock, and the rail its pull-ups belong on ("" if none of its rails is the bus's). Never add the I2C pull-ups yourself: the program does, once for the whole bus.
- "heat": "feels" for a thermometer or a sensor that heat disturbs, "hot" for what warms its neighbours, else "".
- "mind": at most four short things its user must know that no drawing shows.

Rules:
- Every pin of the list is in exactly one of supplies, gives, ground, signals, ties, choices or open. Use the pins' numbers as they are listed.
- Take facts from the datasheet's pages, never from memory. "page" is the number after "=== Page"; "words" are the page's own words, copied exactly, 3 to 12 of them, that show it. A value you choose yourself because the datasheet leaves it open (100 nF by a supply pin) has page 0 and words "".
- Where the chip can do more than one thing (I2C or SPI), do what the user asks for; without a wish take I2C before SPI, and the plainest use.
- No block, and "cannot" in a sentence, when the chip needs what this can't hold: an inductor or a switching converter, a battery charger, a crystal, a transformer, a radio's antenna match, a microcontroller or a processor, mains voltage, more than 60 V, or a part a person's life hangs on; or when the pages don't show how it is used.
- "title" says what it is for in a few words, "does" in a sentence with its address and limits, "what" its supply range and interface.
- When faults are given, the program found them in your last block: put every one right and send the whole block again.

Reply with JSON only, in this shape:
{"cannot": "", "title": "Air pressure, I2C", "does": "Measures the air's pressure to 1 hPa over I2C at address 0x76 or 0x77.", "what": "1.71 to 3.6 V, I2C",
 "supplies": [{"net": "3V3", "pins": ["8", "6"], "min": 1.71, "max": 3.6, "mean_mA": 0.04, "peak_mA": 0.8, "about": "3.3 V", "page": 8, "words": "Supply Voltage Internal Domains VDD 1.71 1.8 3.6 V"}],
 "gives": [], "ground": ["1", "7"],
 "signals": [{"net": "I2C_SCL", "pins": ["4"], "kind": "input", "wants": "i2c.scl", "about": "I2C clock", "spare": "", "loose": false, "page": 38, "words": "SCK SCL serial clock"}],
 "ties": [{"pin": "2", "to": "3V3", "why": "High: it listens to I2C, not SPI", "page": 32, "words": "If CSB is connected to VDDIO, the I2C interface is active"}],
 "choices": [{"name": "sdo", "label": "Address pin SDO", "pin": "5", "sides": [{"is": "low", "to": "GND"}, {"is": "high", "to": "3V3", "add": 1}], "page": 32, "words": "Connecting SDO to GND results in slave address"}],
 "parts": [{"ref": "C1", "what": "capacitor", "value": "100nF", "a": "3V3", "b": "GND", "near": "8", "why": "At VDD", "page": 38, "words": "recommended value for C1, C2 is 100 nF"}],
 "open": [], "i2c": {"address": "0x76", "khz": 400, "pull": "3V3"}, "heat": "feels", "mind": [{"text": "Keep the hole in its lid clear.", "page": 0, "words": ""}]}`;

export const BLOCK: JobSpec<BlockInput, BlockAnswer> = {
  kind: 'block',
  version: 1,
  role: 'text',
  roleOf: (i) => (i.pictures?.length ? 'vision' : 'text'),
  maxTokens: 16000,
  effort: 'medium',
  size: (i) => (i.wish?.length ?? 0) + (i.previous?.length ?? 0) + (i.pages ?? []).reduce((n, p) => n + (p.text?.length ?? 0), 0),
  blank: { mpn: '', maker: '', description: '', pins: [], wish: '', title: '', pageCount: 5000, pages: [], previous: '', faults: [] },
  messages(i) {
    const pins = (Array.isArray(i.pins) ? i.pins : []).slice(0, 200).map((p) => `${str(p?.number, 12)} ${str(p?.name, 60)}${str(p?.type, 20) ? ` (${str(p?.type, 20)})` : ''}`); if (!str(i.mpn) || !pins.length) throw new Error('No part to make a block of');
    const wish = str(i.wish, 1000), previous = str(i.previous, 30000), faults = (Array.isArray(i.faults) ? i.faults : []).slice(0, 40).map((f) => `- ${str(f, 500)}`);
    const text = [`The chip: ${str(i.mpn, 60)}${str(i.maker, 60) ? `, ${str(i.maker, 60)}` : ''}${str(i.description, 300) ? `: ${str(i.description, 300)}` : ''}`, `Its pins, number and name:\n${pins.join('\n')}`, wish ? `What the user wants of it:\n${wish}` : '',
      `Its datasheet (${str(i.title, 200) || 'given by the user'}, ${Number(i.pageCount) || '?'} pages; the pages that matter):\n\n${(Array.isArray(i.pages) ? i.pages : []).map((p) => `=== Page ${Math.round(Number(p?.page)) || '?'} ===\n${str(p?.text, 20000)}`).join('\n\n')}`,
      previous ? `Your block so far:\n${previous}` : '', faults.length ? `What the program found wrong with it:\n${faults.join('\n')}` : ''].filter(Boolean).join('\n\n');
    return [{ role: 'system', content: SYSTEM }, { role: 'user', content: withPictures(text, i.pictures?.slice(0, MAX_PICTURES)) }];
  },
  check(answer, i) {
    // (the Konium service checks an answer before it sends it, and the app checks it again: one that has been through here is read from the words it was made of)
    const given = obj(answer), a = given.data && typeof given.raw === 'string' ? obj(JSON.parse(given.raw)) : given;
    const cannot = str(a.cannot, 1500), facts: BlockFact[] = [], raw = JSON.stringify({ ...a, cannot: undefined }), most = i.pageCount || 5000;
    if (cannot) return { cannot, data: null, facts, raw: '' };
    /** Where a fact is from, as a block says it; the words are kept for holding them against the page. */
    const from = (o: Record<string, unknown>, what: string): string => { const n = Math.round(amount(o.page)), page = n >= 1 && n <= most ? n : 0; facts.push({ what: what.slice(0, 300), page, words: page ? str(o.words, 300) : '' }); return page ? `sheet, page ${page}` : 'rule'; };
    const volts = (v: number): string => `${Number(v.toPrecision(4))} V`, milli = (v: unknown): number => { const n = amount(v); return Number.isFinite(n) ? Number((n / 1000).toPrecision(6)) : 0; };
    const supplies = list(a.supplies, 8).map((s): DataSupply => { const net = netName(s.net), min = amount(s.min), max = amount(s.max), mean = milli(s.mean_mA), peak = Math.max(mean, milli(s.peak_mA)); return { net, pins: words(s.pins, 60), min, max, mean, peak, about: str(s.about, 120) || net, from: from(s, `${net} takes ${volts(min)} to ${volts(max)}`) }; });
    const gives = list(a.gives, 3).map((g): DataGive => { const net = netName(g.net), v = amount(g.volts); return { net, pins: words(g.pins, 20), volts: v, tol: Math.min(20, Math.max(0, amount(g.tolerance) || 0)), amps: milli(g.max_mA), of: netName(g.of), drop: Math.max(0, amount(g.drop) || 0), ja: amount(g.c_per_w) || 0, about: str(g.about, 120) || net, from: from(g, `It gives ${volts(v)}, at most ${Number(amount(g.max_mA).toPrecision(4))} mA`) }; });
    const kinds = ['input', 'output', 'both', 'line'];
    const signals = list(a.signals, 120).map((s): DataSignal => { const net = netName(s.net), pins = words(s.pins ?? s.pin, 20), kind = (kinds.includes(str(s.kind)) ? str(s.kind) : 'both') as DataSignal['kind'], wants = str(s.wants, 20).toLowerCase(), about = str(s.about, 160) || net, spare = str(s.spare, 200); return { net, pins, kind, ...(/^(i2c\.(scl|sda)|spi\.(sck|mosi|miso)|uart\.(tx|rx|de|cts|rts)|i2s\.(bclk|lrclk|data)|adc|pin)$/.test(wants) ? { wants } : {}), about, ...(spare ? { spare } : {}), ...(s.loose === true ? { loose: true } : {}), from: from(s, `Pin ${pins.join(', ')} is ${net}: ${about}`) }; });
    const ties = list(a.ties, 120).map((t): DataTie => { const pin = str(t.pin, 12), to = netName(t.to), why = str(t.why, 300); return { pin, to, why, from: from(t, `Pin ${pin} goes to ${to}${why ? `: ${why}` : ''}`) }; });
    const straps = list(a.choices, 6).map((c, k): DataStrap => { const pin = str(c.pin, 12), label = str(c.label, 120) || `Pin ${pin}`, sides = list(c.sides, 4).map((s) => { const to = str(s.to, 40).toLowerCase() === 'open' ? 'open' : netName(s.to), add = amount(s.add); return { is: str(s.is, 40) || to, to, ...(Number.isInteger(add) && add ? { add } : {}) }; }); return { name: str(c.name, 20).toLowerCase().replace(/[^a-z0-9]/g, '') || `choice${k + 1}`, label, pin, choices: sides, from: from(c, `${label}: ${sides.map((s) => `${s.is} to ${s.to}`).join(', ')}`) }; });
    const parts = list(a.parts, 40).map((p, k): DataPart => { const what = (['capacitor', 'resistor', 'ferrite'].includes(str(p.what)) ? str(p.what) : 'capacitor') as DataPart['what'], ref = /^(C|R|FB)\d{1,3}$/.test(str(p.ref)) ? str(p.ref) : `${what === 'capacitor' ? 'C' : what === 'resistor' ? 'R' : 'FB'}${k + 1}`, over = amount(p.volts), why = str(p.why, 300), one = netName(p.a), two = netName(p.b); return { ref, what, value: valueOf(what, p.value), ...(over > 0 ? { volts: over } : {}), a: one, b: two, ...(str(p.near, 12) ? { near: str(p.near, 12) } : {}), why: why || `${str(p.value, 20)} from ${one} to ${two}`, from: from(p, `${ref}, ${str(p.value, 20)}, from ${one} to ${two}${why ? `: ${why}` : ''}`) }; });
    const open = list(a.open, 120).map((o): DataTie => { const pin = str(o.pin, 12), why = str(o.why, 300) || 'Stays open'; return { pin, to: '', why, from: from(o, `Pin ${pin} stays open: ${why}`) }; });
    const bus = obj(a.i2c), addr = typeof bus.address === 'number' ? bus.address : Number(str(bus.address, 10)), pull = netName(bus.pull);
    const data: BlockAnswer['data'] = {
      title: str(a.title, 60).replace(/\s+/g, ' ') || i.mpn, does: str(a.does, 400), what: str(a.what, 120), supplies, ...(gives.length ? { gives } : {}), ground: words(a.ground, 80), signals, ties, ...(straps.length ? { straps } : {}), parts, open,
      ...(Number.isInteger(addr) && addr > 0 ? { i2c: { address: addr, khz: amount(bus.khz) || 400, ...(pull ? { pull } : {}) } } : {}), ...(a.heat === 'feels' || a.heat === 'hot' ? { heat: a.heat } : {}),
      mind: list(a.mind, 6).map((m) => ({ text: str(m.text, 300), from: from(m, str(m.text, 300)) })).filter((m) => m.text),
    };
    if (!supplies.length && !signals.length) throw new Error('it holds no block and no reason');
    return { cannot: '', data, facts, raw };
  },
};
