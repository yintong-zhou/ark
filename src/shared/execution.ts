/** Public, serializable build state. Only main records attempts, evidence and outcomes. */
export type RequirementInput = {
  id: string;
  title: string;
  phase: number; // one based, as in the plan
  priority: number;
  dependsOn: string[];
  expected: string;
  proof: 'check' | 'review' | 'manual';
  check?: string; // canonical project check, never a shell command from the planner
  risk?: 'low' | 'normal' | 'high';
};
export type Evidence = {
  source: 'check' | 'review' | 'user';
  detail: string;
  revision: string;
  at: number;
  seq?: number;
};
export type Blocker = { reason: string; resume: string; retryAt?: number };
export type Requirement = RequirementInput & {
  status: 'pending' | 'in_progress' | 'verified' | 'blocked' | 'superseded';
  evidence?: Evidence;
  blocker?: Blocker;
};
export type CheckOutcome = 'passed' | 'failed' | 'skipped' | 'unavailable' | 'denied' | 'interrupted';
export type CheckRecord = { script: string; outcome: CheckOutcome; revision?: string };
export type ActionKind = 'develop' | 'diagnose' | 'verify' | 'review' | 'delegate' | 'replan' | 'ask' | 'wait' | 'complete' | 'partial';
export type Attempt = {
  key: string; kind: ActionKind; requirements: string[]; phase: number; strategy: string; at: number;
  outcome: 'running' | 'succeeded' | 'failed' | 'uncertain' | 'interrupted';
  cause?: string; endedAt?: number;
};
export type ExecutionBudget = { limit: number; used: number; maxUsd?: number; spentUsd: number; unpriced?: boolean };
export type Delegation = {
  mode: 'consult' | 'work' | 'notify'; from: string; to: string; requirements: string[];
  status: 'pending' | 'done' | 'failed'; resultSeq?: number; task: string;
};
export type ExecutionState = {
  version: 1;
  originalSeq?: number;
  requestSeq: number;
  alignedSeq: number;
  requirements: Requirement[];
  attempts: Attempt[];
  budget: ExecutionBudget;
  delegations: Delegation[];
  outcome: 'running' | 'completed' | 'partial' | 'blocked' | 'cancelled';
  blocker?: Blocker;
  denied: string[];
  excludedBuilds?: string[];
  pendingQuestion?: number;
  revision?: string;
  /** The approved reviewers finished, but a final proof or the summary is still pending. */
  reviewedRevision?: string;
  /** Which revision each phase actually reviewed. */
  reviewedPhases?: Record<number, string>;
  /** An interrupted write needs reconciliation before another builder can run. */
  uncertainWrite?: boolean;
  resumeCount?: number;
};
