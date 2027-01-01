/**
 * What an AI tool (or the reading of a PDF) has made is a proposal: when it is done, a short message says so and names what to look at
 * in a result of its kind. Preferences › System › General turns it off, as does the box in the message itself.
 */
import { useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { settings, updateSettings } from '../../core/settings';
import { closeDialog, dialogStack, showDialog } from './index';
import { commands } from '../../core/commands';
import { activeScope } from '../state';

export type Made = 'component' | 'design' | 'schematic' | 'block' | 'placing' | 'routing' | 'board';
interface Advice { lead: string; look: string[]; /** What usually comes next, a command's name on a button of its own. */ next?: [label: string, command: string] }
export const ADVICE: Record<Made, Advice> = {
  component: { lead: 'An AI model read this part from its datasheet. It can misread a figure or a table and give no sign of it.', look: [
    'Every pin\'s number and name, against the datasheet\'s pin table.', 'The pads: how many, how far apart, their size, and which is pin 1, against the drawing for your package.', 'That this is the package you will order.'] },
  design: { lead: 'An AI model chose the blocks of this design from your description. It can misunderstand what you meant, or leave something out.', look: [
    'The schematic, against what you asked for: supplies, currents, connectors, every value.', 'The parts, against their datasheets, and that you can buy them.', 'The board: its size and holes, where the connectors are, and the fabrication files in a viewer before you order.'] },
  schematic: { lead: 'These sheets were read from the PDF. No AI model was asked, but a drawing can be misread all the same.', look: [
    'What the Messages panel lists: a double-click shows the place on the sheet and on the page.', 'Each sheet beside its page in the Original panel: pins, values, names of nets, and where wires join or only cross.', 'Parts whose pins have no numbers in the drawing, before you give them a footprint: none has one yet, and Find Footprints offers them.'], next: ['Find Footprints...', 'tools.findFootprints'] },
  block: { lead: 'An AI model read this circuit from the datasheet. It can misread a value or miss a condition that goes with it.', look: [
    'Every connection and value, against the page each is said to be from.', 'The limits: input voltage, output current, temperature.', 'What the datasheet says of layout, before the block goes onto a board.'] },
  placing: { lead: 'The parts were placed by an AI model\'s plan. It works from the board as text and does not see your enclosure.', look: [
    'Connectors, holes, switches and tall parts, against the case.', 'What must sit close: decoupling capacitors, crystals, the parts of a switching regulator.', 'The design rule check.'] },
  routing: { lead: 'The board was routed by an AI model\'s plan. It can judge a current or a fast signal wrongly.', look: [
    'Widths of supplies and of whatever carries current.', 'Fast and sensitive nets: their pairs, their lengths, and the ground beneath them.', 'The design rule check, and what was left unrouted.'] },
  board: { lead: 'The board was placed and routed by an AI model\'s plans. They can be wrong where the board looks finished.', look: [
    'Connectors, holes and tall parts, against the case; decoupling and regulators\' parts close to their chips.', 'Widths of supplies, fast nets, and the ground beneath them.', 'The design rule check, and the fabrication files in a viewer before you order.'] },
};

function CheckResultDialog({ made }: { made: Made }) {
  const [quiet, setQuiet] = useState(false), a = ADVICE[made], ok = () => { closeDialog(); if (quiet) updateSettings({ checkReminder: false }); };
  return (
    <Dialog title="Check the Result" width={470} onClose={ok} onAccept={() => { ok(); return false; }} class="confirm checkresult"
      footer={<><label class="checkresult-quiet" title="Preferences › System › General has it too"><input type="checkbox" checked={quiet} onChange={(e) => setQuiet((e.target as HTMLInputElement).checked)} /> Don't show this again</label><span class="spacer" />{a.next && <button class="btn" onClick={() => { ok(); commands.run(a.next![1], activeScope.value); }}>{a.next[0]}</button>}<button class="btn default" onClick={ok}>OK</button></>}>
      <div class="confirm-body">
        <span class="confirm-icon info" aria-hidden="true">i</span>
        <div><p>{a.lead}</p><p>Before you use it, check:</p><ul>{a.look.map((l) => <li key={l}>{l}</li>)}</ul></div>
      </div>
    </Dialog>
  );
}

/** Says what to look at in what has just been made, unless the reminder is off or one is open already. */
export function remindToCheck(made: Made): void {
  if (!settings.checkReminder || dialogStack.peek().some((d) => (d.C as unknown) === CheckResultDialog)) return; showDialog(CheckResultDialog, { made });
}
