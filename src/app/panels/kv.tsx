/**
 * The pieces Konium's own panels share (the planning panels, Tools › Parts, the analysis panels
 * and the calculators), so that they look and work alike: a section's head with its tools as
 * icons at its right, and a tool as an icon whose name is its tooltip. docs/ARCHITECTURE.md,
 * "Interface standards", has the rules these follow.
 */
import type { ComponentChildren } from 'preact';
import { Icon } from '../icons';
import { updateSettings } from '../../core/settings';
import { prefsPage, showPrefs } from '../state';
import type { Asked } from '../../ai/jobs';

/** A section's head: its name and, at its right, its tools. */
export function SectionHead({ title, children }: { title: string; children?: ComponentChildren }) {
  return <div class="kv-head"><h4>{title}</h4><span class="kv-tools">{children}</span></div>;
}

/** A tool as an icon: `label` is what it is called (its tooltip unless `title` says more, and its name to a screen reader). */
export function Tool({ icon, label, title, disabled, onClick }: { icon: string; label: string; title?: string; disabled?: boolean; onClick: () => void }) {
  return <button class="ex-icon-btn" title={title ?? label} aria-label={label} disabled={disabled} onClick={onClick}><Icon name={icon} /></button>;
}

/** A panel with nothing to show yet: what is missing, why, and the way in (a button or two). */
export function EmptyState({ icon, title, children, action }: { icon: string; title: string; children?: ComponentChildren; action?: ComponentChildren }) {
  return (
    <div class="parts-empty kv-empty">
      <Icon name={icon} size={22} />
      <b>{title}</b>
      <span>{children}</span>
      {action && <div class="parts-empty-actions">{action}</div>}
    </div>
  );
}

/** The same for a panel that needs a model while AI is off: `sends` says when anything is first sent. */
export function AiOff({ sends }: { sends: string }) {
  return (
    <EmptyState icon="kvAiOff" title="AI is off" action={<><button class="btn default" title="Free within a daily allowance. A job goes to konium.app, and on to the model through OpenRouter" onClick={() => updateSettings({ aiMode: 'konium' })}><Icon name="kvAi" />Use the Konium Service</button><button class="btn" onClick={openAiSettings}><Icon name="kvPrefs" />AI Settings...</button></>}>
      The Konium service is free within a daily allowance. Your own key or a model on your computer do as well: Preferences › System › AI. {sends}
    </EmptyState>
  );
}

/** Preferences › System › AI, over whatever is open. */
export const openAiSettings = () => { prefsPage.value = 'sys-ai'; showPrefs.value = true; };

/** The way to the AI settings from an AI tool itself, beside its choice of model. */
export function AiSettings({ disabled }: { disabled?: boolean }) {
  return <button type="button" class="ex-icon-btn" aria-label="AI Settings" title="AI settings: the Konium service, your own key or a model on your computer, and the model (Preferences › System › AI)" disabled={disabled} onClick={openAiSettings}><Icon name="gear" /></button>;
}

/** The same at the end of a line that says where a job goes, in a tool without a choice of model of its own. */
export function AiLink() {
  return <button type="button" class="linkish" title="The Konium service, your own key or a model on your computer, and the model (Preferences › System › AI)" onClick={openAiSettings}>AI settings</button>;
}

/**
 * What was done with the designer's instructions: each request with a tick, or a cross and the reason. `sent` is what went
 * to the model; an answer that says nothing of it is said to say nothing.
 */
export function AskedList({ asked, sent, now }: { asked?: Asked[]; sent: string; now: string }) {
  const later = now.trim() !== sent.trim();
  if (!sent.trim() && !later) return null;
  return (
    <div class="ai-asked">
      {sent.trim() && (asked?.length
        ? <ul>{asked.map((a, i) => <li key={i} class={a.done ? 'done' : 'not'}><span>{a.done ? '✓' : '✖'}</span><span><b>{a.ask}</b>{a.how ? <> — {a.how}</> : null}</span></li>)}</ul>
        : <p>Your instructions were sent, and the model doesn't say what it did with them: look the result over against them.</p>)}
      {later && <p class="later">{sent.trim() ? 'The instructions have changed since: ' : 'These instructions came after the reading: '}Read Again sends them.</p>}
    </div>
  );
}
