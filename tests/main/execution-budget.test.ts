import { expect, test } from 'vitest';
import { budgetBlock, chargeUsage, initialBudget, spendStep } from '../../src/main/services/threads/execution-budget';

const model = 'gpt-6.1-terra';
const tokens = { input: 1_000_000, cached: 0, output: 0 };

test('one immutable allocation of 20 steps per planned phase, including retries, delegates and strategy changes', () => {
  const initial = initialBudget(2);
  let budget = initial;
  for (let step = 0; step < 40; step++) budget = spendStep(budget);
  expect(initial).toEqual({ limit: 40, used: 0, spentUsd: 0 });
  expect(budgetBlock(budget)).toMatch(/Step limit/);
  expect(() => spendStep(budget)).toThrow(/Step limit/);
  expect(() => initialBudget(-1)).toThrow();
  expect(() => initialBudget(1, NaN)).toThrow();
});

test('monetary checks use reported token prices and estimates without preventing free local checks', () => {
  const initial = initialBudget(1, 2);
  const charged = chargeUsage(initial, model, tokens);
  expect(initial.spentUsd).toBe(0);
  expect(charged.spentUsd).toBe(1);
  expect(budgetBlock(charged, model, 1)).toBeUndefined();
  expect(budgetBlock(charged, model, 1.01)).toMatch(/Spending/);
  const spent = chargeUsage(charged, model, tokens);
  expect(budgetBlock(spent, model)).toMatch(/Spending/);
  expect(budgetBlock(spent)).toBeUndefined();
  expect(budgetBlock(initialBudget(1, 0), model)).toMatch(/Spending/);
});

test('unpriced models fail closed under an explicit USD cap, including a different model reported after dispatch', () => {
  const capped = initialBudget(1, 3);
  for (const name of ['', 'unknown', '__proto__']) expect(budgetBlock(capped, name)).toMatch(/price/);
  const charged = chargeUsage(capped, 'unknown', tokens);
  expect(charged.unpriced).toBe(true);
  expect(budgetBlock(chargeUsage(charged, model, tokens), model)).toMatch(/cannot be priced/);
  expect(budgetBlock(charged)).toBeUndefined();
  expect(budgetBlock(initialBudget(1), 'unknown')).toBeUndefined();
});
