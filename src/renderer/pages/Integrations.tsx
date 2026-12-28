import { OpenRouterSettings } from '../components/OpenRouterSettings';
import { Page } from '../components/Page';
import { StatuslineInfo, StatuslineSection } from './StatuslineConnect';

/** Settings > Integrations: what Ark connects to outside itself. */
export function Integrations() {
  return (
    <Page title="Integrations" meta={['External services']} narrow>
      <OpenRouterSettings />
      <section className="flex flex-col gap-1">
        <h2 className="flex items-center gap-[4px] text-body">Claude Code status line<StatuslineInfo /></h2>
        <StatuslineSection />
      </section>
    </Page>
  );
}
