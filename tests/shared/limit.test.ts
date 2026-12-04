import { expect, test } from 'vitest';
import { fullestWindow, isLimitText, resumePrompt, validChoice } from '@shared/limit';

test('limit text from both engines is recognised, other errors are not', () => {
  expect(isLimitText("You've hit your limit · resets 6pm (Europe/Rome)")).toBe(true);
  expect(isLimitText("You've hit your usage limit. Upgrade to Pro or try again later.")).toBe(true);
  expect(isLimitText('Claude AI usage limit reached|1793900000')).toBe(true);
  expect(isLimitText('model not found')).toBe(false);
  expect(isLimitText(undefined)).toBe(false);
});

test('the fullest live window wins; expired ones are ignored', () => {
  const now = 1000;
  const five = { usedPct: 100, resetsAt: 2000, minutes: 300 };
  const week = { usedPct: 60, resetsAt: 9000, minutes: 10080 };
  expect(fullestWindow([week, five], now)).toBe(five);
  expect(fullestWindow([{ ...five, resetsAt: 500 }, week], now)).toBe(week);
  expect(fullestWindow([undefined], now)).toBeUndefined();
});

test('a choice needs a known engine, a plain model id and an effort that engine accepts', () => {
  expect(validChoice({ engine: 'codex', model: 'gpt-5.5', effort: 'xhigh' })).toEqual({ engine: 'codex', model: 'gpt-5.5', effort: 'xhigh' });
  expect(validChoice({ engine: 'claude', model: 'opus', effort: 'max' })).toBeDefined();
  expect(validChoice({ engine: 'codex', model: 'gpt-5.5', effort: 'max' })).toBeUndefined();
  expect(validChoice({ engine: 'claude', model: 'opus --dangerously', effort: 'low' })).toBeUndefined();
  expect(validChoice({ engine: 'gemini', model: 'x', effort: 'low' })).toBeUndefined();
  expect(validChoice(null)).toBeUndefined();
});

test('the resume prompt mentions the agent so the thread routes it back to that agent', () => {
  expect(resumePrompt({ agent: 'dev', name: 'Dev', engine: 'claude', window: '5-hour' })).toMatch(/^@dev Dev stopped on Claude Code because of its 5-hour usage limit\./);
});
