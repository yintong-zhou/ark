import type { RequirementInput } from '@shared/execution';
import { expect, test } from 'vitest';
import { buildExcluded, excludedBuilds, planRequirements, validateRequirements } from '../../src/main/services/threads/requirements';

const csv: RequirementInput = { id: 'csv', title: 'Export CSV', phase: 1, priority: 1, dependsOn: [], expected: 'CSV contains the requested rows', proof: 'review' };
const filters: RequirementInput = { ...csv, id: 'filters', phase: 2, dependsOn: ['csv'], expected: 'Filtered-out rows are excluded' };
const buildCheck = (check: string): RequirementInput => ({ ...filters, id: 'build', dependsOn: [], proof: 'check', check });
const plan = '# Fix CSV export\n## Phase 1: Export CSV\n## Phase 2: Preserve filters';

test('validates dependencies within and across phases regardless of item order', () => {
  expect(validateRequirements([filters, csv, buildCheck('npm --prefix web run build')], 2)).toBeUndefined();
  expect(validateRequirements([{ ...filters, phase: 1 }, csv], 2)).toBeUndefined();
});

test.each([
  [[csv, csv], /duplicate requirement/],
  [[filters], /unknown requirement csv/],
  [[csv, { ...filters, dependsOn: ['csv', 'csv'] }], /duplicate dependencies/],
  [[{ ...csv, phase: 0 }], /invalid phase/],
  [[{ ...filters, phase: 3 }], /invalid phase/],
  [[{ ...csv, dependsOn: ['filters'] }, filters], /later phase/],
  [[{ ...csv, dependsOn: ['filters'] }, { ...filters, phase: 1 }], /cycle/],
  [[{ ...csv, dependsOn: ['csv'] }], /cycle/],
  [[{ ...csv, expected: ' ' }], /expected evidence/],
] satisfies [RequirementInput[], RegExp][])('rejects invalid requirement graphs %#', (items, error) => {
  expect(validateRequirements(items, 2)).toMatch(error);
});

test.each(['build', 'ruff check .', 'python -m pytest -q', 'npm --prefix frontend.site run build'])('accepts supported check %s', (check) => {
  expect(validateRequirements([buildCheck(check)], 2)).toBeUndefined();
});

test.each([undefined, '', 'npm run build', 'npm --prefix ../web run build', 'npm --prefix web & whoami run build', 'npm --prefix web run build\n', 'build && npm test'])('rejects missing or unsupported canonical check %s', (check) => {
  expect(validateRequirements([{ ...buildCheck('build'), check }], 2)).toMatch(/recognized project check/);
});

test.each([
  'Correggi il CSV, mantieni i filtri e verifica la build.',
  'Verifica che la build riesca.',
  'Assicurati che il progetto compili.',
  'Fix CSV and run the build.',
  'Check that it builds.',
  'Please verify a successful build.',
  'Run `npm run build` at the end.',
])('adds a final build check for %s', (request) => {
  expect(planRequirements(plan, undefined, request)).toEqual([
    expect.objectContaining({ id: 'verify-build', check: 'build', phase: 2, proof: 'check', expected: expect.stringContaining('final revision') }),
  ]);
});

test.each([
  'Build a site and add a homepage.',
  'Update the script used to build the site.',
  'Verify the build pipeline config.',
  'Fix CSV without changing the build.',
  'Fix CSV. Don’t run the build.',
  'Sistema il CSV e non eseguire `npm run build`.',
  'Change the script called `npm run build:docs`.',
])('does not infer a build verification for %s', (request) => {
  expect(planRequirements(plan + '\nRun npm run build', undefined, request)).toEqual([]);
});

test('subdirectory build commands are matched exactly and existing final checks are reused', () => {
  const web = buildCheck('npm --prefix web run build');
  expect(planRequirements(plan, [csv, web], 'Run npm --prefix "./web" run build.')).toEqual([csv, web]);
  expect(planRequirements(plan, [csv, web], 'Run `npm --prefix api run build`.')).toEqual([
    csv, web, expect.objectContaining({ check: 'npm --prefix api run build', proof: 'check' }),
  ]);
  expect(planRequirements(plan + '\nVerify with `npm --prefix web run build`.', undefined, 'Verifica la build.')).toEqual([
    expect.objectContaining({ check: 'npm --prefix web run build', proof: 'check' }),
  ]);
});

test('an earlier build or reviewer report cannot satisfy an explicit build on the final revision', () => {
  const early = { ...buildCheck('build'), phase: 1 };
  const note = { ...filters, id: 'verify-build', expected: 'Builder reports a build was run' };
  expect(planRequirements(plan, [early, note], 'Run the build.')).toEqual([
    early, note, expect.objectContaining({ id: 'verify-build-2', check: 'build', proof: 'check', phase: 2 }),
  ]);
});

test('a later user instruction can withdraw a generic or named build check before planning', () => {
  expect(planRequirements(plan, undefined, 'Please verify the build.\nNon eseguire la build.')).toEqual([]);
  expect(planRequirements(plan, undefined, 'Run npm --prefix web run build and npm --prefix api run build.\nSkip npm --prefix web run build.')).toEqual([
    expect.objectContaining({ check: 'npm --prefix api run build' }),
  ]);
  expect(planRequirements(plan, undefined, 'Verifica la build.\nNon modificare la build.')).toEqual([
    expect.objectContaining({ check: 'build' }),
  ]);
});

test.each([
  ['Non eseguire la build.', ['*']],
  ['Do not run npm test.', []],
  ['Non eseguire `npm run build`.', ['build']],
  ['Skip `npm.cmd --prefix ./web run build`.', ['npm --prefix web run build']],
  ['Do not run the build.\nRun the build now.', []],
  ['Do not run npm run build.\nRun npm.cmd run-script build now.', []],
  ['Skip npm run build.\nThe last output from npm run build was successful.', ['build']],
  ['Skip the build.\nDid you run the build?', ['*']],
  ['Skip npm --prefix web run build.\nRun npm --prefix Web run build.', []],
  ['Skip npm run build.\nSkip npm --prefix web run build.', ['build', 'npm --prefix web run build']],
] satisfies [string, string[]][])('resolves build exclusions for %s', (request, excluded) => {
  expect(excludedBuilds(request)).toEqual(excluded);
});

test('exclusions apply to npm aliases and leave other checks available', () => {
  const excluded = ['build', 'npm --prefix web run build'];
  for (const command of ['build', 'npm run build', 'npm.cmd run build', 'npm.cmd --prefix "./web" run-script build', 'npm run build --prefix web']) {
    expect(buildExcluded(command, excluded)).toBe(true);
  }
  for (const command of ['test', 'npm run test', 'npm run build:docs', 'npm --prefix api run build', 'echo "npm run build"']) {
    expect(buildExcluded(command, excluded)).toBe(false);
  }
  const reenabled = excludedBuilds('Skip the build.\nRun npm --prefix web run build.');
  expect(buildExcluded('npm --prefix web run build', reenabled)).toBe(false);
  expect(buildExcluded('npm --prefix api run build', reenabled)).toBe(true);
  expect(buildExcluded('npm run build', reenabled)).toBe(true);
  expect(buildExcluded('npm run lint', reenabled)).toBe(false);
});

test('planner requirements cannot restore a revoked build or silently remove its dependency', () => {
  const rootBuild = buildCheck('build');
  const webBuild = { ...buildCheck('npm --prefix web run build'), id: 'web-build' };
  const dependent = { ...filters, dependsOn: [rootBuild.id] };
  const remaining = planRequirements(plan, [csv, dependent, rootBuild, webBuild], 'Non eseguire npm run build.');
  expect(remaining).toEqual([csv, dependent, webBuild]);
  expect(validateRequirements(remaining, 2)).toMatch(/unknown requirement build/);
  expect(planRequirements(plan, [csv, rootBuild, webBuild], 'Do not run the build.')).toEqual([csv]);
});
