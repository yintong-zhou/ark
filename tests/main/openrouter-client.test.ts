import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { OpenRouterClient } from '../../src/main/services/openrouter/client';

const key = 'sk-or-v1-test-token';
const verified = () => Response.json({ data: { label: 'sk-or-...ken', is_management_key: false } });

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'ark-openrouter-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

function setup() {
  const storage = {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: vi.fn((value: string) => Buffer.from(value).reverse()),
    decryptString: vi.fn((bytes: Buffer) => bytes.reverse().toString()),
  };
  const fetchFn = vi.fn<typeof fetch>();
  const client = new OpenRouterClient(root, storage, fetchFn);
  return { client, storage, fetchFn, file: join(root, 'openrouter.key') };
}

test('verifies a key, persists only encrypted bytes, and forgets it across restarts', async () => {
  const { client, storage, fetchFn, file } = setup();
  expect(client.configured()).toBe(false);
  fetchFn.mockResolvedValueOnce(verified());
  await client.connect(`  ${key}\n`);
  expect(fetchFn).toHaveBeenCalledWith('https://openrouter.ai/api/v1/key', expect.objectContaining({
    method: 'GET', headers: { Authorization: `Bearer ${key}` }, redirect: 'error', signal: expect.any(AbortSignal),
  }));
  expect(readFileSync(file)).toEqual(Buffer.from(key).reverse());
  const restarted = new OpenRouterClient(root, storage, fetchFn);
  expect(restarted.configured()).toBe(true);
  expect(restarted.key()).toBe(key);
  restarted.disconnect();
  expect(readFileSync(file)).toHaveLength(0);
  expect(client.configured()).toBe(false);
  expect(() => client.key()).toThrow(/not connected/);
});

test('rejects invalid IPC values, foreign tokens and unavailable secure storage before sending anything', async () => {
  const { client, storage, fetchFn } = setup();
  for (const invalid of [null, {}, 42, '', 'sk-other-key', 'sk-or-\r\nAuthorization: bad', 'sk-or-' + 'x'.repeat(5000)]) {
    await expect(client.connect(invalid)).rejects.toThrow(/API key/);
  }
  storage.isEncryptionAvailable.mockReturnValue(false);
  await expect(client.connect(key)).rejects.toThrow(/storage/);
  expect(fetchFn).not.toHaveBeenCalled();
  expect(storage.encryptString).not.toHaveBeenCalled();
});

test('failed replacement preserves a working key without leaking provider, transport or encryption errors', async () => {
  const { client, fetchFn, storage } = setup();
  fetchFn.mockResolvedValueOnce(verified());
  await client.connect(key);
  const replacement = 'sk-or-v1-second-secret';
  fetchFn.mockResolvedValueOnce(new Response(replacement, { status: 401 }))
    .mockRejectedValueOnce(new Error(replacement))
    .mockResolvedValueOnce(Response.json({ error: { message: replacement } }))
    .mockResolvedValueOnce(Response.json({ data: { label: replacement, is_management_key: true } }));
  await expect(client.connect(replacement)).rejects.toThrow(/^OpenRouter rejected this API key\.$/);
  await expect(client.connect(replacement)).rejects.toThrow(/^Could not reach OpenRouter\.$/);
  await expect(client.connect(replacement)).rejects.toThrow(/^Could not verify the OpenRouter API key\.$/);
  await expect(client.connect(replacement)).rejects.toThrow(/^Use an OpenRouter API key for inference instead of a management key\.$/);
  expect(storage.encryptString).toHaveBeenCalledTimes(1);
  fetchFn.mockResolvedValueOnce(verified());
  storage.encryptString.mockImplementationOnce(() => { throw new Error(replacement); });
  await expect(client.connect(replacement)).rejects.toThrow(/^Could not save the OpenRouter API key\.$/);
  expect(client.key()).toBe(key);
});

test('corrupt or locked credentials never reach the caller', () => {
  const { client, storage, file } = setup();
  writeFileSync(file, 'invalid');
  expect(client.configured()).toBe(false);
  storage.decryptString.mockImplementation(() => { throw new Error(key); });
  expect(() => client.key()).toThrow(/^OpenRouter is not connected\.$/);
  expect(client.configured()).toBe(false);
});

test('disconnect prevents an earlier pending verification from reconnecting', async () => {
  const { client, fetchFn } = setup();
  fetchFn.mockResolvedValueOnce(verified());
  const pending = client.connect(key);
  client.disconnect();
  await expect(pending).rejects.toThrow(/cancelled/);
  expect(client.configured()).toBe(false);
});

test('loads public text chat models without sending or decrypting credentials', async () => {
  const { client, storage, fetchFn } = setup();
  fetchFn.mockResolvedValueOnce(verified());
  await client.connect(key);
  const text = { input_modalities: ['text', 'image'], output_modalities: ['text'] };
  fetchFn.mockResolvedValueOnce(Response.json({ data: [
    { id: 'vendor/new:free', name: ' New ', architecture: text, description: 'omit' },
    { id: 'vendor/new:free', name: 'duplicate', architecture: text },
    { id: '~vendor/latest', architecture: text },
    { id: 'vendor/offline:batch', architecture: text },
    { id: 'vendor/web:online', architecture: text },
    { id: 'mistralai/voxtral-mini-realtime', architecture: text },
    { id: 'bad id', architecture: text },
    { id: 'vendor/image', architecture: { ...text, output_modalities: ['image'] } },
    { id: 'vendor/audio', architecture: { ...text, input_modalities: ['audio'] } },
    null,
  ] }));
  expect(await client.models()).toEqual([
    { id: 'vendor/new:free', name: 'New' },
    { id: '~vendor/latest', name: '~vendor/latest' },
  ]);
  const [url, options] = fetchFn.mock.calls[1];
  expect(String(url)).toMatch(/^https:\/\/openrouter\.ai\/api\/v1\/models\?/);
  expect(new URL(String(url)).searchParams.get('endpoints')).toBe('/api/v1/chat/completions');
  expect(options).toMatchObject({ method: 'GET', redirect: 'error', signal: expect.any(AbortSignal) });
  expect(options?.headers).toBeUndefined();
  expect(storage.decryptString).not.toHaveBeenCalled();
});

test('distinguishes tool calling from chat-only and unknown support without dropping chat models', async () => {
  const { client, fetchFn } = setup();
  const architecture = { input_modalities: ['text'], output_modalities: ['text'] };
  fetchFn.mockResolvedValueOnce(Response.json({ data: [
    { id: 'vendor/builder', architecture, supported_parameters: ['temperature', 'tools'] },
    { id: 'vendor/chat', architecture, supported_parameters: ['tool_choice'] },
    { id: 'vendor/empty', architecture, supported_parameters: [] },
    { id: 'vendor/private', architecture },
    { id: 'vendor/bad', architecture, supported_parameters: 'tools' },
  ] }));
  expect(await client.models()).toStrictEqual([
    { id: 'vendor/builder', name: 'vendor/builder', supportsTools: true },
    { id: 'vendor/chat', name: 'vendor/chat', supportsTools: false },
    { id: 'vendor/empty', name: 'vendor/empty', supportsTools: false },
    { id: 'vendor/private', name: 'vendor/private' },
    { id: 'vendor/bad', name: 'vendor/bad' },
  ]);
});

test('malformed catalogs give a local error', async () => {
  const { client, fetchFn } = setup();
  fetchFn.mockResolvedValueOnce(Response.json({ data: 'invalid' }));
  await expect(client.models()).rejects.toThrow(/OpenRouter models/);
});
