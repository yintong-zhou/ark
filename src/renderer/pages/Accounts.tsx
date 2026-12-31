import { useState } from 'react';
import type { AgentId, AgentStatus } from '@shared/types';
import { AGENT_NAME } from '../agents';

const LOGIN: Record<AgentId, string> = { claude: 'claude', codex: 'codex login', opencode: 'opencode auth login' };
const METHOD = { subscription: 'Subscription', apiKey: 'API key', unknown: 'Unknown method' } as const;

/** Read-only: which account an engine is signed in with, or the command to sign in. Ark never signs in on your behalf. */
export function AccountStatus({ a }: { a: AgentStatus }) {
  const [copied, setCopied] = useState(false);
  if (!a.account) return <span className="text-muted">Account unknown: Ark couldn&apos;t read it from {AGENT_NAME[a.id]}</span>;
  if (a.account.loggedIn) {
    return (
      <span className="flex min-w-0 flex-wrap gap-x-2 break-words">
        <span>{a.account.email ?? 'Signed in'}</span>
        <span className="text-muted">{METHOD[a.account.method]}</span>
      </span>
    );
  }
  const copy = async () => {
    await navigator.clipboard.writeText(LOGIN[a.id]);
    setCopied(true);
  };
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="text-muted">Not signed in. Run</span>
      <code className="rounded-xs bg-raised px-0.5 font-mono text-secondary">{LOGIN[a.id]}</code>
      <button onClick={copy} className="rounded-xs text-secondary underline-offset-4 hover:underline">{copied ? 'Copied' : 'Copy'}</button>
    </span>
  );
}
