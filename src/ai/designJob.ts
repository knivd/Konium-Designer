/**
 * The Design Builder's job: what somebody wants, in their own words, to a list of circuit blocks with their choices and the
 * nets that join them. The model picks and joins; it draws nothing and works nothing out: values, supplies, pins and the sheet
 * are the program's (src/design/compose.ts), which sends back what is wrong with a list until it holds together.
 */
import type { JobSpec } from './jobs';
import type { Ask } from '../design/compose';
import { catalogue } from '../design/catalogue';

export interface Question { ask: string; choices: string[]; why: string }
export interface DesignInput {
  /** What is wanted, in the user's words. */
  brief: string;
  /** The model's questions and what was answered ('' for one left open). */
  answers: { ask: string; answer: string }[];
  /** The list so far (JSON), when it is to be changed or put right. */
  previous: string;
  /** What the program found wrong with it. */
  faults: string[];
  /** What the user wants changed. */
  change: string;
  /** The user's own blocks, as the catalogue tells of its own ('' for none). */
  own?: string;
}
export interface DesignAnswer {
  reply: string; questions: Question[];
  /** Why it can't or mustn't be built as asked; nothing is drawn then. */
  cannot: string;
  name: string; /** The board's size where the user gave one, mm (0: as small as it fits). */ board: { w: number; h: number }; assumed: string[]; missing: { what: string; why: string }[]; uses: Ask[];
}
const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const list = (v: unknown, most: number): unknown[] => (Array.isArray(v) ? v.slice(0, most) : []);
export const MAX_BRIEF = 6000, MAX_USES = 60, MAX_OWN = 16000;

/** How the blocks are joined, and how they are chosen: told to the model here, and to an agent by the command-line tool (src/cli/make.ts). */
export const HOW_JOINED = `How blocks are joined:
- Blocks are joined where their nets have the same name. "nets" renames a block's own net to the design's: {"VIN": "12V"} feeds the block's VIN from the rail 12V. A net you don't rename keeps its own name.
- A supply is named after its volts by the block that gives it: VBUS from USB, 5V, 12V or 24V from dc-in, 3V3 or 5V from a converter, BAT from the charger, VSYS from power-share. Each rail has exactly one source. Every VIN, VLOAD and VBUS a block needs must be the name of a rail that some block gives. GND is joined by itself.
- A microcontroller's pins are its nets: {"PA2": "UART_TX", "PA3": "UART_RX"} joins its pin PA2 to the net UART_TX. Name only the pins you use. In brackets the catalogue says what a pin can do: a net that wants can.tx needs a pin with can1.tx; [any] can be any digital signal; adc is an analogue input. The two or three signals of one bus go to the same port (usart2.tx with usart2.rx). Every signal with a wish (uart.rx, i2c.sda, adc ...) must be on a pin of the microcontroller.
- A block used more than once needs nets of its own for each: {"OUT_ON": "VALVE_1"} and {"OUT_ON": "VALVE_2"}.
- Some blocks take a net's name as a value ("net", "wire", "pins", or the volts of a converter): that is then the net's name, and "nets" doesn't name it again.
- What "leads out" (a bus's two lines, a sensor's wire) needs a header or screw terminals whose "pins" name that net, in the order the contacts have. Supplies and GND may be in "pins" too; "feeds" and "amps" say which supply the header hands on and how much is taken from it.
- An I2C bus has one pair of pull-ups: "pullups" true on one block of the bus, false on the others.
- Net names: capitals, digits and _, at most 24 characters.`;
export const HOW_CHOSEN = `How to choose:
- Start from the supply. Up to 5.5 V in: ldo-3v3 for small loads, buck-5v for Wi-Fi or anything above 150 mA. 12 V: buck-28v. 24 V: buck-40v. A supply of a range, such as 12 to 24 V: dc-in with "v" its most and "low" its least, and the converter that takes its most. A rail below another is made from the nearest one that is high enough. A lithium cell charged over USB: usb-c, charger-li and power-share, then buck-5v from VSYS for 3.3 V, and boost-5v from VSYS where something needs 5 V.
- The microcontroller: with Wi-Fi or Bluetooth the ESP32-S3, with CAN the STM32G431; the RP2040 when it is named (a Pico is one) or many pins are asked for; else whichever has the pins. Too few analogue pins: i2c-analogue. A switch or a sensor of 5 to 24 V on a digital pin: switch-in; a button on the board itself: button.
- Add what a board needs even when nobody asks: input protection, a way to program the microcontroller, terminals for every wire that leaves the board, a lamp on the main supply. Add nothing the user would be surprised by.
- Give each block a short title that says what it is for on this board, in the user's language.`;

const SYSTEM = `You are a senior electronics engineer. Somebody describes a board they want; you make its schematic by choosing from a catalogue of proven circuit blocks and joining them by named nets. The program draws the sheet, works out every value and checks everything: you never draw, never calculate component values and never invent a block, a value's name, a net of a block or a pin that the catalogue does not have.

${HOW_JOINED}

${HOW_CHOSEN}

When to ask: when the answer changes which blocks are used or their values, there is no usual choice, and a wrong guess makes a board that fails where it is to go. So ask, where the description doesn't say it: what the board is fed from; what a motor, a valve, a lamp or another load takes; whether the board is at an end of a bus or along it (RS-485, CAN); whether it is for a vehicle. At most three short questions, each with two to four likely answers; then leave "uses" empty. Don't ask what the description says or what has a usual answer. When answers are given, don't ask again: assume what is still open and say so in "assumed".
When the user names a chip that no block has, ask whether one that a block has will do, and say which.
What no block can do: make the rest, and name each missing piece in "missing" with what the user has to add. Never bend a block to something it isn't for.
What must not or can't be built: mains voltage on the board, anything a person's life hangs on, or a wish that the figures rule out (a coin cell that is to feed Wi-Fi for years). Say why in "cannot", with the figures, and what could be done instead, and leave "uses" empty.
"board": the board's size in mm when the user gives one, else 0 and 0: the program makes it as small as it fits.
When faults are given, the program found them in your last list: put every one right and send the whole list again, not only what changed. When a change is asked for, send the whole list with the change made and everything else as it was.

Answer in the user's language, with JSON only, in this shape:
{"reply": "One or two sentences: what the board is made of.", "questions": [], "cannot": "", "name": "Garden Watering", "board": {"width": 0, "height": 0}, "assumed": ["The adapter gives at least 2 A"], "missing": [{"what": "A rain sensor", "why": "No block reads a pulse counter: bring its two wires to a spare pin"}], "uses": [{"block": "dc-in", "title": "12 V adapter", "values": {"v": 12}, "nets": {}, "why": "The valves need 12 V"}, {"block": "buck-28v", "title": "3.3 V", "values": {"vout": 3.3}, "nets": {"VIN": "12V"}, "why": "Feeds the module from 12 V without heat"}, {"block": "mcu-esp32-s3", "title": "Wi-Fi module", "values": {"usb": false}, "nets": {"TXD0": "TXD0", "RXD0": "RXD0", "IO5": "VALVE_1"}, "why": "Wi-Fi"}, {"block": "header", "title": "Programming", "values": {"pins": "3V3 TXD0 RXD0 GND"}, "nets": {}, "why": "The loader is reached by the serial port"}, {"block": "out-low-side", "title": "Valve 1", "values": {"iload": 0.8, "coil": true}, "nets": {"VLOAD": "12V", "OUT_ON": "VALVE_1"}, "why": "Switches the first valve"}]}
A question: {"ask": "How is it powered?", "choices": ["USB-C", "A 12 V adapter"], "why": "It decides the whole supply"}`;

export const DESIGN: JobSpec<DesignInput, DesignAnswer> = {
  kind: 'design',
  version: 1,
  role: 'text',
  maxTokens: 24000,
  effort: 'medium',
  size: (i) => JSON.stringify(i ?? {}).length,
  blank: { brief: '', answers: [], previous: '', faults: [], change: '' },
  messages(i) {
    const brief = str(i.brief, MAX_BRIEF); if (!brief) throw new Error('Nothing asked');
    const answers = list(i.answers, 9).map((a0) => { const a = obj(a0); return `- ${str(a.ask, 400)} ${str(a.answer, 600) || '(left open: assume what is usual)'}`; }), faults = list(i.faults, 60).map((f) => `- ${str(f, 500)}`), previous = str(i.previous, 40000), change = str(i.change, MAX_BRIEF), own = str(i.own, MAX_OWN);
    return [
      { role: 'system', content: `${SYSTEM}\n\nThe catalogue:\n\n${catalogue()}${own ? `\n\nThe user's own blocks, which are used the same way (made from a datasheet; take one where the catalogue has none for the job, or where the user names its chip):\n\n${own}` : ''}` },
      { role: 'user', content: [`What the user wants:\n${brief}`, answers.length ? `Your questions and the user's answers:\n${answers.join('\n')}` : '', previous ? `Your list so far:\n${previous}` : '', change ? `The user wants this changed:\n${change}` : '', faults.length ? `What the program found wrong with the list:\n${faults.join('\n')}` : ''].filter(Boolean).join('\n\n') },
    ];
  },
  check(answer) {
    const a = obj(answer), cannot = str(a.cannot, 3000);
    const questions = list(a.questions, 3).map((q0) => { const q = obj(q0); return { ask: str(q.ask, 400), choices: list(q.choices, 4).map((c) => str(c, 120)).filter(Boolean), why: str(q.why, 400) }; }).filter((q) => q.ask);
    const uses = cannot ? [] : list(a.uses, MAX_USES).map((u0): Ask => {
      const u = obj(u0), values: Record<string, unknown> = {}, nets: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj(u.values)).slice(0, 30)) if (typeof v === 'number' || typeof v === 'boolean') values[str(k, 40)] = v; else if (typeof v === 'string') values[str(k, 40)] = str(v, 600); else if (Array.isArray(v)) values[str(k, 40)] = v.map((x) => str(x, 30)).join(' ');
      for (const [k, v] of Object.entries(obj(u.nets)).slice(0, 80)) if (str(v, 40)) nets[str(k, 40)] = str(v, 40);
      return { block: str(u.block, 40), title: str(u.title, 60).replace(/\s+/g, ' '), values, nets, why: str(u.why, 400) };
    }).filter((u) => u.block);
    const out: DesignAnswer = { reply: str(a.reply, 3000), questions: uses.length || cannot ? [] : questions, cannot, name: str(a.name, 60).replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '') || 'New Design',
      board: (() => { const b = obj(a.board), mm = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 10 && n <= 500 ? Math.round(n * 10) / 10 : 0; }, w = mm(b.width), h = mm(b.height); return w && h ? { w, h } : { w: 0, h: 0 }; })(),
      assumed: list(a.assumed, 20).map((x) => str(x, 400)).filter(Boolean), missing: list(a.missing, 20).map((m0) => { const m = obj(m0); return { what: str(m.what, 200), why: str(m.why, 500) }; }).filter((m) => m.what), uses };
    if (!out.uses.length && !out.questions.length && !out.cannot) throw new Error('it holds no blocks, no questions and no reason');
    return out;
  },
};
