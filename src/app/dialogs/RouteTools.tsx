/**
 * The dialogs of 26.038's routing tools [est: laid out from AD17's, without screenshots]:
 * Interactive Length Tuning (Tab while tuning), Differential Pair / Multi-Routing properties (Tab
 * while routing them), Add Stitching to Net, Add Shielding to Net, Chamfered
 * Path, Shove Depth, Resize Polygon, and Configure Pin Swapping.
 */
import { useMemo, useState } from 'preact/hooks';
import { netRouting } from '../../model/autoroute';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { notify } from '../state';
import { settings, updateSettings, type Settings } from '../../core/settings';
import { formatCoord } from '../../core/units';
import type { PcbEditor } from '../../editors/pcb/PcbEditor';
import type { BusRouteTool } from '../../editors/pcb/BusRouteTool';
import { Check, LenInput, NetSelect, Row } from './pcbFields';
import { NO_NET, type PcbPad } from '../../model/pcb';
import { netLength, ruleTarget, type TunePattern } from '../../model/lengthTune';
import { isPath } from '../../model/netPath';
import { xsignalInfo } from '../../model/xsignals';
import { rebuildTuning, ruleLengthTarget, straightenTuning, tuningOutcome, type Tuning, type TuningShape } from '../../model/tuning';
import { delayText } from '../../analysis/delay';
import { padsOf, partSwapOn, pinSwapOn, swapInfo, withSwapInfo, type SwapInfo } from '../../model/pinSwap';
import { replaceRecords, setComponentProps } from '../../model/pcbEdit';
import { ROUTE_MODES } from '../../editors/pcb/RouteTool';
import { numIn } from './numIn';

const mil = (n: number) => Math.round(n * 10_000);
const toMil = (c: number) => +(c / 10_000).toFixed(4);
const footer = (ok: () => void, okLabel = 'OK') => <><span class="spacer" /><button class="btn default" onClick={ok}>{okLabel}</button><button class="btn" onClick={closeDialog}>Cancel</button></>;

/**
 * Interactive Length Tuning: the target and the accordion pattern. The target is a length or a
 * time: Manual typed in the board's units or in picoseconds, From Net by that net's length or
 * delay, From Rules in the rule's own units. The pattern is the common one, or (Apply to all
 * layers unticked) one kept for the layer being tuned alone.
 */
export function LengthTuningDialog({ ed, net, onDone }: { ed: PcbEditor; net: number; onDone?: () => void }) {
  const layer = String(ed.currentLayer), mine = settings.pcbTuneLayers[layer];
  const [s, setS] = useState(() => ({ ...settings, ...(mine ? { pcbTuneStyle: mine.style, pcbTuneAmplitude: mine.amplitude, pcbTuneSpace: mine.space, pcbTuneMiter: mine.miter } : {}) }));
  const [all, setAll] = useState(!mine);
  const put = (p: Partial<Settings>) => setS({ ...s, ...p });
  const rule = net !== NO_NET ? ruleTarget(ed.doc, net) : null;
  const nets = [...ed.doc.nets].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  // The xSignals that can be tuned by this net: those that pass it (any with a path, before a net is picked)
  const xinfo = xsignalInfo(ed.doc);
  const xs = xinfo.list.flatMap((x, k) => { const p = xinfo.paths[k]; return isPath(p) && (net === NO_NET || p.nets.includes(net)) ? [{ name: x.name, length: p.length }] : []; });
  const xsName = xs.some((x) => x.name === s.pcbTuneXSignal) ? s.pcbTuneXSignal : xs[0]?.name ?? '';
  const xsNow = xs.find((x) => x.name === xsName);
  const ok = () => {
    const layers = { ...settings.pcbTuneLayers };
    if (all) delete layers[layer]; else layers[layer] = { style: s.pcbTuneStyle, amplitude: s.pcbTuneAmplitude, space: s.pcbTuneSpace, miter: s.pcbTuneMiter };
    updateSettings({ pcbTuneTarget: s.pcbTuneTarget === 'xsignal' && !xsName ? 'rules' : s.pcbTuneTarget, pcbTuneManual: s.pcbTuneManual, pcbTuneFromNet: s.pcbTuneFromNet, pcbTuneXSignal: xsName, pcbTuneXSignalLength: s.pcbTuneXSignalLength, pcbTuneUnits: s.pcbTuneUnits, pcbTuneManualPs: s.pcbTuneManualPs,
      pcbTuneAmplitudeInc: s.pcbTuneAmplitudeInc, pcbTuneSpaceInc: s.pcbTuneSpaceInc, pcbTuneLayers: layers,
      // (a pattern for this layer alone leaves the common one as it was)
      ...(all ? { pcbTuneStyle: s.pcbTuneStyle, pcbTuneAmplitude: s.pcbTuneAmplitude, pcbTuneSpace: s.pcbTuneSpace, pcbTuneMiter: s.pcbTuneMiter } : {}) });
    closeDialog(); onDone?.();
  };
  const len = (label: string, k: keyof Settings, min = 0) => <Row label={label}><LenInput ed={ed} label={label} value={mil(s[k] as number)} min={min} onChange={(v) => put({ [k]: toMil(v) } as Partial<Settings>)} /></Row>;
  const time = s.pcbTuneUnits === 'delay';
  return (
    <Dialog title="Interactive Length Tuning" width={540} onClose={closeDialog} onAccept={() => { ok(); return false; }} footer={footer(ok)}>
      <div class="tune-grid">
        <fieldset class="pd-group"><legend>Target</legend>
          <Row label="Measured By"><select aria-label="Measured By" value={s.pcbTuneUnits} title="A time is worked out from the layer stack: each track by the field solver's figure for its layer and width, each via through the dielectrics it passes"
            onChange={(e) => put({ pcbTuneUnits: (e.target as HTMLSelectElement).value as Settings['pcbTuneUnits'] })}>
            <option value="length">Length</option><option value="delay">Time (delay)</option></select></Row>
          <label class="pd-radio"><input type="radio" name="tt" checked={s.pcbTuneTarget === 'manual'} onChange={() => put({ pcbTuneTarget: 'manual' })} /> Manual</label>
          {time
            ? <Row label="Target Delay"><input type="number" class="pd-val" aria-label="Target Delay" min={0} step="any" value={s.pcbTuneManualPs} onKeyDown={(e) => e.stopPropagation()}
                onChange={(e) => put({ pcbTuneManualPs: Math.max(0, numIn(e, s.pcbTuneManualPs)) })} /> ps</Row>
            : len('Target Length', 'pcbTuneManual', 1)}
          <label class="pd-radio"><input type="radio" name="tt" checked={s.pcbTuneTarget === 'net'} onChange={() => put({ pcbTuneTarget: 'net' })} /> From Net</label>
          <Row label="Net"><select aria-label="From Net" value={s.pcbTuneFromNet} onChange={(e) => put({ pcbTuneFromNet: (e.target as HTMLSelectElement).value })}>
            <option value="">(choose)</option>{nets.map((n) => <option key={n.index}>{n.name}</option>)}</select></Row>
          <label class="pd-radio"><input type="radio" name="tt" checked={s.pcbTuneTarget === 'rules'} onChange={() => put({ pcbTuneTarget: 'rules' })} /> From Rules</label>
          <p class="muted small">{rule ? `${rule.ps ? delayText(rule.target) : formatCoord(rule.target, ed.units())} (${rule.why})` : 'No Length or Matched Lengths rule applies.'}</p>
          <label class="pd-radio"><input type="radio" name="tt" checked={s.pcbTuneTarget === 'xsignal'} disabled={!xs.length} onChange={() => put({ pcbTuneTarget: 'xsignal', pcbTuneXSignal: xsName })} /> An xSignal's Length</label>
          <Row label="xSignal"><select aria-label="xSignal" value={xsName} disabled={!xs.length} onChange={(e) => put({ pcbTuneXSignal: (e.target as HTMLSelectElement).value })}>
            {!xs.length && <option value="">(none)</option>}{xs.map((x) => <option key={x.name}>{x.name}</option>)}</select></Row>
          {len('xSignal Length', 'pcbTuneXSignalLength', 1)}
          <p class="muted small">{xsNow ? `${xsNow.name} is ${formatCoord(Math.round(xsNow.length), ed.units())} now, measured by length.` : net !== NO_NET ? 'No xSignal passes this net (Design › xSignals makes them).' : 'The board has no xSignal with a path.'}</p>
        </fieldset>
        <fieldset class="pd-group"><legend>Accordion Pattern</legend>
          <Check label="Apply to all layers" checked={all} onChange={setAll} />
          {!all && <p class="muted small">Kept for {ed.layerLabel(ed.currentLayer)} alone.</p>}
          <Row label="Style"><select aria-label="Style" value={s.pcbTuneStyle} onChange={(e) => put({ pcbTuneStyle: (e.target as HTMLSelectElement).value as Settings['pcbTuneStyle'] })}>
            <option value="mitered">Mitered Lines</option><option value="arcs">Mitered Arcs</option><option value="rounded">Rounded</option></select></Row>
          <Row label="Miter"><input type="number" class="pd-val" aria-label="Miter" min={0} max={100} value={s.pcbTuneMiter} onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => put({ pcbTuneMiter: Math.max(0, Math.min(100, numIn(e, s.pcbTuneMiter))) })} /> %</Row>
          {len('Max Amplitude', 'pcbTuneAmplitude', 1)}
          {len('Space', 'pcbTuneSpace', 1)}
          {len('Amplitude Increment', 'pcbTuneAmplitudeInc', 1)}
          {len('Space Increment', 'pcbTuneSpaceInc', 1)}
        </fieldset>
      </div>
    </Dialog>
  );
}

/**
 * A length tuning's own properties (a double click on it; right-click › Properties): how its bumps
 * are made, which side they are on and what the net is tuned to. What they would make of it is said
 * as they change; OK makes the tuning again from them, in one step, and Straighten puts the plain
 * track back in its place.
 */
export function TuningPropertiesDialog({ ed, tuning }: { ed: PcbEditor; tuning: Tuning }) {
  const doc = ed.doc, u = ed.units();
  const now = useMemo(() => netLength(doc, tuning.net), []);
  const rule = useMemo(() => ruleLengthTarget(doc, tuning.net), []);
  const timed = useMemo(() => !rule && !!ruleTarget(doc, tuning.net)?.ps, []);
  const [pat, setPat] = useState<TunePattern>(tuning.pattern);
  const [flip, setFlip] = useState(false);
  // (as it opens it would make the tuning again at the length the net has)
  const [to, setTo] = useState<'length' | 'rules' | 'fill'>('length');
  const [length, setLength] = useState(Math.round(now));
  // A wave (the desktop software's Rounded tuning): its gap and its maximum amplitude; its stretch is its box
  const wave = tuning.wave;
  const [maxAmp, setMaxAmp] = useState(wave?.maxAmplitude ?? 0);
  const target = to === 'fill' ? null : to === 'rules' ? rule?.target ?? null : length;
  const shape: TuningShape = wave ? { pattern: pat, side: tuning.side, u0: 0, u1: tuning.straight, target, anchor: 'start' }
    : { pattern: pat, side: flip ? (tuning.side === 1 ? -1 : 1) : tuning.side, u0: tuning.u0, u1: tuning.u1, target, grow: true };
  const out = useMemo(() => tuningOutcome(doc, tuning, shape), [pat.style, pat.amplitude, pat.space, pat.miter, flip, to, length]);
  // (a wave gains by whole arcs: short of its target by less than one is as near as it comes)
  const short = shape.target !== null && out.after < shape.target - (wave ? (Math.PI / 2 - 1) * (pat.space + tuning.width) + mil(0.5) : mil(0.5));
  // (nothing changed since it opened: OK leaves the tuning as it is)
  const asItIs = !flip && to === 'length' && length === Math.round(now) && pat.style === tuning.pattern.style && pat.amplitude === tuning.pattern.amplitude && pat.space === tuning.pattern.space && pat.miter === tuning.pattern.miter
    && (!wave || maxAmp === wave.maxAmplitude);
  const ok = () => {
    if (asItIs) { closeDialog(); return; }
    if (!out.result.bumps) { notify(`No ${wave ? 'arc' : 'bump'} fits with these figures: the tuning is left as it is`, 'error'); return; }
    ed.undo.transact('Change length tuning', (tx) => rebuildTuning(doc, tuning, out.result.pieces, (c) => tx.add(c), wave && out.result.box ? { box: out.result.box, gap: pat.space, maxAmplitude: maxAmp } : undefined));
    ed.select(ed.unionKeys(tuning.union));
    closeDialog(); ed.invalidate();
  };
  const straighten = () => {
    ed.undo.transact('Straighten length tuning', (tx) => straightenTuning(doc, tuning, (c) => tx.add(c)));
    ed.select([]);
    closeDialog(); ed.invalidate();
    notify(`${doc.nets[tuning.net]?.name ?? 'The net'}: the tuning is taken out and the straight track is back (${formatCoord(now - tuning.length + tuning.straight, u)})`);
  };
  const len = (label: string, k: 'amplitude' | 'space') => <Row label={label}><LenInput ed={ed} label={label} value={pat[k]} min={mil(1)} onChange={(v) => setPat({ ...pat, [k]: Math.max(mil(1), Math.round(v)) })} /></Row>;
  return (
    <Dialog title="Length Tuning" width={560} onClose={closeDialog} onAccept={() => { ok(); return false; }}
      footer={<><button class="btn" onClick={straighten} title="Take the bumps out and put the straight track back">Straighten</button><span class="spacer" /><button class="btn default" onClick={ok}>OK</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="tune-grid">
        <fieldset class="pd-group"><legend>Tuned To</legend>
          <Row label="Net"><span class="pd-val">{doc.nets[tuning.net]?.name ?? '(no net)'}</span></Row>
          <Row label="Layer"><span class="pd-val">{ed.layerLabel(tuning.layer)}</span></Row>
          <label class="pd-radio"><input type="radio" name="tp" checked={to === 'length'} onChange={() => setTo('length')} /> A Length Of The Net</label>
          <Row label="Net Length"><LenInput ed={ed} label="Net Length" value={length} min={1} onChange={(v) => { setLength(Math.round(v)); setTo('length'); }} /></Row>
          <label class="pd-radio"><input type="radio" name="tp" checked={to === 'rules'} disabled={!rule} onChange={() => setTo('rules')} /> From Rules</label>
          <p class="muted small">{rule ? `${formatCoord(rule.target, u)} (${rule.why})` : timed ? 'The rule for this net is in time: tune to it with Route › Interactive Length Tuning.' : 'No Length or Matched Lengths rule applies.'}</p>
          <label class="pd-radio"><input type="radio" name="tp" checked={to === 'fill'} onChange={() => setTo('fill')} /> {wave ? 'As Many Arcs As Fit' : 'As Many Bumps As Fit'}</label>
        </fieldset>
        {wave ? <fieldset class="pd-group"><legend>Accordion Pattern</legend>
          <Row label="Style"><span class="pd-val">Rounded</span></Row>
          <Row label="Max Amplitude"><LenInput ed={ed} label="Max Amplitude" value={maxAmp} min={mil(1)} onChange={(v) => setMaxAmp(Math.max(mil(1), Math.round(v)))} /></Row>
          <Row label="Gap"><LenInput ed={ed} label="Gap" value={pat.space} min={mil(1)} onChange={(v) => setPat({ ...pat, space: Math.max(mil(1), Math.round(v)), amplitude: Math.round((Math.max(mil(1), Math.round(v)) + tuning.width) / 2) })} /></Row>
          <p class="muted small">A wave about the track's own line, as the desktop software makes its Rounded tunings: half circles to one side and the other, their size set by the gap. The maximum amplitude sets the tuning's box and nothing else{wave.clip ? '; its Clip To Target Length is on, so its handles stop at a length the rules give' : ''}.</p>
        </fieldset> : <fieldset class="pd-group"><legend>Accordion Pattern</legend>
          <Row label="Style"><select aria-label="Style" value={pat.style} onChange={(e) => setPat({ ...pat, style: (e.target as HTMLSelectElement).value as TunePattern['style'] })}>
            <option value="mitered">Mitered Lines</option><option value="arcs">Mitered Arcs</option><option value="rounded">Rounded</option></select></Row>
          <Row label="Miter"><input type="number" class="pd-val" aria-label="Miter" min={0} max={100} value={pat.miter} onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => setPat({ ...pat, miter: Math.max(0, Math.min(100, numIn(e, pat.miter))) })} /> %</Row>
          {len('Amplitude', 'amplitude')}
          {len('Space', 'space')}
          <Check label="On The Other Side Of The Track" checked={flip} onChange={setFlip} />
        </fieldset>}
      </div>
      <p class="tune-says">The net is {formatCoord(now, u)} long with {tuning.bumps} {wave ? (tuning.bumps === 1 ? 'arc' : 'arcs') : tuning.bumps === 1 ? 'bump' : 'bumps'}. {asItIs ? 'Nothing is changed yet: OK leaves the tuning as it is.'
        : `Made again like this: ${formatCoord(out.after, u)} with ${out.result.bumps} ${wave ? (out.result.bumps === 1 ? 'arc' : 'arcs') : out.result.bumps === 1 ? 'bump' : 'bumps'}${short ? `, ${formatCoord(shape.target! - out.after, u)} short of its target: ${wave ? 'whole arcs come no nearer, or its box has room for no more' : 'the track has room for no more'}` : ''}.`}</p>
      {wave && <p class="muted small">This tuning came from the desktop software and is kept as it makes them: its record in the file is written again with it, so it stays a tuning there.</p>}
      {tuning.smart && !wave && <p class="muted small">This tuning came from the desktop software. Made again here it is this program's own: the desktop software will then see it as a union of tracks under the same name, as it sees the tunings made here.</p>}
      {tuning.both && <p class="muted small">Its bumps are on both sides of the track. Made again here they are on one side.</p>}
    </Dialog>
  );
}

/** Tab while routing a pair or a bus: width and gap (the rules' or typed) and the conflict mode. */
export function BusRoutingDialog({ ed, tool }: { ed: PcbEditor; tool: BusRouteTool }) {
  const [w, setW] = useState<number | null>(tool.userWidth);
  const [g, setG] = useState<number | null>(tool.userGap);
  const [mode, setMode] = useState(settings.pcbRoutingMode);
  const ok = () => { tool.userWidth = w; tool.userGap = g; updateSettings({ pcbRoutingMode: mode }); closeDialog(); ed.invalidateOverlay(); };
  const title = tool.kind === 'pair' ? 'Interactive Differential Pair Routing' : 'Interactive Multi-Routing';
  return (
    <Dialog title={title} width={420} onClose={closeDialog} onAccept={() => { ok(); return false; }} footer={footer(ok)}>
      <fieldset class="pd-group"><legend>{tool.kind === 'pair' ? 'Width and Gap' : 'Width and Bus Spacing'}</legend>
        <Check label="Width From Rule" checked={w === null} onChange={(v) => setW(v ? null : ed.trackWidth)} />
        {w !== null && <Row label="Width"><LenInput ed={ed} label="Width" value={w} min={1} onChange={setW} /></Row>}
        <Check label={tool.kind === 'pair' ? 'Gap From Rule' : 'Spacing From Rule'} checked={g === null} onChange={(v) => setG(v ? null : tool.gap())} />
        {g !== null && <Row label={tool.kind === 'pair' ? 'Gap' : 'Spacing'}><LenInput ed={ed} label="Gap" value={g} min={1} onChange={setG} /></Row>}
      </fieldset>
      <fieldset class="pd-group"><legend>Routing Conflict Resolution</legend>
        {ROUTE_MODES.filter(([m]) => ['ignore', 'walkaround', 'stop', 'push', 'hug'].includes(m)).map(([m, label]) => (
          <label key={m} class="pd-radio"><input type="radio" name="crm" checked={mode === m} onChange={() => setMode(m)} /> {label}</label>
        ))}
      </fieldset>
    </Dialog>
  );
}

const defaultNet = (ed: PcbEditor) => { const g = ed.doc.nets.find((n) => /^(gnd|dgnd|agnd|vss)$/i.test(n.name)); return g ? g.index : ed.doc.nets[0]?.index ?? NO_NET; };

/** Add Stitching to Net: grid, via size, an area if wanted, the net. */
export function StitchingDialog({ ed, onOk }: { ed: PcbEditor; onOk: (o: { net: number; grid: number; diameter: number; hole: number; area?: { minX: number; minY: number; maxX: number; maxY: number } }) => void }) {
  const o = ed.doc.board.outline, xs = o.map((p) => p.x), ys = o.map((p) => p.y);
  // The via size: the net's Routing Via Style when the via template follows the rules
  const net0 = defaultNet(ed), size = ed.viaTemplate.fromRule && net0 !== NO_NET ? netRouting(ed.doc, net0).via : ed.viaTemplate;
  const [v, setV] = useState({ net: net0, grid: mil(100), diameter: size.diameter, hole: size.hole, constrain: false,
    x1: xs.length ? Math.min(...xs) : 0, y1: ys.length ? Math.min(...ys) : 0, x2: xs.length ? Math.max(...xs) : 0, y2: ys.length ? Math.max(...ys) : 0 });
  const ok = () => {
    if (v.net === NO_NET) { notify('Choose the net to stitch', 'error'); return; }
    closeDialog();
    onOk({ net: v.net, grid: v.grid, diameter: v.diameter, hole: v.hole, area: v.constrain ? { minX: Math.min(v.x1, v.x2), minY: Math.min(v.y1, v.y2), maxX: Math.max(v.x1, v.x2), maxY: Math.max(v.y1, v.y2) } : undefined });
  };
  const len = (label: string, k: keyof typeof v, disabled = false) => <Row label={label}><LenInput ed={ed} label={label} value={v[k] as number} disabled={disabled} onChange={(c) => setV({ ...v, [k]: c })} /></Row>;
  const org = ed.origin();
  const coord = (label: string, k: 'x1' | 'y1' | 'x2' | 'y2') => <Row label={label}><LenInput ed={ed} label={label} value={(v[k] as number) - (k.startsWith('x') ? org.x : org.y)} disabled={!v.constrain}
    onChange={(c) => setV({ ...v, [k]: c + (k.startsWith('x') ? org.x : org.y) })} /></Row>;
  return (
    <Dialog title="Add Stitching to Net" width={500} class="stitching" onClose={closeDialog} onAccept={() => { ok(); return false; }} footer={footer(ok)}>
      <div class="tune-grid">
        <div>
          <fieldset class="pd-group"><legend>Stitching Grid</legend>{len('Grid Spacing', 'grid')}</fieldset>
          <fieldset class="pd-group"><legend>Via Style</legend>{len('Hole Size', 'hole')}{len('Via Diameter', 'diameter')}</fieldset>
          <fieldset class="pd-group"><legend>Via Net</legend><Row label="Net"><NetSelect ed={ed} value={v.net} onChange={(n) => setV({ ...v, net: n })} /></Row></fieldset>
        </div>
        <fieldset class="pd-group"><legend>Constraint Area</legend>
          <Check label="Constrain Area" checked={v.constrain} onChange={(c) => setV({ ...v, constrain: c })} />
          {coord('X1', 'x1')}{coord('Y1', 'y1')}{coord('X2', 'x2')}{coord('Y2', 'y2')}
        </fieldset>
      </div>
    </Dialog>
  );
}

/** Add Shielding to Net: the net shielded, the via net, spacing, distance from the tracks, via size. */
export function ShieldingDialog({ ed, shielded, onOk }: { ed: PcbEditor; shielded: number; onOk: (o: { net: number; shielded: number; spacing: number; gap: number; diameter: number; hole: number }) => void }) {
  const [v, setV] = useState({ net: defaultNet(ed), shielded, spacing: mil(100), gap: mil(10), diameter: ed.viaTemplate.diameter, hole: ed.viaTemplate.hole });
  const ok = () => {
    if (v.net === NO_NET || v.shielded === NO_NET) { notify('Choose both nets', 'error'); return; }
    if (v.net === v.shielded) { notify('A net cannot shield itself', 'error'); return; }
    closeDialog(); onOk(v);
  };
  const len = (label: string, k: keyof typeof v) => <Row label={label}><LenInput ed={ed} label={label} value={v[k]} min={1} onChange={(c) => setV({ ...v, [k]: c })} /></Row>;
  return (
    <Dialog title="Add Shielding to Net" width={420} class="shielding" onClose={closeDialog} onAccept={() => { ok(); return false; }} footer={footer(ok)}>
      <fieldset class="pd-group"><legend>Nets</legend>
        <Row label="Net To Shield"><NetSelect ed={ed} value={v.shielded} onChange={(n) => setV({ ...v, shielded: n })} /></Row>
        <Row label="Via Net"><NetSelect ed={ed} value={v.net} onChange={(n) => setV({ ...v, net: n })} /></Row>
      </fieldset>
      <fieldset class="pd-group"><legend>Placement</legend>{len('Via Spacing', 'spacing')}{len('Distance From Edge', 'gap')}</fieldset>
      <fieldset class="pd-group"><legend>Via Style</legend>{len('Hole Size', 'hole')}{len('Via Diameter', 'diameter')}</fieldset>
    </Dialog>
  );
}

/** One number (Shove Depth, Chamfer, Resize Polygon). */
export function NumberDialog({ title, label, value, unit, onOk, length, ed }: { title: string; label: string; value: number; unit?: string; onOk: (v: number) => void; length?: boolean; ed?: PcbEditor }) {
  const [v, setV] = useState(value);
  const ok = () => { closeDialog(); onOk(v); };
  return (
    <Dialog title={title} width={340} onClose={closeDialog} onAccept={() => { ok(); return false; }} footer={footer(ok)}>
      <Row label={label}>
        {length && ed ? <LenInput ed={ed} label={label} value={v} onChange={setV} />
          : <><input type="number" class="pd-val" aria-label={label} value={v} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => setV(numIn(e, v))} />{unit && <span> {unit}</span>}</>}
      </Row>
    </Dialog>
  );
}

/** Tools › Pin/Part Swapping › Configure: which components swap, and each pad's pin and part group. */
export function PinSwapConfigDialog({ ed }: { ed: PcbEditor }) {
  const doc = ed.doc;
  const comps = doc.components.map((c, i) => ({ c, i })).sort((a, b) => a.c.designator.localeCompare(b.c.designator, undefined, { numeric: true }));
  const [flags, setFlags] = useState(() => new Map(comps.map(({ i }) => [i, { pin: pinSwapOn(doc, i), part: partSwapOn(doc, i) }])));
  const [groups, setGroups] = useState(() => new Map<PcbPad, SwapInfo>());
  const [cur, setCur] = useState<number | null>(comps[0]?.i ?? null);
  const pads = cur !== null ? padsOf(doc, cur).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : [];
  const infoOf = (p: PcbPad) => groups.get(p) ?? swapInfo(doc, p);
  const ok = () => {
    ed.undo.transact('Configure pin swapping', (tx) => {
      for (const [i, f] of flags) {
        if (f.pin === pinSwapOn(doc, i) && f.part === partSwapOn(doc, i)) continue;
        tx.add(setComponentProps(doc, i, { ENABLEPINSWAPPING: f.pin ? 'TRUE' : 'FALSE', ENABLEPARTSWAPPING: f.part ? 'TRUE' : 'FALSE' }));
      }
      const edits = [...groups].flatMap(([p, info]) => { const r = doc.streams.get(p.src.storage)?.records[p.src.index]; return r ? [{ storage: p.src.storage, index: p.src.index, after: withSwapInfo(r, info) }] : []; });
      if (edits.length) tx.add(replaceRecords(doc, edits));
    });
    closeDialog();
  };
  return (
    <Dialog title="Configure Pin Swapping" width={760} height={540} onClose={closeDialog} onAccept={() => { ok(); return false; }} footer={footer(ok)} class="pinswap">
      <div class="pinswap-body">
        <div class="grid" style={{ '--cols': '90px 1fr 1fr 64px 64px' } as Record<string, string>}>
          <div class="grid-row grid-head"><span>Designator</span><span>Comment</span><span>Footprint</span><span>Pin Swap</span><span>Part Swap</span></div>
          <div class="grid-body">
            {comps.map(({ c, i }) => {
              const f = flags.get(i)!;
              const set = (k: 'pin' | 'part', v: boolean) => { const n = new Map(flags); n.set(i, { ...f, [k]: v }); setFlags(n); };
              return (
                <div key={i} class={`grid-row${cur === i ? ' on' : ''}`} onClick={() => setCur(i)}>
                  <span>{c.designator}</span><span>{c.bag.get('COMMENT') ?? ''}</span><span>{c.pattern}</span>
                  <span><input type="checkbox" aria-label={`Pin swap ${c.designator}`} checked={f.pin} onChange={(e) => set('pin', (e.target as HTMLInputElement).checked)} /></span>
                  <span><input type="checkbox" aria-label={`Part swap ${c.designator}`} checked={f.part} onChange={(e) => set('part', (e.target as HTMLInputElement).checked)} /></span>
                </div>
              );
            })}
          </div>
        </div>
        <div class="grid" style={{ '--cols': '70px 1fr 90px 90px' } as Record<string, string>}>
          <div class="grid-row grid-head"><span>Pad</span><span>Net</span><span>Pin Group</span><span>Part Group</span></div>
          <div class="grid-body">
            {pads.map((p) => {
              const info = infoOf(p);
              const set = (k: keyof SwapInfo, v: string) => { const n = new Map(groups); n.set(p, { ...info, [k]: v.trim() }); setGroups(n); };
              return (
                <div key={`${p.src.index}`} class="grid-row">
                  <span>{p.name}</span><span>{p.net === NO_NET ? 'No Net' : doc.nets[p.net]?.name}</span>
                  <span><input type="text" aria-label={`Pin group ${p.name}`} value={info.pin} onKeyDown={(e) => e.stopPropagation()} onInput={(e) => set('pin', (e.target as HTMLInputElement).value)} /></span>
                  <span><input type="text" aria-label={`Part group ${p.name}`} value={info.part} onKeyDown={(e) => e.stopPropagation()} onInput={(e) => set('part', (e.target as HTMLInputElement).value)} /></span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
