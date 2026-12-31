import type { UsageState } from '@shared/types';
import type { Navigate } from '../agents';
import { OpenRouterSettings } from '../components/OpenRouterSettings';
import { Page } from '../components/Page';
import { EnginesSection } from './Engines';
import { StatuslineInfo, StatuslineSection } from './StatuslineConnect';

/** Settings > Integrations: what Ark connects to outside itself. The engines on this machine first, then the online services. */
export function Integrations({ state, onNavigate }: { state: UsageState | null; onNavigate: Navigate }) {
  return (
    <Page title="Integrations" meta={['Engines and external services']} narrow>
      <EnginesSection state={state} onNavigate={onNavigate} />
      <section className="flex flex-col gap-1 border-b border-divider pb-3">
        <h2 className="flex items-center gap-[4px] text-body">Claude Code status line<StatuslineInfo /></h2>
        <StatuslineSection />
      </section>
      <OpenRouterSettings />
    </Page>
  );
}
