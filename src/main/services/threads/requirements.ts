import { AGENT_ID_RE } from '@shared/agent-file';
import type { RequirementInput } from '@shared/execution';
import { parsePhases } from '@shared/plan';
import { isProjectCheck } from './workspace';

const validId = (id: unknown): id is string => typeof id === 'string' && id === id.trim() && AGENT_ID_RE.test(id);
const nonempty = (text: unknown): text is string => typeof text === 'string' && text.trim().length > 0;

function invalidRequirement(item: RequirementInput, phaseCount: number): string | undefined {
  if (!item || !validId(item.id)) return 'each requirement needs a stable id';
  if (!nonempty(item.title) || !nonempty(item.expected)) return `${item.id} needs a title and expected evidence`;
  if (!Number.isSafeInteger(item.phase) || item.phase < 1 || item.phase > phaseCount) return `${item.id} has an invalid phase`;
  if (!Number.isSafeInteger(item.priority) || item.priority < 0) return `${item.id} needs a nonnegative integer priority`;
  if (!Array.isArray(item.dependsOn) || !item.dependsOn.every(validId)) return `${item.id} needs a list of dependency ids`;
  if (new Set(item.dependsOn).size !== item.dependsOn.length) return `${item.id} has duplicate dependencies`;
  if (item.risk !== undefined && item.risk !== 'low' && item.risk !== 'normal' && item.risk !== 'high') return `${item.id} has an invalid risk`;
  if (item.proof === 'check') {
    if (typeof item.check !== 'string' || !isProjectCheck(item.check)) return `${item.id} needs a recognized project check name`;
  } else {
    if (item.proof !== 'review' && item.proof !== 'manual') return `${item.id} needs check, review or manual proof`;
    if (item.check !== undefined) return `${item.id} may name a check only with check proof`;
  }
  return undefined;
}

/** Validate both individual requirements and the dependency graph against the plan's phases. */
export function validateRequirements(items: RequirementInput[], phaseCount: number): string | undefined {
  if (!Number.isSafeInteger(phaseCount) || phaseCount < 0) return 'invalid phase count';
  const byId = new Map<string, RequirementInput>();
  for (const item of items) {
    const error = invalidRequirement(item, phaseCount);
    if (error) return error;
    if (byId.has(item.id)) return `duplicate requirement id ${item.id}`;
    byId.set(item.id, item);
  }

  const dependents = new Map<string, RequirementInput[]>();
  const remaining = new Map(items.map((item) => [item.id, item.dependsOn.length]));
  for (const item of items) {
    for (const id of item.dependsOn) {
      const dependency = byId.get(id);
      if (!dependency) return `${item.id} depends on unknown requirement ${id}`;
      if (dependency.phase > item.phase) return `${item.id} depends on ${id} in a later phase`;
      const list = dependents.get(id) ?? [];
      list.push(item);
      dependents.set(id, list);
    }
  }

  const ready = items.filter((item) => item.dependsOn.length === 0);
  for (const item of ready) {
    for (const dependent of dependents.get(item.id) ?? []) {
      const count = remaining.get(dependent.id)! - 1;
      remaining.set(dependent.id, count);
      if (!count) ready.push(dependent);
    }
  }
  return ready.length === items.length ? undefined : 'requirement dependencies contain a cycle';
}

/** Hydrate the planner's fields only. Runtime status and evidence never come from the agent's block. */
export function parseRequirements(value: unknown, allowEmpty = false): { items: RequirementInput[] } | { error: string } {
  if (!Array.isArray(value) || (!value.length && !allowEmpty)) return { error: `requirements must be a${allowEmpty ? '' : ' nonempty'} list` };
  const items = value as RequirementInput[];
  const error = validateRequirements(items, Number.MAX_SAFE_INTEGER);
  if (error) return { error };
  return {
    items: items.map(({ id, title, phase, priority, dependsOn, expected, proof, check, risk }) => ({
      id, title: title.trim(), phase, priority, dependsOn, expected: expected.trim(), proof,
      ...(check !== undefined && { check }), ...(risk !== undefined && { risk }),
    })),
  };
}

const NPM_PREFIX = String.raw`\s+--prefix\s+['"]?(?:\.[/\\])?(\w[\w.-]*)['"]?`;
const NPM_BUILD_COMMAND = String.raw`npm(?:\.(?:cmd|exe|bat|ps1))?(?:${NPM_PREFIX})?\s+run(?:-script)?\s+build(?:${NPM_PREFIX})?`;
const NPM_BUILD = new RegExp(String.raw`\b${NPM_BUILD_COMMAND}\b(?![:.-]\w)`, 'gi');
const NPM_BUILD_CHECK = new RegExp(`^${NPM_BUILD_COMMAND}$`, 'i');
const BUILD_ACTIONS = [
  /\b(?:verify|check|run|execute|validate|make\s+sure|ensure|confirm)(?:\s+that)?\s+(?:(?:the|a)\s+)?(?:successful\s+)?(?:build|compilation)\b/i,
  /\b(?:verif\w*|controll\w*|esegu\w*|lanci\w*|assicur\w*)\s+(?:che\s+)?(?:(?:la|il|una|un)\s+)?(?:build|compilazione)\b/i,
  /\b(?:compila(?:re)?\s+(?:il\s+)?progetto|(?:verif\w*|controll\w*|assicur\w*)\s+che\s+(?:il\s+progetto\s+)?compili)\b/i,
  /\b(?:verify|check|make\s+sure|ensure|confirm)(?:\s+that)?\s+(?:it|the\s+project)\s+builds\b/i,
];
const BUILD_TOPICS = /^(?:[:.-]\w|\s+(?:pipeline|config(?:uration)?|script|tool|step|instructions|settings|process|document(?:ation)?|artifact)s?\b)/i;
const BUILD_STATUS_QUESTION = /^\s*(?:did\s+you|have\s+you|was|hai|avevi)\b/i;
const NPM_BUILD_APPROVAL = /\b(?:run|rerun|execute|allow|use|enable|verify|esegu\w*|verif\w*|lanci\w*|autoriz\w*|riabilit\w*|usa)\s+(?:(?:the|con|with)\s+)?npm\b/i;
const SKIP_BUILD = [
  /\b(?:don['’]t|do\s+not|no\s+need\s+to)\s+(?:run|verify|check|execute|build)\s*(?:(?:the|a)\s+)?(?:npm|build|compilation|project)\b/i,
  /\b(?:non|senza)\s+(?:esegu\w*|verif\w*|controll\w*|lanci\w*|fare)\s+(?:(?:la|il|una|un)\s+)?(?:npm|build|compilazione)\b/i,
  /\b(?:skip|avoid|disable|turn\s+off|salta|evita|disabilita)\s+(?:running\s+)?(?:(?:the|la|il|una|a)\s+)?(?:npm|build|compilazione)\b/i,
  /\b(?:non\s+compilare|without\s+(?:running|verifying|checking)\s+(?:the\s+)?(?:build|npm))\b/i,
];

const buildName = (dir?: string): string => dir ? `npm --prefix ${dir} run build` : 'build';
const npmBuilds = (text: string): string[] => [...text.matchAll(NPM_BUILD)]
  .map(([, prefix, suffix]) => buildName(suffix ?? prefix));

/** Match only build checks, including the equivalent npm spellings returned by the workspace. */
export function buildExcluded(check: string, excluded: string[]): boolean {
  const command = check.trim();
  const npm = NPM_BUILD_CHECK.exec(command);
  const name = npm ? buildName(npm[2] ?? npm[1]) : /^build$/i.test(command) ? 'build' : undefined;
  if (!name) return false;
  const lower = name.toLowerCase();
  const exclusions = excluded.map((entry) => entry.toLowerCase());
  return exclusions.includes(lower) || (exclusions.includes('*') && !exclusions.includes(`!${lower}`));
}

function verifiesBuild(clause: string): boolean {
  return BUILD_ACTIONS.some((action) => {
    const match = action.exec(clause);
    return match && !BUILD_TOPICS.test(clause.slice(match.index + match[0].length));
  });
}

const isBuild = (item: RequirementInput): item is RequirementInput & { check: string } =>
  item.proof === 'check' && typeof item.check === 'string' && (item.check === 'build' || item.check.endsWith(' run build'));

/** Resolve the user's build instructions in order, preserving scoped exceptions to a general denial. */
function buildDirectives(request: string): { requested: Set<string>; generic: boolean; excluded: string[] } {
  const clauses = request.replace(/`/g, '').split(/(?:[\n;!?]+|[.,](?=\s+)|\b(?:but|ma)\b)/);
  const requested = new Map<string, string>();
  const excluded = new Map<string, string>();
  let generic = false;
  let allExcluded = false;
  for (const clause of clauses) {
    const names = npmBuilds(clause);
    const skip = SKIP_BUILD.some((pattern) => {
      const match = pattern.exec(clause);
      return match && (names.length > 0 || !/\bnpm$/i.test(match[0]));
    });
    if (skip) {
      if (!names.length) {
        generic = false;
        allExcluded = true;
        requested.clear();
        excluded.clear();
        continue;
      }
      for (const name of names) {
        const key = name.toLowerCase();
        requested.delete(key);
        excluded.set(key, name);
      }
    } else {
      if (BUILD_STATUS_QUESTION.test(clause)) continue;
      if (!names.length && verifiesBuild(clause)) {
        generic = true;
        allExcluded = false;
        excluded.clear();
      }
      const restoresBuild = NPM_BUILD_APPROVAL.test(clause) || NPM_BUILD_CHECK.test(clause.trim());
      for (const name of names) {
        const key = name.toLowerCase();
        if ((allExcluded || excluded.has(key)) && !restoresBuild) continue;
        requested.set(key, name);
        excluded.delete(key);
      }
    }
  }
  const permitted = new Set(requested.values());
  return { requested: permitted, generic, excluded: allExcluded ? ['*', ...[...permitted].map((name) => `!${name}`)] : [...excluded.values()] };
}

export const excludedBuilds = (request: string): string[] => buildDirectives(request).excluded;

/** Keep legacy plans usable and require a passing final build when the user explicitly asked for it. */
export function planRequirements(text: string, items: RequirementInput[] | undefined, request: string): RequirementInput[] {
  const { requested, generic, excluded } = buildDirectives(request);
  // Keep dependency references intact so a surviving requirement with a revoked prerequisite fails validation.
  const result = (items ?? []).filter((item) => !(isBuild(item) && buildExcluded(item.check, excluded)));
  const phases = parsePhases(text);
  if (!phases.length) return result;
  const hints = new Set([...result.filter(isBuild).map((item) => item.check), ...phases.flatMap((phase) => npmBuilds(phase.text))]);
  const checks = requested.size ? requested : generic ? (hints.size ? hints : ['build']) : [];
  const ids = new Set((items ?? []).map((item) => item.id));
  for (const check of checks) {
    if (buildExcluded(check, excluded)) continue;
    if (result.some((item) => item.proof === 'check' && item.check === check && item.phase === phases.length)) continue;
    let id = 'verify-build';
    for (let suffix = 2; ids.has(id); suffix++) id = `verify-build-${suffix}`;
    ids.add(id);
    const relativeDir = check === 'build' ? undefined : check.split(' ')[2];
    result.push({
      id, title: relativeDir ? `Verify the build in ${relativeDir}` : 'Verify the build',
      phase: phases.length, priority: 1, dependsOn: [],
      expected: 'The build exits successfully on the final revision.', proof: 'check', check,
    });
  }
  return result;
}
