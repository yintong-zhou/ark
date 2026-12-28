import { OpenRouterModel } from './OpenRouterModel';
import type { OpenRouterModelInfo } from '@shared/openrouter';
import { readable } from '../errors';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { engineString, modelOptions, parseEngineSetting, type InstalledEngines, type EngineSetting } from '@shared/agent-file';
import type { SkillInfo } from '@shared/types';
import { Field, InfoTip } from './InfoTip';
import { Select } from './Select';
import { BUTTON, INPUT } from './ui';

export function ModelField({ engine, lock, installed, codex, builder = false, onChange }: { engine: EngineSetting; lock: boolean; installed: InstalledEngines; codex: string[]; builder?: boolean; onChange: (engine: EngineSetting, lock: boolean) => void }) {
  const remote = engine.kind === 'model' && engine.engine === 'openrouter';
  const options = modelOptions(installed, codex, remote ? { kind: 'auto' } : engine);
  options.push({ value: 'openrouter', label: 'OpenRouter' });
  const choose = (model: string) => onChange({ kind: 'model', engine: 'openrouter', model }, true);
  return <div className="flex flex-col gap-1">
    <Field label="Model" hint="Unlocked: the Head of Staff may go up or down with the difficulty of the task, and a minor or major build phase runs on a lighter or stronger model.">
      <Select label="Model" value={remote ? 'openrouter' : engineString(engine)} onChange={(v) => {
        if (v === 'openrouter') return choose(remote ? engine.model : '');
        const next = parseEngineSetting(v);
        if (next) onChange(next, next.kind === 'model' && !remote ? lock : false);
      }} options={options} className="w-full" />
    </Field>
    {remote && <ChatModel value={engine.model} onChange={choose} connected={!!installed.openrouter} builder={builder} />}
    {!remote && engine.kind === 'model' && <label className="flex items-center gap-1"><input type="checkbox" checked={lock} onChange={(e) => onChange(engine, e.target.checked)} className="accent-neutral-light" />Lock this model</label>}
  </div>;
}

export function ChatModel({ value, onChange, connected, builder = false }: { value: string; onChange: (id: string) => void; connected: boolean; builder?: boolean }) {
  const [models, setModels] = useState<OpenRouterModelInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    window.ark.openrouter.models().then((items) => {
      if (!live) return;
      setModels(items);
      if (!items.length) setError('No chat models returned.');
    }, (e) => { if (live) setError(readable(e)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [attempt]);
  const ordered = useMemo(() => builder
    ? models.toSorted((a, b) => Number(b.supportsTools === true) - Number(a.supportsTools === true))
    : models, [models, builder]);
  const tools = models.find(model => model.id === value)?.supportsTools;
  return <>
    <OpenRouterModel label={builder ? 'OpenRouter builder model' : 'OpenRouter chat model'} value={value} onChange={onChange}
      models={ordered} loading={loading} error={error}
      onRetry={() => { setError(undefined); setLoading(true); setAttempt(attempt + 1); }} />
    {builder && !loading && <p role="status" className={`text-meta ${tools === false ? 'text-warning-text' : 'text-text-2'}`}>
      {!value ? 'Builders need a model with tool calling.' : tools === true ? 'This model supports tool calling.'
        : tools === false ? 'This model cannot use file tools. Choose a model with tool calling or set this agent to advisor only.'
        : 'Tool support is unknown. Check that this model supports tool calling before building.'}
    </p>}
    {!connected && <p className="text-meta text-warning-text">Connect your API key in Settings &gt; Integrations before starting a chat.</p>}
    <p className="text-meta text-muted">This model stays fixed. OpenRouter and the model provider receive the prompt, conversation and attachments. Chat has no local file access. Shell commands and installed skills are unavailable.</p>
  </>;
}

const SOURCE_LABEL: Record<string, string> = { ark: 'Ark' };
const BTN = `${BUTTON} text-meta`;

export function SkillsField({ skills, picked, onChange, onReload, children }: { skills: SkillInfo[]; picked: string[]; onChange: (picked: string[]) => void; onReload: () => Promise<void>; children?: ReactNode }) {
  const [filter, setFilter] = useState('');
  const [note, setNote] = useState('');
  const [exists, setExists] = useState(false);
  const [confirm, setConfirm] = useState('');
  const run = async (fn: () => Promise<void>) => {
    try { await fn(); } catch (e) { setNote(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') : String(e)); }
  };
  const tick = (name: string) => onChange(picked.includes(name) ? picked : [...picked, name]);
  const doImport = () => run(async () => {
    setExists(false);
    const r = await window.ark.skills.import();
    if (r.status === 'cancelled' || !r.name) return setNote('');
    if (r.status === 'exists') { setExists(true); return setNote(`${r.name} is already imported.`); }
    await onReload(); tick(r.name); setNote(`Imported ${r.name}.`);
  });
  const doReplace = () => run(async () => { const r = await window.ark.skills.replace(); setExists(false); await onReload(); tick(r.name); setNote(`Imported ${r.name}.`); });
  const doRemove = (name: string) => run(async () => { await window.ark.skills.remove(name); setConfirm(''); await onReload(); onChange(picked.filter((n) => n !== name)); setNote(''); });
  const known = new Set(skills.map((s) => s.name));
  const all = [...skills, ...picked.filter((s) => !known.has(s)).map((s) => ({ name: s, source: 'not installed', description: '' }))];
  const shown = all.filter((s) => s.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return <fieldset className="flex flex-col gap-1">
    <legend className="mb-1 flex items-center gap-[4px] text-meta text-muted">Skills<InfoTip label="Skills">Skills installed on this PC, plus the ones you import into Ark.</InfoTip></legend>
    <div className="flex flex-wrap gap-1">
      <input aria-label="Filter skills" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} className={`${INPUT} flex-1`} />
      <button type="button" onClick={doImport} className={BTN}>Import skill</button>
    </div>
    {note && <p className="text-meta text-muted">{note}{exists && <> <button type="button" onClick={doReplace} className={BTN}>Replace it</button></>}</p>}
    <ul className="flex max-h-40 flex-col overflow-y-auto rounded-md border border-divider">
      {shown.length === 0 && <li className="px-1 py-0.5 text-muted">No skills match.</li>}
      {shown.map((s) => <li key={s.name}><label className="flex cursor-pointer items-center gap-1 px-1 py-0.5 hover:bg-raised/50">
        <input type="checkbox" checked={picked.includes(s.name)} onChange={() => onChange(picked.includes(s.name) ? picked.filter((n) => n !== s.name) : [...picked, s.name])} className="accent-neutral-light" />
        <span>{s.name}</span><span className="text-meta text-muted">{SOURCE_LABEL[s.source] ?? s.source}</span>
      </label>
        {s.source === 'ark' && <span className="flex items-center gap-1 px-1 pb-0.5">
          {confirm === s.name
            ? <><button type="button" onClick={() => doRemove(s.name)} className={BTN}>Remove from Ark</button><button type="button" onClick={() => setConfirm('')} className={BTN}>Cancel</button></>
            : <button type="button" onClick={() => setConfirm(s.name)} className={BTN}>Remove</button>}
        </span>}
      </li>)}
    </ul>{children}
  </fieldset>;
}
