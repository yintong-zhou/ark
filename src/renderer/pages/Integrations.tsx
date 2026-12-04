import { Page } from '../components/Page';
import { StatuslineSection } from './StatuslineConnect';

/** Settings > Integrations: what Ark connects to outside itself. */
export function Integrations() {
  return (
    <Page title="Integrations" meta={['Claude Code status line']} narrow>
      <section className="flex flex-col gap-1">
        <h2 className="text-body">Claude Code status line</h2>
        <StatuslineSection />
      </section>
    </Page>
  );
}
