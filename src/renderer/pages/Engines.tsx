import { useState } from 'react';
import type { LocalEngine } from '@shared/agent-file';
import type { EngineInfo, UsageState } from '@shared/types';
import { AGENT_NAME } from '../agents';
import { AgentTag } from '../components/AgentTag';
import { Page } from '../components/Page';
import { Select } from '../components/Select';
import { BUTTON, INPUT } from '../components/ui';
import { readable } from '../errors';
import { useCatalog } from '../hooks/useCatalog';

/** Settings > Agents > Engines: the engines found on this machine. */
export function Engines({ state }: { state: UsageState | null }) {
  const { engines, error, reload } = useCatalog();
  return (
    <Page title="Engines" meta={['The engines the agents run on']} narrow>
      <EngineRow engines={engines} state={state} reload={reload} />
      <p className="text-meta text-muted">Connect OpenRouter in Settings &gt; Integrations. Choose the model for each agent in Catalog.</p>
      {error && <p role="alert" className="text-muted">{error}</p>}
    </Page>
  );
}

/** One line per engine, and a way to point Ark at an engine it did not find. */
function EngineRow({ engines, state, reload }: { engines: EngineInfo[]; state: UsageState | null; reload: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [engine, setEngine] = useState<LocalEngine>('claude');
  const [path, setPath] = useState('');
  const [problem, setProblem] = useState<string>();

  const save = async () => {
    try {
      // main merges this into the saved config, so only the edited engine is sent
      await window.ark.engines.save({ [engine]: { path: path.trim() } });
      setAdding(false);
      setPath('');
      setProblem(undefined);
      await reload();
    } catch (e) {
      setProblem(readable(e));
    }
  };

  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between">
        <h2 className="text-body">Engines on this machine</h2>
        <button onClick={() => setAdding(!adding)} aria-expanded={adding} className="rounded-xs text-muted underline-offset-4 hover:text-secondary hover:underline">
          Add manually
        </button>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1">
        {engines.map((e) => {
          if (e.id === 'openrouter') return null;
          const plan = state?.agents.find((a) => a.id === e.id)?.account?.plan;
          return (
            <li key={e.id} className="flex items-center gap-1">
              <AgentTag id={e.id} />
              <span className="text-secondary">{AGENT_NAME[e.id]}</span>
              {e.installed ? (
                <span className="flex gap-1 text-muted">
                  {plan && <span>{plan}</span>}
                  {e.version && <span>{e.version}</span>}
                  {e.manual && <span>manual</span>}
                </span>
              ) : (
                <span className="text-muted">not installed</span>
              )}
            </li>
          );
        })}
      </ul>
      {adding && (
        <div className="flex flex-wrap items-center gap-1">
          <Select label="Engine" value={engine} onChange={(v) => setEngine(v as LocalEngine)} options={[{ value: 'claude', label: 'Claude Code' }, { value: 'codex', label: 'Codex' }]} />
          <input
            aria-label="Path"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="C:\path\to\engine.exe"
            className={`${INPUT} min-w-40 flex-1`}
          />
          <button onClick={save} disabled={!path.trim()} className={BUTTON}>Save</button>
        </div>
      )}
      {problem && <p role="alert" className="text-muted">{problem}</p>}
    </section>
  );
}
