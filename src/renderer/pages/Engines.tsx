import { useState } from 'react';
import type { LocalEngine } from '@shared/agent-file';
import type { UsageState } from '@shared/types';
import { AGENT_NAME, type Navigate } from '../agents';
import { AgentTag } from '../components/AgentTag';
import { InfoTip } from '../components/InfoTip';
import { Select } from '../components/Select';
import { BUTTON, INPUT } from '../components/ui';
import { readable } from '../errors';
import { useCatalog } from '../hooks/useCatalog';
import { AccountStatus } from './Accounts';

const TITLE = 'Engines on this machine';

/** Settings > Integrations: one row per engine (account, plan, version), and a way to point Ark at an engine it did not find. */
export function EnginesSection({ state, onNavigate }: { state: UsageState | null; onNavigate: Navigate }) {
  const { engines, error, reload } = useCatalog();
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
    <section className="flex flex-col gap-1 border-b border-divider pb-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-[4px] text-body">
          {TITLE}
          <InfoTip label={TITLE}>
            <p>Ark finds these engines on your PATH and reads which account each one is signed in with. It never signs in for you.</p>
            <p>Choose the engine and model of each agent in Settings &gt; Agents.</p>
          </InfoTip>
        </h2>
        <button onClick={() => setAdding(!adding)} aria-expanded={adding} className="rounded-xs text-muted underline-offset-4 hover:text-secondary hover:underline">
          Add manually
        </button>
      </div>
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
      {(problem ?? error) && <p role="alert" className="text-muted">{problem ?? error}</p>}
      {state === null && <p className="text-muted">Looking for engines on this machine.</p>}
      <ul className="flex flex-col">
        {state?.agents.map((a) => {
          // the usage view only looks on PATH; the engine list also knows the paths added by hand (and has no OpenCode)
          const found = engines.find((e) => e.id === a.id);
          const installed = a.installed || found?.installed;
          const facts = installed ? [a.account?.plan, found?.version ?? a.version, found?.manual && 'manual'].filter(Boolean).join(' · ') : 'not installed';
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-x-1 gap-y-0.5 border-t border-divider py-1.5 first:border-t-0">
              <AgentTag id={a.id} />
              {a.installed ? (
                <button onClick={() => onNavigate({ name: 'agent', id: a.id })} className="w-13 shrink-0 rounded-xs text-left text-secondary underline-offset-4 hover:underline">
                  {AGENT_NAME[a.id]}
                </button>
              ) : (
                <span className="w-13 shrink-0 text-secondary">{AGENT_NAME[a.id]}</span>
              )}
              {installed && <AccountStatus a={a} />}
              <span className="ml-auto shrink-0 text-meta text-muted">{facts}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
