import { useEffect, useState } from 'react';
import type { AgentDef } from '@shared/agent-file';
import type { Navigate, Screen } from '../agents';
import { AgentAvatar } from './Avatar';
import { ArrowIcon, NavIcon, UsageIcon } from './Icons';
import { Sidebar, SideLabel, SideRow } from './Shell';

/**
 * The menu of Settings: general, integrations (with a page per engine) and the agent catalog, then the usage screens.
 * It replaces the rail while Settings is open; "Back to app" leaves it.
 */
export function SettingsNav({ screen, onNavigate, onBack }: { screen: Screen; onNavigate: Navigate; onBack: () => void }) {
  const go = (s: Screen) => () => onNavigate(s);
  return (
    <Sidebar
      title="Settings"
      label="Settings"
      header={
        <button onClick={onBack} className="no-drag flex h-4 items-center gap-1 rounded-xs px-1 text-muted hover:text-secondary [&_svg]:size-2">
          <ArrowIcon dir="back" />Back to app
        </button>
      }
    >
      <SideRow lead={<NavIcon kind="general" />} selected={screen.name === 'settings'} onClick={go({ name: 'settings' })}>General</SideRow>
      <SideRow lead={<NavIcon kind="integrations" />} selected={screen.name === 'integrations' || screen.name === 'agent'} onClick={go({ name: 'integrations' })}>Integrations</SideRow>
      <SideRow lead={<NavIcon kind="catalog" />} selected={screen.name === 'agents' || screen.name === 'agent-form' || screen.name === 'head-form'} onClick={go({ name: 'agents' })}>Agents</SideRow>

      <SideLabel>Usage</SideLabel>
      <SideRow lead={<UsageIcon />} selected={screen.name === 'usage'} onClick={go({ name: 'usage' })}>Overview</SideRow>
      <SideRow lead={<NavIcon kind="history" />} selected={screen.name === 'history'} onClick={go({ name: 'history' })}>History</SideRow>
    </Sidebar>
  );
}

/** One chat with each agent of the catalog. */
export function ChatNav({ screen, onNavigate }: { screen: Screen; onNavigate: Navigate }) {
  const [agents, setAgents] = useState<AgentDef[]>([]);
  useEffect(() => {
    let live = true;
    window.ark.catalog.list().then((c) => live && setAgents(c.agents), () => {});
    return () => {
      live = false;
    };
  }, []);
  return (
    <Sidebar title="Chat" label="Chat">
      {agents.length === 0 && <p className="px-1 py-1 text-muted">No agents yet.</p>}
      {agents.map((a) => (
        <SideRow
          key={a.id}
          lead={<AgentAvatar agent={a} name={a.name} size={24} />}
          selected={screen.name === 'chat' && screen.agentId === a.id}
          onClick={() => onNavigate({ name: 'chat', agentId: a.id })}
        >
          {a.name}
        </SideRow>
      ))}
    </Sidebar>
  );
}
