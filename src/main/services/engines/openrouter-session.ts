import { randomUUID } from 'node:crypto';
import type { ImageInput } from '@shared/attachments';
import { isOpenRouterChatModel } from '@shared/openrouter';
import type { ApprovalRequest } from '@shared/permissions';
import { BUILD_TURN_MS } from '@shared/thread';
import type { ChatEvent, TokenCount } from '@shared/types';
import { num, obj, str } from '../json';
import { BUILD_TOOLS, type BuildFiles } from '../openrouter/build-files';
import type { EngineSession } from './session';

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const TIMEOUT_MS = 300_000;
// Each request resends the turn so far, and OpenRouter bills it: enough for a real phase, not an open-ended loop.
const MAX_REQUESTS = 50;
const MAX_CALLS = 150;
const MAX_ARGUMENT_BYTES = 512 * 1024;
const MAX_BYTES = 2 * 1024 * 1024;
const TOOL_NAMES = new Set<string>(BUILD_TOOLS.map((tool) => tool.function.name));
const TOOL_LIMIT = 'OpenRouter reached the file tool limit for this turn.';
const INVALID_CALL = 'OpenRouter returned an unsupported file request.';
const SPENT = 'Error: File tool limit reached for this turn. Do not call tools again. Write your report now: what you changed and what is left.';
const BAD_BATCH = 'Error: This batch has an unknown tool or invalid JSON arguments. None of its calls ran. Send corrected calls.';
const TIMEOUT = 'OpenRouter request timed out.';

type Options = { model: string; instructions: string; key: () => string; fetchFn?: typeof fetch; files?: Pick<BuildFiles, 'execute' | 'startTurn'> };
type Reply = { text: string; turn: Extract<ChatEvent, { type: 'turn' }> };
type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
type ToolRequest = { role: 'assistant'; content: string | null; tool_calls: ToolCall[]; reasoning_details?: unknown[] };
type Message = { role: 'system' | 'assistant'; content: string } | ReturnType<typeof userMessage> | ToolRequest
  | { role: 'tool'; tool_call_id: string; content: string };
/** Without args, nothing in the batch may run. */
type Step = { model: string; text: string } | { message: ToolRequest; args?: Record<string, unknown>[] };

function userMessage(text: string, images: ImageInput[]) {
  const pictures = images.map(({ mime, data }) => ({ type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }));
  return { role: 'user' as const, content: pictures.length ? [{ type: 'text', text }, ...pictures] : text };
}

function failure(code: unknown): string {
  switch (code) {
    case 400:
    case 404: return 'Check the OpenRouter model ID and whether it accepts this input.';
    case 401: return 'OpenRouter rejected the API key.';
    case 402: return 'Insufficient OpenRouter credits.';
    case 403: return 'OpenRouter blocked this request.';
    case 408: return TIMEOUT;
    case 429: return 'OpenRouter rate limit reached. Try again later.';
    default: return 'OpenRouter could not complete this request.';
  }
}

function tokenCount(value: unknown): number {
  const count = num(value) ?? 0;
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

function addUsage(tokens: TokenCount, usage: Record<string, unknown> | undefined): void {
  const input = tokenCount(usage?.prompt_tokens);
  tokens.input += input;
  tokens.cached += Math.min(input, tokenCount(obj(usage?.prompt_tokens_details)?.cached_tokens));
  tokens.output += tokenCount(usage?.completion_tokens);
  const cost = num(usage?.cost);
  // A partial price would understate the actual cost.
  if (cost === undefined || cost < 0) delete tokens.costUsd;
  else if (tokens.costUsd !== undefined) tokens.costUsd += cost;
}

function parseArguments(json: string): Record<string, unknown> | undefined {
  try {
    return obj(JSON.parse(json));
  } catch {
    return undefined;
  }
}

/** Validate the entire batch before executing its first call. The model may correct a wrong tool name or arguments; anything else ends the turn. */
function parseCalls(message: Record<string, unknown>, calls: unknown[], key: string): Step | string {
  const tool_calls: ToolCall[] = [];
  const args: Record<string, unknown>[] = [];
  let valid = true;
  for (const raw of calls) {
    const call = obj(raw);
    const id = str(call?.id);
    const fn = obj(call?.function);
    const name = str(fn?.name);
    const json = str(fn?.arguments) ?? '';
    if (!id || id.length > 256 || tool_calls.some((c) => c.id === id) || call?.type !== 'function' ||
        !name || !/^[\w-]{1,64}$/.test(name) || Buffer.byteLength(json) > MAX_ARGUMENT_BYTES) return INVALID_CALL;
    const input = parseArguments(json);
    if (input && JSON.stringify(input).includes(key)) return INVALID_CALL;
    if (!input || !TOOL_NAMES.has(name)) valid = false;
    // Some providers refuse a history with malformed arguments.
    tool_calls.push({ id, type: 'function', function: { name, arguments: input ? json : '{}' } });
    args.push(input ?? {});
  }
  const assistant: ToolRequest = { role: 'assistant', content: str(message.content) ?? null, tool_calls };
  if (Array.isArray(message.reasoning_details)) assistant.reasoning_details = message.reasoning_details;
  return valid ? { message: assistant, args } : { message: assistant };
}

function parseReply(value: unknown, o: Options, tokens: TokenCount, key: string): Step | string {
  const body = obj(value);
  const choice = Array.isArray(body?.choices) ? obj(body.choices[0]) : undefined;
  const error = body?.error ?? choice?.error;
  const finish = choice?.finish_reason;
  if (error || (finish != null && finish !== 'tool_calls' && finish !== 'stop')) return failure(obj(error)?.code);
  const message = obj(choice?.message);
  if (!message || (message.role != null && message.role !== 'assistant') || JSON.stringify(message).includes(key)) {
    return 'OpenRouter returned no usable text.';
  }
  addUsage(tokens, obj(body?.usage));
  const calls = message.tool_calls;
  if (Array.isArray(calls) && calls.length) return o.files ? parseCalls(message, calls, key) : INVALID_CALL;
  if (finish === 'tool_calls' || (calls != null && !Array.isArray(calls)) || message.function_call) return INVALID_CALL;
  const text = str(message.content);
  if (!text?.trim()) return 'OpenRouter returned no usable text.';
  return { text, model: isOpenRouterChatModel(body?.model) && !body.model.includes(key) ? body.model : o.model };
}

/** Cap the decoded response even when the server does not send Content-Length. */
async function readReply(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      return;
    }
    chunks.push(value);
  }
}

/** Never forward exceptions or provider error messages: either can include credentials. */
async function request(o: Options, messages: Message[], tokens: TokenCount, signal: AbortSignal): Promise<Step | string> {
  let key: string | undefined;
  try {
    key = o.key();
  } catch {
    // Secure storage may be locked or the user may have disconnected.
  }
  if (!key) return 'OpenRouter is not connected.';
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const tools = o.files ? { tools: BUILD_TOOLS, provider: { require_parameters: true } } : {};
    const response = await (o.fetchFn ?? fetch)(ENDPOINT, {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, timeout]),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: o.model, messages, ...tools }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return failure(response.status);
    }
    const body = await readReply(response);
    if (timeout.aborted) return TIMEOUT;
    return parseReply(body, o, tokens, key);
  } catch {
    return timeout.aborted ? TIMEOUT : 'Could not read the OpenRouter response.';
  }
}

/** Tool results and reasoning stay within one turn. Only its final answer enters chat history. */
class Turn {
  private readonly controller = new AbortController();
  private pending?: { id: string; resolve: (allow: boolean) => void };

  constructor(private readonly emit: (e: ChatEvent) => void) {}

  cancel(): void {
    this.controller.abort();
    this.pending?.resolve(false);
    this.pending = undefined;
  }

  answer(id: string, allow: boolean): boolean {
    if (!this.pending || this.pending.id !== id) return false;
    this.pending.resolve(allow);
    this.pending = undefined;
    return true;
  }

  private approve = (request: ApprovalRequest, detail: string): Promise<boolean> => {
    if (this.controller.signal.aborted || this.pending) return Promise.resolve(false);
    return new Promise((resolve) => {
      const id = randomUUID();
      this.pending = { id, resolve }; // The conductor can answer synchronously, including in Full access.
      this.emit({ type: 'approval', id, tool: request.tool, detail, request });
    });
  };

  async run(o: Options, messages: Message[]): Promise<Reply | string> {
    const { signal } = this.controller;
    const tokens: TokenCount = { input: 0, cached: 0, output: 0, costUsd: 0 };
    let remaining = MAX_CALLS;
    let bytes = MAX_BYTES;
    let spent = false;
    for (let round = 1; round <= MAX_REQUESTS; round++) {
      signal.throwIfAborted();
      const step = await request(o, messages, tokens, signal);
      signal.throwIfAborted();
      if (typeof step === 'string') return step;
      if ('text' in step) return { text: step.text, turn: { type: 'turn', model: step.model, tokens } };
      if (!o.files || spent) return TOOL_LIMIT;
      bytes -= Buffer.byteLength(JSON.stringify(step.message));
      // Reserve a request for the final answer: past a limit nothing runs, and the model is told to report.
      if (round === MAX_REQUESTS - 1 || bytes < 0) spent = true;
      messages.push(step.message);
      for (const [i, call] of step.message.tool_calls.entries()) {
        const { name } = call.function;
        if (--remaining < 0) spent = true;
        if (spent || !step.args) {
          messages.push({ role: 'tool', tool_call_id: call.id, content: spent ? SPENT : BAD_BATCH });
          continue;
        }
        this.emit({ type: 'activity', action: name === 'list_directory' ? 'searching' : name === 'read_file' ? 'reading' : 'editing' });
        signal.throwIfAborted();
        const content = await o.files.execute(name, step.args[i], this.approve, signal);
        signal.throwIfAborted();
        const result = { role: 'tool' as const, tool_call_id: call.id, content };
        bytes -= Buffer.byteLength(JSON.stringify(result));
        if (bytes < 0) spent = true;
        messages.push(result);
      }
    }
    return TOOL_LIMIT;
  }
}

/** Stateless chat endpoint: keep the successful exchanges in memory for this session only. */
export function startOpenRouterSession(o: Options): EngineSession {
  if (!isOpenRouterChatModel(o.model)) throw new Error('Unsupported OpenRouter chat model.');
  const history: Message[] = o.instructions ? [{ role: 'system', content: o.instructions }] : [];
  const listeners: ((event: ChatEvent) => void)[] = [];
  const emit = (event: ChatEvent) => listeners.forEach((cb) => cb(event));
  let active: Turn | undefined;
  let timer: NodeJS.Timeout | undefined;
  let ended = false;

  return {
    get busy() { return !!active; },
    send(text, images = []) {
      if (ended) throw new Error('session ended');
      if (active) throw new Error('busy');
      const user = userMessage(text, images);
      o.files?.startTurn();
      const turn = new Turn(emit);
      active = turn;
      timer = setTimeout(() => {
        turn.cancel();
        active = undefined;
        emit({ type: 'error', kind: 'engine', detail: TIMEOUT });
      }, o.files ? BUILD_TURN_MS : TIMEOUT_MS);
      void turn.run(o, [...history, user]).catch(() => 'OpenRouter file request failed.').then((reply) => {
        if (active !== turn) return;
        clearTimeout(timer);
        if (typeof reply !== 'string') {
          history.push(user, { role: 'assistant', content: reply.text });
          emit({ type: 'message', text: reply.text });
        }
        active = undefined;
        if (!ended) emit(typeof reply === 'string' ? { type: 'error', kind: 'engine', detail: reply } : reply.turn);
      });
    },
    compact() { throw new Error('OpenRouter does not support compaction.'); },
    stop() {
      ended = true;
      clearTimeout(timer);
      active?.cancel();
      active = undefined;
      history.length = 0;
    },
    answer(id, allow) {
      if (!active?.answer(id, allow)) throw new Error('This request is no longer pending');
    },
    onEvent(cb) { listeners.push(cb); },
  };
}
