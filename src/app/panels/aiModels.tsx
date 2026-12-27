/**
 * The models to choose from, as every AI tool's list shows them (Preferences, Component Builder, Design Adviser, Prompt to
 * Gerbers): by the name of the model that is the newest of its family now, with what it costs. Where a job reads drawings, the
 * models tried on datasheets' drawings come first and the others under a name that says so.
 */
import { jobTokens, type AiMode, type ModelInfo } from '../../ai/client';
import { shownId } from '../../ai/models';

const dollars = (n: number) => (n < 0.1 ? n.toFixed(3) : n.toFixed(2));
/** What a model costs: job tokens on the Konium service, else US dollars per million tokens in and out. */
export const modelCost = (m: ModelInfo, mode: AiMode): string => (mode === 'konium' ? (m.weight ? jobTokens(m.weight) : '') : m.priceIn !== undefined && m.priceOut !== undefined ? `$${dollars(m.priceIn)} / $${dollars(m.priceOut)}` : '');
export const modelName = (list: ModelInfo[], id: string | undefined): string => (id ? list.find((m) => m.id === id)?.name ?? shownId(id) : '');

export function ModelOptions({ list, value, first, mode, drawings = true }: { list: ModelInfo[]; value: string; /** What no choice means. */ first: string; mode: AiMode; /** Its jobs read drawings. */ drawings?: boolean }) {
  const row = (m: ModelInfo) => { const c = modelCost(m, mode); return <option key={m.id} value={m.id}>{`${m.name}${c ? ` (${c})` : ''}${m.vision === null && m.visionGuess ? ', takes pictures?' : ''}`}</option>; };
  const tried = list.filter((m) => m.drawings !== false), others = list.filter((m) => m.drawings === false);
  return <>
    <option value="">{first}</option>
    {value && !list.some((m) => m.id === value) && <option value={value}>{shownId(value)}</option>}
    {drawings && tried.length > 0 && others.length > 0 ? <><optgroup label="Tried on datasheets' drawings">{tried.map(row)}</optgroup><optgroup label="Newest of the others">{others.map(row)}</optgroup></> : list.map(row)}
  </>;
}
