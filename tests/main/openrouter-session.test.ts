import { expect, test, vi } from 'vitest';
import type { ChatEvent } from '@shared/types';
import { startOpenRouterSession } from '../../src/main/services/engines/openrouter-session';
import { BUILD_TOOLS, type BuildFiles } from '../../src/main/services/openrouter/build-files';

const model = 'vendor/chat:free';
const secret = 'sk-or-v1-test-secret';
const instructions = 'Answer concisely.';
const choices = [{ message: { role: 'assistant', content: 'A cat.' }, finish_reason: 'stop' }];

function setup(tools?: Pick<BuildFiles, 'execute'>) {
  const files = tools && { startTurn: vi.fn(), ...tools };
  const fetchFn = vi.fn<typeof fetch>();
  const key = vi.fn(() => secret);
  const session = startOpenRouterSession({ model, instructions, key, fetchFn, files });
  const events: ChatEvent[] = [];
  session.onEvent((e) => events.push(e));
  const done = () => vi.waitFor(() => expect(session.busy).toBe(false), { interval: 1 });
  const body = (index: number) => JSON.parse(String(fetchFn.mock.calls[index][1]?.body));
  return { session, key, fetchFn, events, body, done, files };
}

test('sends only chat messages, reports the routed model, tokens and cost, and remembers successful turns', async () => {
  const { session, key, fetchFn, events, body, done } = setup();
  fetchFn.mockResolvedValueOnce(Response.json({
    model: 'vendor/routed',
    choices,
    usage: { prompt_tokens: 40, prompt_tokens_details: { cached_tokens: 10 }, completion_tokens: 3, cost: 0.00012 },
  }));
  session.send('What is this?', [{ mime: 'image/png', data: 'AAAA' }]);
  expect(session.busy).toBe(true);
  expect(() => session.send('Another')).toThrow('busy');
  await done();
  expect(fetchFn).toHaveBeenCalledWith('https://openrouter.ai/api/v1/chat/completions', expect.objectContaining({
    method: 'POST', redirect: 'error', signal: expect.any(AbortSignal),
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
  }));
  const messages = [
    { role: 'system', content: instructions },
    { role: 'user', content: [
      { type: 'text', text: 'What is this?' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ] },
  ];
  expect(body(0)).toEqual({ model, messages });
  expect(events).toEqual([
    { type: 'message', text: 'A cat.' },
    { type: 'turn', model: 'vendor/routed', tokens: { input: 40, cached: 10, output: 3, costUsd: 0.00012 } },
  ]);
  key.mockReturnValueOnce('sk-or-v1-replacement');
  fetchFn.mockResolvedValueOnce(Response.json({ choices, usage: { cost: 0 } }));
  session.send('Really?');
  await done();
  expect(fetchFn.mock.calls[1][1]?.headers).toMatchObject({ Authorization: 'Bearer sk-or-v1-replacement' });
  expect(body(1).messages).toEqual([...messages, choices[0].message, { role: 'user', content: 'Really?' }]);
  expect(events.at(-1)).toEqual({ type: 'turn', model, tokens: { input: 0, cached: 0, output: 0, costUsd: 0 } });
});

test('rejects invalid and unsupported models before reading credentials', () => {
  const key = vi.fn(() => secret);
  for (const id of ['bad id', 'mistralai/voxtral-mini-realtime-2602', 'vendor/test:batch', 'vendor/test:online']) {
    expect(() => startOpenRouterSession({ model: id, instructions, key })).toThrow(/model/i);
  }
  expect(key).not.toHaveBeenCalled();
});

test('no tools or compaction are available', () => {
  const { session, fetchFn } = setup();
  expect(() => session.answer('tool', true)).toThrow('This request is no longer pending');
  expect(() => session.compact()).toThrow(/compact/i);
  expect(fetchFn).not.toHaveBeenCalled();
});

test('disconnected sessions do not send credentials or leak secure storage errors', async () => {
  const { session, key, fetchFn, events, done } = setup();
  key.mockImplementationOnce(() => { throw new Error(secret); });
  session.send('hello');
  await done();
  expect(fetchFn).not.toHaveBeenCalled();
  expect(events).toEqual([{ type: 'error', kind: 'engine', detail: 'OpenRouter is not connected.' }]);
});

test.each([
  ['network error', () => Promise.reject(new Error(secret))],
  ['invalid key', async () => new Response(secret, { status: 401 })],
  ['error on HTTP 200', async () => Response.json({ error: { code: 402, message: secret }, choices })],
  ['malformed JSON', async () => new Response(secret)],
  ['empty message', async () => Response.json({ choices: [{ message: { content: ' ' } }] })],
  ['echoed key', async () => Response.json({ choices: [{ message: { content: secret } }] })],
  ['partial error', async () => Response.json({ choices: [{ finish_reason: 'error', message: { content: 'partial' } }] })],
] as const)('%s does not leak secrets or enter history', async (_, response) => {
  const { session, fetchFn, events, body, done } = setup();
  fetchFn.mockImplementationOnce(response)
    .mockResolvedValueOnce(Response.json({ choices, usage: { prompt_tokens: -1, cost: 'unknown' } }));
  session.send('discard');
  await done();
  expect(events).toEqual([{ type: 'error', kind: 'engine', detail: expect.stringContaining('OpenRouter') }]);
  expect(JSON.stringify(events)).not.toContain(secret);
  session.send('retry');
  await done();
  expect(body(1).messages).toEqual([{ role: 'system', content: instructions }, { role: 'user', content: 'retry' }]);
  expect(events.at(-1)).toEqual({ type: 'turn', model, tokens: { input: 0, cached: 0, output: 0 } });
});

test('stop aborts pending requests, ignores late replies and ends the session', async () => {
  const { session, fetchFn, events } = setup();
  let resolve!: (response: Response) => void;
  fetchFn.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
  session.send('hello');
  session.stop();
  expect(fetchFn.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(session.busy).toBe(false);
  expect(() => session.send('again')).toThrow('session ended');
  resolve(Response.json({ choices }));
  await new Promise((r) => setImmediate(r));
  expect(events).toEqual([]);
});

test('timeout aborts the request and frees the session for another turn', async () => {
  vi.useFakeTimers();
  try {
    const { session, fetchFn, events } = setup();
    fetchFn.mockImplementationOnce((_, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error(secret)));
    }));
    session.send('hello');
    await vi.runAllTimersAsync();
    expect(fetchFn.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(session.busy).toBe(false);
    expect(events).toEqual([{ type: 'error', kind: 'engine', detail: expect.stringMatching(/timed out/i) }]);
  } finally {
    vi.useRealTimers();
  }
});

const file = { path: 'example.ts', content: 'export {};' };
const approval = { engine: 'openrouter', tool: 'Write', input: { file_path: 'D:\\build\\example.ts' }, cwd: 'D:\\build' } as const;
const call = (id: string, name: string, args: unknown) =>
  ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const write = call('provider-id', 'write_file', file);
const read = call('read', 'read_file', { path: file.path });
const reasoning_details = [{ type: 'reasoning.encrypted', data: 'opaque' }];
function toolResponse(calls: unknown[] = [write], finish_reason = 'tool_calls') {
  const message = { role: 'assistant', content: 'intermediate', tool_calls: calls, reasoning_details };
  const usage = { prompt_tokens: 40, prompt_tokens_details: { cached_tokens: 3 }, completion_tokens: 5, cost: 0.125 };
  return Response.json({ choices: [{ finish_reason, message }], usage });
}

test('builders wait for approval and execute sequentially, forwarding call IDs and summing usage once', async () => {
  const execute = vi.fn<BuildFiles['execute']>()
    .mockImplementationOnce(async (_, __, approve) => await approve(approval, file.path) ? 'Written.' : 'Denied.')
    .mockResolvedValueOnce(file.content);
  const { session, fetchFn, events, body, done, files } = setup({ execute });
  fetchFn.mockResolvedValueOnce(toolResponse([write, read]))
    .mockResolvedValueOnce(Response.json({ choices, usage: { prompt_tokens: 50, completion_tokens: 8, cost: 0.25 } }))
    .mockResolvedValueOnce(Response.json({ choices }));
  session.send('build');
  await vi.waitFor(() => expect(events.length).toBe(2), { interval: 1 });
  expect(session.busy).toBe(true);
  expect(body(0)).toMatchObject({ tools: BUILD_TOOLS, provider: { require_parameters: true } });
  expect(events).toEqual([
    { type: 'activity', action: 'editing' },
    { type: 'approval', id: expect.any(String), tool: 'Write', detail: file.path, request: approval },
  ]);
  expect(execute).toHaveBeenCalledTimes(1);
  expect(execute).toHaveBeenCalledWith('write_file', file, expect.any(Function), expect.any(AbortSignal));
  expect(fetchFn).toHaveBeenCalledTimes(1);
  const card = events.find((e) => e.type === 'approval')!;
  expect(() => session.answer(write.id, true)).toThrow('no longer pending');
  session.answer(card.id, true);
  expect(() => session.answer(card.id, true)).toThrow('no longer pending');
  await done();
  expect(body(1).messages.slice(2)).toEqual([
    { role: 'assistant', content: 'intermediate', tool_calls: [write, read], reasoning_details },
    { role: 'tool', tool_call_id: write.id, content: 'Written.' },
    { role: 'tool', tool_call_id: read.id, content: file.content },
  ]);
  expect(events.slice(2)).toEqual([
    { type: 'activity', action: 'reading' },
    { type: 'message', text: 'A cat.' },
    { type: 'turn', model, tokens: { input: 90, cached: 3, output: 13, costUsd: 0.375 } },
  ]);
  session.send('next');
  await done();
  expect(body(2).messages).toEqual([...body(0).messages, choices[0].message, { role: 'user', content: 'next' }]);
  expect(files!.startTurn).toHaveBeenCalledTimes(2);
});

test('a synchronous denial becomes a tool result, and a missing charge leaves the total unknown', async () => {
  const execute = vi.fn<BuildFiles['execute']>(async (_, __, approve) =>
    await approve(approval, file.path) ? 'Written.' : 'Denied.');
  const { session, fetchFn, events, body, done } = setup({ execute });
  fetchFn.mockResolvedValueOnce(toolResponse()).mockResolvedValueOnce(Response.json({ choices }));
  session.onEvent((e) => { if (e.type === 'approval') session.answer(e.id, false); });
  session.send('build');
  await done();
  expect(body(1).messages.at(-1)).toEqual({ role: 'tool', tool_call_id: write.id, content: 'Denied.' });
  expect(events.at(-1)).toEqual({ type: 'turn', model, tokens: { input: 40, cached: 3, output: 5 } });
});

test('ordinary chats reject unsolicited tools, including intermediate text', async () => {
  const { session, fetchFn, events, body, done } = setup();
  fetchFn.mockResolvedValueOnce(toolResponse());
  session.send('hello');
  await done();
  expect(body(0)).not.toHaveProperty('tools');
  expect(body(0)).not.toHaveProperty('provider');
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(events).toEqual([{ type: 'error', kind: 'engine', detail: expect.stringContaining('OpenRouter') }]);
});

test.each([
  ['truncated request', () => toolResponse([write], 'length')],
  ['provider error', () => toolResponse([write], 'error')],
  ['malformed function name', () => toolResponse([write, call('run', 'rm -rf .', {})])],
  ['duplicate ID', () => toolResponse([write, write])],
  ['large arguments', () => toolResponse([call('big', 'write_file', { content: 'x'.repeat(530000) })])],
  ['large response', () => toolResponse([call('big', 'write_file', { content: 'x'.repeat(2100000) })])],
  ['key in arguments', () => toolResponse([call('key', 'write_file', { content: secret })])],
] as const)('rejects a batch with %s before the first file operation', async (_, response) => {
  const execute = vi.fn<BuildFiles['execute']>();
  const { session, fetchFn, events, done } = setup({ execute });
  fetchFn.mockResolvedValueOnce(response());
  session.send('build');
  await done();
  expect(execute).not.toHaveBeenCalled();
  expect(events).toEqual([{ type: 'error', kind: 'engine', detail: expect.stringContaining('OpenRouter') }]);
  expect(JSON.stringify(events)).not.toContain(secret);
});

test.each([
  ['an unknown tool', call('run', 'shell', { command: 'dir' }), '{"command":"dir"}'],
  ['malformed arguments', { ...read, id: 'run', function: { name: 'read_file', arguments: '{' } }, '{}'],
])('a batch with %s runs nothing and lets the model correct it', async (_, bad, echoed) => {
  const execute = vi.fn<BuildFiles['execute']>().mockResolvedValue('Written.');
  const { session, fetchFn, events, body, done } = setup({ execute });
  fetchFn.mockResolvedValueOnce(toolResponse([write, bad]))
    .mockResolvedValueOnce(toolResponse([write]))
    .mockResolvedValueOnce(Response.json({ choices }));
  session.send('build');
  await done();
  const [assistant, ...results] = body(1).messages.slice(-3);
  expect(assistant.tool_calls[1].function.arguments).toBe(echoed);
  expect(results).toEqual([write.id, 'run'].map((id) => ({ role: 'tool', tool_call_id: id, content: expect.stringContaining('None of its calls ran') })));
  expect(execute).toHaveBeenCalledTimes(1);
  expect(events.at(-1)).toMatchObject({ type: 'turn' });
});

test.each(['stop', 'timeout'])('%s cancels pending approvals, file operations and subsequent requests', async (action) => {
  const approved = vi.fn();
  const execute = vi.fn<BuildFiles['execute']>(async (_, __, approve) => {
    approved(await approve(approval, file.path));
    return 'Cancelled.';
  });
  const { session, fetchFn, events } = setup({ execute });
  fetchFn.mockResolvedValueOnce(toolResponse([write, read]));
  vi.useFakeTimers();
  try {
    session.send('build');
    await vi.advanceTimersByTimeAsync(0);
    const card = events.find((e) => e.type === 'approval')!;
    if (action === 'stop') session.stop();
    await vi.runAllTimersAsync();
    expect(execute.mock.calls[0][3].aborted).toBe(true);
    expect(approved).toHaveBeenCalledWith(false);
    expect(() => session.answer(card.id, true)).toThrow('no longer pending');
    expect(session.busy).toBe(false);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(events.slice(2)).toEqual(action === 'stop' ? [] : [{ type: 'error', kind: 'engine', detail: expect.stringMatching(/timed out/i) }]);
  } finally {
    vi.useRealTimers();
  }
});

test('past the round limit nothing runs and the turn ends without a partial answer when the model keeps calling tools', async () => {
  const execute = vi.fn<BuildFiles['execute']>().mockResolvedValue('contents');
  const { session, fetchFn, events, done } = setup({ execute });
  fetchFn.mockImplementation(async () => toolResponse([read]));
  session.send('build');
  await done();
  expect(fetchFn).toHaveBeenCalledTimes(50);
  expect(execute).toHaveBeenCalledTimes(48);
  expect(events.filter((e) => e.type !== 'activity')).toEqual([{ type: 'error', kind: 'engine', detail: expect.stringMatching(/limit/) }]);
});

test.each([
  ['call count', 'contents', 150, 3],
  ['bytes', 'x'.repeat(128 * 1024), 16, 1],
] as const)('past the cumulative %s limit the model is asked for its report', async (_, result, operations, rounds) => {
  const execute = vi.fn<BuildFiles['execute']>().mockResolvedValue(result);
  const { session, fetchFn, events, body, done } = setup({ execute });
  const calls = Array.from({ length: 60 }, (__, i) => ({ ...read, id: String(i) }));
  for (let i = 0; i < rounds; i++) fetchFn.mockResolvedValueOnce(toolResponse(calls));
  fetchFn.mockResolvedValueOnce(Response.json({ choices }));
  session.send('build');
  await done();
  expect(execute).toHaveBeenCalledTimes(operations);
  // Every call still gets a result: providers refuse a history with unanswered ones.
  expect(body(rounds).messages.slice(-60).map((m: { tool_call_id: string }) => m.tool_call_id)).toEqual(calls.map((c) => c.id));
  expect(body(rounds).messages.at(-1).content).toMatch(/Write your report now/);
  expect(events.at(-1)).toMatchObject({ type: 'turn' });
});

test('a provider failure after a read leaves no file data, partial output or reasoning in events or history', async () => {
  const execute = vi.fn<BuildFiles['execute']>().mockResolvedValue('private file data');
  const { session, fetchFn, events, body, done } = setup({ execute });
  fetchFn.mockResolvedValueOnce(toolResponse([read]))
    .mockResolvedValueOnce(Response.json({ error: { code: 400, message: secret } }))
    .mockResolvedValueOnce(Response.json({ choices }));
  session.send('build');
  await done();
  expect(body(1).messages.at(-1)).toEqual({ role: 'tool', tool_call_id: 'read', content: 'private file data' });
  expect(events).toEqual([
    { type: 'activity', action: 'reading' },
    { type: 'error', kind: 'engine', detail: expect.stringContaining('OpenRouter') },
  ]);
  expect(JSON.stringify(events)).not.toContain(secret);
  session.send('retry');
  await done();
  expect(body(2).messages).toEqual([{ role: 'system', content: instructions }, { role: 'user', content: 'retry' }]);
});
