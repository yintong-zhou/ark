import { useEffect, useRef, useState } from 'react';
import { documentLink } from '@shared/document-link';
import type { ChatEntry } from '@shared/chat-log';
import { formatEngineSetting, type AgentDef } from '@shared/agent-file';
import { isOpenRouterChatModel } from '@shared/openrouter';
import { ChatModel } from '../components/AgentFields';
import { Select } from '../components/Select';
import { AgentAvatar, Avatar } from '../components/Avatar';
import { Composer } from '../components/Composer';
import { shortModel } from '../components/glyphs';
import { ModelMark } from '../components/Logos';
import { Markdown } from '../components/Markdown';
import { Empty, PaneHeader, Page } from '../components/Page';
import type { Navigate } from '../agents';
import { TokenLine } from '../components/TokenLine';
import { BUTTON, CTA } from '../components/ui';
import { readable } from '../errors';
import { useChat } from '../hooks/useChat';
import { PermissionSelect } from '../components/PermissionSelect';
import type { PermissionMode } from '@shared/permissions';

/** What the Chat area shows before an agent is picked from its list. */
export function ChatEmpty({ onNavigate }: { onNavigate: Navigate }) {
  return (
    <>
      <PaneHeader title="Chat" meta={['A private chat with one of your agents']} />
      <Empty title="Pick an agent" action={<button onClick={() => onNavigate({ name: 'agents' })} className={BUTTON}>Open the agent catalog</button>}>
        Choose an agent, then use its saved model or select OpenRouter for this chat.
      </Empty>
    </>
  );
}

/** Only local engines require a project folder. A model override lasts for this chat. */
export function Chat({ agentId }: { agentId: string }) {
  const { started, starting, state, start, send } = useChat();
  const [agent, setAgent] = useState<AgentDef>();
  const [connected, setConnected] = useState(false);
  const [override, setOverride] = useState<string>();
  const saved = agent?.engine.kind === 'model' && agent.engine.engine === 'openrouter' ? agent.engine.model : undefined;
  const model = override ?? saved;
  const remote = model !== undefined;
  const [folder, setFolder] = useState<string | null>(null);
  const [problem, setProblem] = useState<string>();
  const [text, setText] = useState('');
  const [document, setDocument] = useState<{ name: string; text: string }>();
  const [mode, setMode] = useState<PermissionMode>('full');
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.ark.openrouter.configured().then(setConnected, (e) => setProblem(readable(e)));
    window.ark.catalog.list().then((c) => setAgent(c.agents.find((a) => a.id === agentId)), (e) => setProblem(readable(e)));
  }, [agentId]);
  const agentName = agent?.name ?? agentId;
  // keep the latest reply and the composer in view
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [state.entries]);

  const choose = async () => {
    try {
      const picked = await window.ark.chat.pickFolder();
      if (picked) setFolder(picked);
    } catch (e) {
      setProblem(readable(e));
    }
  };
  const begin = async () => {
    if (remote ? !isOpenRouterChatModel(model) : !folder) return;
    try {
      setProblem(undefined);
      await start(agentId, remote ? null : folder, mode, model);
    } catch (e) {
      setProblem(readable(e));
    }
  };
  const submit = () => {
    const t = text.trim();
    if (!t || state.busy || state.ended) return;
    setText('');
    void send(t);
  };

  if (!started) {
    return (
      <Page title={`Chat with ${agentName}`} meta={['Model changes apply to this chat only']} narrow>
        {agent && saved === undefined && <div className="flex flex-col gap-0.5">
          <span className="text-meta text-muted">Model</span>
          <Select label="Model" value={remote ? 'openrouter' : 'default'} disabled={starting}
            options={[{ value: 'default', label: `Agent default (${formatEngineSetting(agent.engine)})` }, { value: 'openrouter', label: 'OpenRouter' }]}
            onChange={(v) => { setOverride(v === 'openrouter' ? '' : undefined); setProblem(undefined); }} />
        </div>}
        {remote ? <section className="flex flex-col gap-1">
          <span className="text-meta text-muted">OpenRouter chat model</span>
          <ChatModel value={model} onChange={setOverride} connected={connected} />
        </section> : <section className="flex flex-col gap-1">
          <span className="text-meta text-muted">Project folder</span>
          <div className="flex items-center gap-2">
            <button onClick={choose} className={BUTTON}>Choose folder</button>
            {folder && <span className="min-w-0 break-all">{folder}</span>}
          </div>
          <div className="mt-2 flex items-center gap-1">
            <PermissionSelect value={mode} onChange={setMode} disabled={starting} readOnly />
            <span className="text-meta text-muted">Read-only advisor</span>
          </div>
        </section>}
        <div>
          <button onClick={begin} disabled={starting || !agent || (remote ? !connected || !isOpenRouterChatModel(model) : !folder)} className={CTA}>Start chat</button>
        </div>
        {problem && <p role="alert" className="text-muted">{problem}</p>}
      </Page>
    );
  }

  const openLink = async (href: string) => {
    if (!folder || started.engine === 'openrouter') return;
    const root = { kind: 'project' as const, id: started.chatId };
    const target = documentLink(href, [{ dir: folder, root }], root);
    if (!target) {
      setProblem('Cannot open this link: it does not name a document inside this folder.');
      return;
    }
    try {
      const result = await window.ark.chat.readFile(started.chatId, target.rel);
      setDocument({ name: target.rel, text: result.kind === 'text' ? result.text : result.kind === 'binary' ? 'This file is binary.' : 'This file is too large to display.' });
      setProblem(undefined);
    } catch (e) { setProblem(readable(e)); }
  };

  return (
    <>
      <PaneHeader title={agentName} meta={started.engine === 'openrouter' ? ['OpenRouter', started.model] : [started.model, 'Read-only advisor', folder ?? ''].filter(Boolean)} />
      {problem && <p role="alert" className="px-3 text-muted">{problem}</p>}
      {document ? <div className="min-h-0 flex-1 overflow-auto p-3"><button className={BUTTON} onClick={() => setDocument(undefined)}>Back to chat</button><h2 className="head my-1">{document.name}</h2><pre className="whitespace-pre-wrap break-words">{document.text}</pre></div> : <div className="min-h-0 flex-1 overflow-y-auto">
        <ol className="flex max-w-[960px] flex-col pb-2">
          {state.entries.map((e, i) => (
            <Entry key={i} e={e} agentName={agentName} agent={agent} onLink={(href) => void openLink(href)} />
          ))}
        </ol>
        <div ref={end} />
      </div>}
      <Composer
        tools={started.engine === 'openrouter' ? <span className="text-meta text-muted">OpenRouter</span> : <PermissionSelect value={mode} onChange={setMode} disabled readOnly />}
        label={`Message ${agentName}`}
        placeholder={`Message ${agentName}`}
        value={text}
        onChange={setText}
        onSubmit={async () => {
          submit();
          return true;
        }}
        disabled={state.busy || state.ended}
      />
    </>
  );
}

function Entry({ e, agentName, agent, onLink }: { e: ChatEntry; agentName: string; agent?: AgentDef; onLink: (href: string) => void }) {
  if (e.role === 'error') {
    return <li role="alert" className="mt-2 whitespace-pre-wrap break-words pl-10 pr-3 text-meta text-muted">{e.text}</li>;
  }
  const you = e.role === 'user';
  const author = you ? 'You' : agentName;
  return (
    <li className="mt-2 flex gap-2 px-3 hover:bg-raised/30">
      {you ? <Avatar text="You" you /> : <AgentAvatar agent={agent} name={author} />}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1">
          <span className="head">{author}</span>
          {e.model && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-raised px-1 text-meta text-muted" title={e.model}>
              <ModelMark model={e.model} />
              {shortModel(e.model)}
            </span>
          )}
        </div>
        {e.text && (you ? <p className="whitespace-pre-wrap break-words">{e.text}</p> : <Markdown text={e.text} onLink={onLink} />)}
        {e.tokens && <TokenLine tokens={e.tokens} />}
      </div>
    </li>
  );
}
