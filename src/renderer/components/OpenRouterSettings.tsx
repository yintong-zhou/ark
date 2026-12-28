import { useEffect, useRef, useState } from 'react';
import { readable } from '../errors';
import { StatusChip } from './Page';
import { BUTTON, INPUT } from './ui';

export function OpenRouterSettings() {
  const [connected, setConnected] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    window.ark.openrouter.configured().then(setConnected, (e) => setError(readable(e)));
  }, []);

  const update = async (connect: boolean) => {
    if (!field.current || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (connect) await window.ark.openrouter.connect(field.current.value);
      else await window.ark.openrouter.disconnect();
      setConnected(connect);
    } catch (e) { setError(readable(e)); }
    finally {
      if (field.current) field.current.value = '';
      setBusy(false);
    }
  };

  return <section className="flex flex-col gap-1 border-b border-divider pb-3">
    <h2 className="flex items-center gap-1 text-body">OpenRouter
      {connected !== undefined && <StatusChip tone={connected ? 'live' : 'idle'}>{connected ? 'Connected' : 'Disconnected'}</StatusChip>}
    </h2>
    <p className="text-meta text-muted">Ark verifies your API key and encrypts it on this PC. Select OpenRouter in Chat or in the agent catalog. API usage may incur charges.</p>
    <form className="flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); void update(true); }}>
      <input ref={field} type="password" autoComplete="off" spellCheck={false} required disabled={busy}
        aria-label="OpenRouter API key" placeholder={connected ? 'New API key' : 'OpenRouter API key (sk-or-...)'} className={`${INPUT} flex-1`} />
      <button className={BUTTON} disabled={busy || connected === undefined}>{busy ? 'Saving...' : connected ? 'Replace key' : 'Connect'}</button>
      {connected && <button type="button" className={BUTTON} disabled={busy} onClick={() => void update(false)}>Disconnect</button>}
    </form>
    {error && <p role="alert" className="text-meta text-warning-text">{error}</p>}
  </section>;
}
