import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Thread } from '@shared/thread';
import { PermissionSelect } from '../../src/renderer/components/PermissionSelect';
import { ThreadView } from '../../src/renderer/components/ThreadView';

const thread = (status: string) =>
  ({ id: 't1', title: 'T', status, phase: 'planning', team: ['dev'], approvals: [], permissionMode: 'auto' }) as unknown as Thread;
const view = (status: string) =>
  renderToStaticMarkup(createElement(ThreadView, { thread: thread(status), messages: [], agents: [], tags: [], onLink: () => {}, onTag: () => {} }));

test('the access selector sits in the tool row under the message field, after attach and mention', () => {
  const html = view('idle');
  const surface = html.indexOf('composer-surface');
  const field = html.indexOf('aria-label="Message the thread"');
  const attach = html.indexOf('aria-label="Attach files or images"');
  const mention = html.indexOf('aria-label="Mention an agent"');
  const select = html.indexOf('aria-label="Permissions: Approve for me"');
  expect(surface).toBeGreaterThan(-1);
  // the box is the field: the input on its own row, then the tools
  expect([surface, field, attach, mention, select].every((at, i, all) => i === 0 || at > all[i - 1])).toBe(true);
  // a line icon, not a text glyph
  expect(html.slice(select).split('</button>')[0]).toContain('<svg');
  expect(html).not.toContain('▾');
});

test('while the team runs, the pause note travels with the selector instead of a row over the conversation', () => {
  const html = view('running');
  expect(html).toMatch(/title="[^"]*Changing permissions pauses the team[^"]*"/);
  expect(html).not.toMatch(/<span[^>]*>Changing permissions pauses the team<\/span>/);
});

test('the selector keeps its accessible name, menu semantics and disabled state', () => {
  const html = renderToStaticMarkup(createElement(PermissionSelect, { value: 'full', onChange: () => {}, disabled: true }));
  expect(html).toMatch(/^<button type="button"/);
  expect(html).toContain('aria-label="Permissions: Full access"');
  expect(html).toContain('aria-haspopup="menu"');
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('disabled=""');
  // the label stays readable where there is room; the accessible name covers narrow widths
  expect(html).toContain('Full access</span>');
});
