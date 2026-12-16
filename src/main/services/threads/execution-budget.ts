import type { ExecutionBudget } from '@shared/execution';
import { estimateUsd } from '@shared/pricing';
import type { TokenCount } from '@shared/types';

const STEPS_PER_PHASE = 20;

/** Allocate once for the whole plan. Delegates, retries and replanning spend the same steps. */
export function initialBudget(phases: number, maxUsd?: number): ExecutionBudget {
  const limit = phases * STEPS_PER_PHASE;
  if (!Number.isSafeInteger(phases) || phases < 0 || !Number.isSafeInteger(limit)) throw new RangeError('Invalid phase count');
  if (maxUsd !== undefined && (!Number.isFinite(maxUsd) || maxUsd < 0)) throw new RangeError('Invalid spending limit');
  return { limit, used: 0, spentUsd: 0, ...(maxUsd !== undefined && { maxUsd }) };
}

/** No model means deterministic work. An unresolved model must be passed as an empty string. */
export function budgetBlock(budget: ExecutionBudget, model?: string, cost = 0): string | undefined {
  const { used, limit, maxUsd, spentUsd } = budget;
  if (!Number.isSafeInteger(used) || !Number.isSafeInteger(limit) || used < 0 || used >= limit) return 'Step limit reached.';
  if (!Number.isFinite(cost) || cost < 0) return 'Invalid action cost.';
  if (maxUsd === undefined || (model === undefined && cost === 0)) return undefined;
  if (budget.unpriced || !Number.isFinite(spentUsd) || spentUsd < 0) return 'Previous usage cannot be priced.';
  if (!Number.isFinite(maxUsd) || spentUsd >= maxUsd || spentUsd + cost > maxUsd) return 'Spending limit reached.';
  if (model !== undefined && !Number.isFinite(estimateUsd(model, { input: 1, cached: 0, output: 0 }))) {
    return 'Model price unavailable under the spending limit.';
  }
}

/** Persist this copy together with the attempt key before dispatching. */
export function spendStep(budget: ExecutionBudget): ExecutionBudget {
  const reason = budgetBlock(budget);
  if (reason) throw new RangeError(reason);
  return { ...budget, used: budget.used + 1 };
}

/** Record the reported model even when it differs from the model selected before the turn. */
export function chargeUsage(budget: ExecutionBudget, model: string, tokens: TokenCount): ExecutionBudget {
  const cost = estimateUsd(model, tokens);
  if (cost === undefined || !Number.isFinite(cost)) return { ...budget, unpriced: true };
  return { ...budget, spentUsd: budget.spentUsd + cost };
}
