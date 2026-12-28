import { expect, test } from 'vitest';
import { isLocked, parseAgentFile, serializeAgentFile, validateAgent, type AgentDef } from '@shared/agent-file';
import { agentProblems, atLevel, resolveRun } from '@shared/agent-problems';
import { isOpenRouterChatModel } from '@shared/openrouter';
import { tokensBy } from '@shared/thread-view';
import { estimateUsd } from '@shared/pricing';
import type { ThreadMessage } from '@shared/thread';

const agent: AgentDef = {
  id: 'planner', name: 'Planner', description: '', permissions: 'read-only', tier: 'light', skills: [],
  prompt: 'Plan', engine: { kind: 'model', engine: 'openrouter', model: '~vendor/new-model-3.1:free' },
};

test('a manual ID round trips even outside the catalog and stays fixed across tiers', () => {
  expect(parseAgentFile(serializeAgentFile(agent), agent.id)).toEqual({ ok: true, agent });
  expect(isLocked({ ...agent, lock: false })).toBe(true);
  expect(atLevel({ ...agent, lock: false }, 'heavy').engine).toEqual(agent.engine);
  expect(validateAgent({ ...agent, engine: { ...agent.engine, model: ['vendor/chat'] } }).ok).toBe(false);
});

test('builders keep an explicit OpenRouter model, while missing permissions still default to read-only', () => {
  const builder: AgentDef = { ...agent, permissions: 'build' };
  expect(validateAgent(builder)).toEqual({ ok: true, agent: builder });
  expect(parseAgentFile(serializeAgentFile(builder), builder.id)).toEqual({ ok: true, agent: builder });
  expect(validateAgent({ ...builder, permissions: undefined })).toEqual({ ok: true, agent });
  expect(validateAgent({ ...builder, engine: { ...builder.engine, model: 'vendor/chat:online' } }).ok).toBe(false);
  expect(validateAgent({ ...builder, permissions: 'full' }).ok).toBe(false);
});

test('OpenRouter needs explicit selection and a connection, even if it is the only engine', () => {
  const installed = { claude: false, codex: false, openrouter: true };
  expect(resolveRun(agent, installed)).toMatchObject({ engine: 'openrouter', model: '~vendor/new-model-3.1:free' });
  expect(resolveRun({ ...agent, engine: { kind: 'auto' } }, installed, false, 'openrouter')).toHaveProperty('error');
  expect(agentProblems(agent, new Set(), [])).toEqual([expect.stringContaining('Integrations')]);
});

test('chat IDs and Voxtral realtime IDs cannot be interchanged', () => {
  const id = 'mistralai/voxtral-mini-transcribe-realtime-3';
  expect(isOpenRouterChatModel(id)).toBe(false);
  for (const bad of ['vendor', 'vendor/', '/chat', 'a/b c', 'a/b?key=x', 'a/b:online', 'a/b:batch', 'vendor/' + 'a'.repeat(260)]) {
    expect(isOpenRouterChatModel(bad)).toBe(false);
  }
});

test('cost totals use the reported price only when all turns supplied one', () => {
  const turn = (costUsd?: number): ThreadMessage => ({
    kind: 'agent', agent: 'a', model: 'vendor/chat', text: 'ok', seq: 1, at: 1,
    tokens: { input: 5, cached: 0, output: 1, costUsd },
  });
  const total = (...messages: ThreadMessage[]) => estimateUsd('vendor/chat', tokensBy(messages, (m) => m.agent).a);
  expect(total(turn(0.1), turn(0.2))).toBeCloseTo(0.3);
  expect(total(turn(0))).toBe(0);
  expect(total(turn(0.1), turn(), turn(0.2))).toBeUndefined();
  expect(total(turn(), turn(0.2))).toBeUndefined();
});
