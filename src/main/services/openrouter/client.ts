import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isOpenRouterChatModel, type OpenRouterModelInfo } from '@shared/openrouter';
import { writeAtomic } from '../files';
import { obj, str } from '../json';

type KeyStorage = Pick<Electron.SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'>;
const API = 'https://openrouter.ai/api/v1';
const CHAT_MODELS = 'models?endpoints=/api/v1/chat/completions&input_modalities=text&output_modalities=text';
const KEY = /^sk-or-[a-zA-Z0-9_-]{1,512}$/;

/** Only the main process can read the key. IPC exposes configured() and the public catalog. */
export class OpenRouterClient {
  private readonly file: string;
  private revision = 0;

  constructor(
    private readonly userData: string,
    private readonly storage: KeyStorage,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.file = join(userData, 'openrouter.key');
  }

  configured(): boolean {
    try {
      return !!this.key();
    } catch {
      return false;
    }
  }

  key(): string {
    try {
      const bytes = readFileSync(this.file);
      if (bytes.length && this.storage.isEncryptionAvailable()) {
        const key = this.storage.decryptString(bytes);
        if (KEY.test(key)) return key;
      }
    } catch {
      // Missing file, corrupt ciphertext or a different OS user.
    }
    throw new Error('OpenRouter is not connected.');
  }

  async connect(value: unknown): Promise<void> {
    const key = typeof value === 'string' ? value.trim() : '';
    if (!KEY.test(key)) throw new Error('Enter a valid OpenRouter API key (sk-or-...).');
    if (!this.storage.isEncryptionAvailable()) throw new Error('Secure storage is unavailable.');

    // A late response must not undo a disconnect or replace a newer key.
    const revision = ++this.revision;
    const data = obj(await this.get(key));
    if (revision !== this.revision) throw new Error('OpenRouter connection cancelled.');
    if (!data || !str(data.label)) throw new Error('Could not verify the OpenRouter API key.');
    if (data.is_management_key || data.is_provisioning_key) {
      throw new Error('Use an OpenRouter API key for inference instead of a management key.');
    }
    this.save(key);
  }

  disconnect(): void {
    this.revision++;
    this.save('');
  }

  private save(key: string): void {
    try {
      mkdirSync(this.userData, { recursive: true });
      writeAtomic(this.file, key ? this.storage.encryptString(key) : '');
    } catch {
      throw new Error(key ? 'Could not save the OpenRouter API key.' : 'Could not disconnect OpenRouter.');
    }
  }

  async models(): Promise<OpenRouterModelInfo[]> {
    const data = await this.get();
    if (!Array.isArray(data)) throw new Error('Could not load OpenRouter models.');
    const models = new Map<string, OpenRouterModelInfo>();
    for (const entry of data) {
      const model = obj(entry);
      const id = model?.id;
      if (!isOpenRouterChatModel(id) || models.has(id)) continue;
      const architecture = obj(model?.architecture);
      const input = architecture?.input_modalities;
      const output = architecture?.output_modalities;
      if (!Array.isArray(input) || !input.includes('text') || !Array.isArray(output) || !output.includes('text')) continue;
      const info: OpenRouterModelInfo = { id, name: str(model?.name)?.trim() || id };
      const parameters = model?.supported_parameters;
      if (Array.isArray(parameters)) info.supportsTools = parameters.includes('tools');
      models.set(id, info);
    }
    return [...models.values()];
  }

  private async get(key?: string): Promise<unknown> {
    const signal = AbortSignal.timeout(15_000);
    let response: Response;
    try {
      response = await this.fetchFn(`${API}/${key ? 'key' : CHAT_MODELS}`, {
        method: 'GET', redirect: 'error', signal,
        headers: key ? { Authorization: `Bearer ${key}` } : undefined,
      });
      if (response.ok) {
        const body = obj(await response.json());
        return body?.error ? undefined : body?.data;
      }
      await response.body?.cancel();
    } catch {
      // Network and parsing errors can include credentials or raw response text.
      throw new Error(signal.aborted ? 'OpenRouter request timed out.' : 'Could not reach OpenRouter.');
    }
    if (key && response.status === 401) throw new Error('OpenRouter rejected this API key.');
    throw new Error(`OpenRouter request failed (HTTP ${response.status}).`);
  }
}
