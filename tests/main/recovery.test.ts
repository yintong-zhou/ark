import { expect, test } from 'vitest';
import { classifyFailure, fingerprint, normalizeCause, recoveryStrategy, retryDelayMs } from '../../src/main/services/threads/recovery';

test('fingerprints ignore agent, prompt wording, requirement order and incidental variations', () => {
  const original = {
    method: 'export', requirements: ['csv', 'filter'], inputs: ['weekly'], environment: 'r1',
    cause: 'Test failed after 20ms', agent: 'dev', prompt: 'Try again.',
  };
  const renamed = {
    ...original, method: '  EXPORT ', requirements: ['filter', 'csv', 'csv'],
    cause: 'test   failed after 3.5s', agent: 'other', prompt: 'Please retry.',
  };
  const key = fingerprint(original);
  expect(fingerprint(renamed)).toBe(key);
  for (const patch of [
    { method: 'read' }, { requirements: ['csv'] }, { inputs: ['daily'] }, { environment: 'r2' }, { cause: 'Different failure' },
  ]) expect(fingerprint({ ...original, ...patch })).not.toBe(key);
});

test('causes retain the category and a digest without raw command output', () => {
  const cause = normalizeCause('2026-03-04T10:00:00Z permission denied for example-private-token');
  expect(cause).toMatch(/^denied:[0-9a-f]{64}$/);
  expect(normalizeCause('2026-04-04T12:00:00Z permission denied for example-private-token')).toBe(cause);
});

test.each([
  ['ETIMEDOUT', 'timeout'], ['read timed out', 'timeout'], ['Tests failed', 'check'],
  ['npm error Missing script: build', 'missing'], ['You have hit your usage limit', 'quota'],
  ['Access denied after timeout', 'denied'], ['Missing input', 'input'], ['Unexpected exit', 'unknown'],
] as const)('classify %s and suggest a recovery strategy', (message, kind) => {
  expect(classifyFailure(message)).toBe(kind);
  expect(recoveryStrategy(kind)).toBeTruthy();
});

test('a repeated failing check requires a different hypothesis and another run of the original check', () => {
  expect(recoveryStrategy('check', true)).not.toBe(recoveryStrategy('check'));
  expect(recoveryStrategy('check', true)).toMatch(/rerun the original check/);
});

test('back off for two safe read timeouts only - no automatic repeats for writes or other failures', () => {
  expect(retryDelayMs('timeout', 0, true)).toBe(5000);
  expect(retryDelayMs('timeout', 1, true)).toBe(20000);
  expect(retryDelayMs('timeout', 2, true)).toBeUndefined();
  expect(retryDelayMs('timeout', 0, false)).toBeUndefined();
  expect(retryDelayMs('quota', 0, true)).toBeUndefined();
  expect(retryDelayMs('denied', 0, true)).toBeUndefined();
});
