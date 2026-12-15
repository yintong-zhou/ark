import { createHash } from 'node:crypto';
import { isLimitText } from '@shared/limit';

export type FailureKind = 'timeout' | 'check' | 'missing' | 'quota' | 'denied' | 'input' | 'unknown';

/** Classifications guide the next strategy. They never grant permission or prove an effect did not happen. */
export function classifyFailure(message: string): FailureKind {
  if (/\b(denied|forbidden|EACCES|EPERM|not permitted|unauthorized|permission required)\b/i.test(message)) return 'denied';
  if (isLimitText(message) || /\b(quota|rate[ _-]?limit|429|too many requests)\b/i.test(message)) return 'quota';
  if (/\b(ENOENT|MODULE_NOT_FOUND|not found|not recognized|cannot find|missing (script|tool|dependency))\b/i.test(message)) return 'missing';
  if (/\b(time[ -]?out|timed out|ETIMEDOUT|deadline exceeded)\b/i.test(message)) return 'timeout';
  if (/\b(missing (input|data)|required input|incompatible|conflicting requirements)\b/i.test(message)) return 'input';
  if (/\b(assertion(error)?|test(s)? failed|build failed|check(s)? failed|expected|failed to compile)\b/i.test(message)) return 'check';
  return 'unknown';
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const normalize = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ');

/** Keep recurring failures comparable without persisting command output, paths or credentials in the ledger. */
export function normalizeCause(message: string): string {
  const detail = normalize(message)
    .toLowerCase()
    .replace(/\d{4}-\d\d-\d\dt\d\d:\d\d:\d\d(?:\.\d+)?z?/g, '<time>')
    .replace(/\b\d+(?:\.\d+)?\s*(ms|seconds?|secs?|s)\b/g, '<duration>');
  return classifyFailure(detail) + ':' + digest(detail);
}

type AttemptContext = {
  method: string;
  requirements: string[];
  inputs?: string[];
  environment?: string;
  cause?: string;
};

/** Supply semantic inputs in argument order. Prompt wording and the agent's identity are deliberately excluded. */
export function fingerprint({ method, requirements, inputs = [], environment = '', cause = '' }: AttemptContext): string {
  return digest(JSON.stringify([
    normalize(method).toLowerCase(), [...new Set(requirements.map(normalize))].sort(),
    inputs.map(normalize), normalize(environment), normalizeCause(cause),
  ]));
}

const READ_BACKOFF_MS = [5_000, 20_000];

/** Only the runtime can attest that a timed-out operation was a safe read. */
export function retryDelayMs(kind: FailureKind, retries: number, safeRead: boolean): number | undefined {
  if (safeRead !== true || kind !== 'timeout' || !Number.isInteger(retries) || retries < 0) return undefined;
  return READ_BACKOFF_MS[retries];
}

export function recoveryStrategy(kind: FailureKind, repeated = false): string {
  switch (kind) {
    case 'timeout':
      return 'Inspect availability and request size. Split safe reads. Check receipts or destination state before repeating any effect.';
    case 'check':
      return repeated
        ? 'Test a different root cause against the failing example. Keep passing cases intact and rerun the original check.'
        : 'Reproduce the smallest failing case. Compare expected and observed results, fix the cause and rerun the original check.';
    case 'missing':
      return 'Look for an authorized equivalent that proves the same result. Leave a mandatory missing check open.';
    case 'quota':
      return 'Preserve context and use available local checks. Respect model locks, data access and spending limits.';
    case 'denied':
      return 'Isolate the denied effect. Avoid equivalent actions and continue independent authorized work.';
    case 'input':
      return 'Complete independent work and identify the smallest missing decision and its consequences.';
    case 'unknown':
      return 'Inspect available evidence and isolate the failure with a different diagnostic before changing anything.';
  }
}
