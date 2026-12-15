import { useEffect, useState } from 'react';
import type { ThreadActivity } from '@shared/activity';

/**
 * What the agent or Ark is doing now. Kept apart from the thread list on purpose: a change redraws only the
 * components that call this hook, never the message list.
 */
export function useActivity(threadId: string | undefined): ThreadActivity | undefined {
  const [state, setState] = useState<{ id: string; activity: ThreadActivity | undefined }>();
  useEffect(() => {
    if (!threadId) return;
    let live = true;
    let pushed = false;
    const off = window.ark.threads.onActivity((id, activity) => {
      if (id === threadId) {
        pushed = true;
        setState({ id, activity });
      }
    });
    // A thread opened mid-turn: the current value, unless a push already arrived.
    window.ark.threads.activity(threadId).then(
      (activity) => live && !pushed && setState({ id: threadId, activity }),
      () => undefined,
    );
    return () => {
      live = false;
      off();
    };
  }, [threadId]);
  return state && state.id === threadId ? state.activity : undefined;
}
