import { useEffect, useState, type ReactNode } from 'react';
import type { ContextMode, ThemeMode, ViewMode } from '@shared/types';
import { AGENT_NAME } from '../agents';
import { Choice } from '../components/Choice';
import { InfoTip } from '../components/InfoTip';
import { Page } from '../components/Page';
import { applyTheme } from '../theme';
import { INPUT } from '../components/ui';

/** Settings > General: appearance, the usage view and what long sessions do. Integrations, Agents and Usage have their own pages in the same menu. */

const THEMES: [ThemeMode, string][] = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
const MODES: [ContextMode, string][] = [['handoff', 'Handoff'], ['compact', 'Auto compact']];
const VIEWS: ViewMode[] = ['compact', 'detailed'];

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 border-b border-divider pb-3">
      <h2 className="flex items-center gap-[4px] text-body">{title}{hint && <InfoTip label={title}>{hint}</InfoTip>}</h2>
      {children}
    </section>
  );
}

export function Settings() {
  const [theme, setTheme] = useState<ThemeMode>('system');
  const [view, setView] = useState<ViewMode>('compact');
  const [mode, setMode] = useState<ContextMode>('handoff');
  const [thresholds, setThresholds] = useState({ claude: 40, codex: 40 });
  const [error, setError] = useState('');
  useEffect(() => {
    const s = window.ark.settings;
    s.getTheme().then(setTheme, () => {});
    s.getView().then(setView, () => {});
    Promise.all([s.getContextMode().then(setMode), s.getHandoffThresholds().then(setThresholds)]).catch(() => setError('Could not load the long session settings.'));
  }, []);

  const pickTheme = (t: ThemeMode) => {
    setTheme(t);
    applyTheme(t);
    void window.ark.settings.setTheme(t).catch(() => setError('Could not save the theme.'));
  };
  const pickView = (v: ViewMode) => {
    setView(v);
    void window.ark.settings.setView(v).catch(() => setError('Could not save the usage view.'));
  };

  const pickMode = (m: ContextMode) => {
    const old = mode;
    setMode(m);
    void window.ark.settings.setContextMode(m).catch(() => { setMode(old); setError('Could not save the long session settings.'); });
  };

  return (
    <Page title="General" meta={['Appearance, usage view and long sessions']} narrow>
      <Section title="Appearance" hint="System follows your Windows light or dark mode.">
        <Choice label="Theme" value={theme} options={THEMES} onPick={pickTheme} />
      </Section>
      <Section title="Usage view" hint="How the Usage overview lists sessions.">
        <Choice label="Usage view" value={view} options={VIEWS.map((v): [ViewMode, string] => [v, v[0].toUpperCase() + v.slice(1)])} onPick={pickView} />
      </Section>
      <Section title="Long sessions" hint="What a planning session in a thread does when a turn ends at or above this share of its context. Handoff: the agent writes notes and restarts in a fresh session. Auto compact: the engine summarizes the conversation and the same session goes on.">
        <Choice label="Long sessions" value={mode} options={MODES} onPick={pickMode} />
        <div className="flex flex-wrap gap-3">
          {(['claude', 'codex'] as const).map((engine) => (
            <label key={engine} className="flex items-center gap-1">
              {AGENT_NAME[engine]}
              <input
                aria-label={AGENT_NAME[engine] + ' context threshold'}
                type="number" min={1} max={100} step={1}
                defaultValue={thresholds[engine]}
                key={engine + ':' + thresholds[engine]}
                className={`${INPUT} w-8 tabular-nums`}
                onBlur={(e) => {
                  const percent = Number(e.currentTarget.value);
                  if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
                    e.currentTarget.value = String(thresholds[engine]);
                    setError('Enter a whole number from 1 to 100.');
                    return;
                  }
                  void window.ark.settings.setHandoffThreshold(engine, percent)
                    .then(() => { setThresholds((old) => ({ ...old, [engine]: percent })); setError(''); })
                    .catch(() => setError('Could not save the long session settings.'));
                }}
              />%
            </label>
          ))}
        </div>
      </Section>
      {error && <p role="alert">{error}</p>}
    </Page>
  );
}
