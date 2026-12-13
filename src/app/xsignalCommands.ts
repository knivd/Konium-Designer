/**
 * Paths and xSignals on the board (Konium's own): Reports › Measure Path Between Pads; Design ›
 * xSignals › Create xSignal Between Two Pads, Create xSignals Through Selected Parts, and
 * xSignals…, which opens the PCB panel on them.
 */
import type { Command, Scope } from '../core/commands';
import { active } from './state';
import { showPanel } from './dock/store';
import { showXSignalsMode } from './panels/PcbPanel';
import { PcbEditor } from '../editors/pcb/PcbEditor';
import { PcbLibEditor } from '../editors/pcb/PcbLibEditor';
import { measurePath, xsignalBetweenPads, xsignalsThroughSelected } from './xsignalActions';

const PCB: Scope[] = ['pcb'];
const board = () => { const e = active.value?.editor; return e instanceof PcbEditor && !(e instanceof PcbLibEditor) ? e : null; };
const on = (fn: (e: PcbEditor) => void) => () => { const e = board(); if (e) fn(e); };

export function xsignalCommands(): Command[] {
  return [
    { id: 'reports.measurePath', label: 'Measure Path Between Pads', scopes: PCB, enabled: () => !!board(), run: on(measurePath) },
    { id: 'design.xsignalBetweenPads', label: 'Create xSignal Between Two Pads', scopes: PCB, enabled: () => !!board(), run: on(xsignalBetweenPads) },
    { id: 'design.xsignalsThroughParts', label: 'Create xSignals Through Selected Parts', scopes: PCB, enabled: () => (board()?.moveSet().components.length ?? 0) > 0, run: on(xsignalsThroughSelected) },
    { id: 'design.xsignals', label: 'xSignals...', scopes: PCB, enabled: () => !!board(), run: on(() => { showXSignalsMode(); showPanel('pcb'); }) },
  ];
}
