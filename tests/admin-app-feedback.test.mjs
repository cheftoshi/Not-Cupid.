import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as jsxRuntime from 'react/jsx-runtime';
import { loadTs, nextMock } from './helpers/load-ts.mjs';

const fixture = (id, body, user_id = null) => ({
  id, body, user_id, created_at: '2026-01-01T00:00:00Z', replied_at: null, reply_body: null,
});
const stubUser = { id: 'synthetic-author', name: 'Test member', email: 'test@example.invalid' };

async function loadRoute({ admin = true, rows = [], feedbackError = null, users = [], authorError = null } = {}) {
  const queries = [];
  const { GET } = await loadTs('app/api/admin/feedback/route.ts', {
    'next/server': nextMock,
    '@/lib/admin': { getCurrentAdmin: async () => admin },
    '@/lib/supabase': { supabaseAdmin: { from(table) {
      queries.push(table);
      if (table === 'feedback') return { select: () => ({
        order: () => ({ limit: async () => ({ data: rows, error: feedbackError }) }),
      }) };
      assert.equal(table, 'users');
      return { select: () => ({ in: async () => ({ data: users, error: authorError }) }) };
    } } },
  });
  const response = await GET();
  return { status: response.status, data: await response.json(), queries };
}

async function renderSection(appFeedback) {
  const { AppFeedbackSection } = await loadTs('app/admin/admin-client.tsx', {
    'react/jsx-runtime': jsxRuntime,
    react: { useEffect() {}, useState() {} },
    '@/lib/fetch-helpers': { parseResponse() {} },
    './admin.module.css': { default: {} },
    '@/components/admin-city-connections': { default() {} },
    '@/components/admin-account-cleanup': { default() {} },
    'next/link': { default() {} },
  });
  return renderToStaticMarkup(createElement(AppFeedbackSection, {
    appFeedback, loadFeedback() {}, replyOpen: null, toggleReply() {}, replyText: '',
    setReplyText() {}, replyBusy: false, sendFeedbackReply() {},
  }));
}

test('admin auth gate and successful empty list stay distinct from a failed query', async () => {
  const denied = await loadRoute({ admin: false });
  assert.equal(denied.status, 403);
  assert.deepEqual(denied.queries, []);
  const empty = await loadRoute();
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.data, { items: [], total: 0 });
  const error = await loadRoute({ rows: null, feedbackError: { message: 'private database detail' } });
  assert.equal(error.status, 500);
  assert.deepEqual(error.data, { error: 'Could not load feedback' });
  assert.deepEqual(error.queries, ['feedback']);
});

test('legacy markers group only explicit prefix labels, mask labeled tests, and preserve safety records', async () => {
  const result = await loadRoute({ rows: [
    fixture('a', 'Question about [FRIEND SAFETY REPORT] labels', stubUser.id),
    fixture('b', '[FRIEND SAFETY REPORT] Synthetic scene flag', stubUser.id),
    fixture('c', '[PENTEST-XSS-PROBE] private synthetic fixture'),
    fixture('d', '[FRIEND SAFETY REPORT]not a full label'),
  ], users: [stubUser] });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.items.map((x) => x.kind),
    ['product-feedback', 'safety-report', 'security-test', 'product-feedback']);
  assert.equal(result.data.items[1].body, '[FRIEND SAFETY REPORT] Synthetic scene flag');
  assert.equal(result.data.items[2].body, null);
  assert.equal(result.data.items[0].user.email, stubUser.email);
  assert.equal(result.data.total, 4);
});

test('missing author lookup does not reclassify a member comment as anonymous or hide the comment', async () => {
  const { data } = await loadRoute({
    rows: [fixture('a', 'Member comment', stubUser.id), fixture('b', 'Anonymous comment')],
    authorError: { message: 'private error' },
  });
  assert.deepEqual(data.items.map(({ user, body, authorUnavailable }) => [user, body, authorUnavailable]),
    [[null, 'Member comment', true], [null, 'Anonymous comment', false]]);
});

test('actual feedback section exposes distinct accessible loading, retry, and empty states', async () => {
  const loading = await renderSection({ status: 'loading' });
  assert.match(loading, /role="status">Loading app feedback/);
  const error = await renderSection({ status: 'error' });
  assert.match(error, /role="alert">Couldn’t load app feedback/);
  assert.match(error, /<button type="button">Retry loading app feedback<\/button>/);
  assert.doesNotMatch(error, /No feedback yet/);
  assert.match(await renderSection({ status: 'ready', items: [] }), /No feedback yet/);
});

test('actual section groups labeled entries separately and does not render test body', async () => {
  const { data } = await loadRoute({ rows: [
    fixture('a', 'Product suggestion', stubUser.id),
    fixture('b', '[FRIEND SAFETY REPORT] Synthetic scene flag'),
    fixture('c', '[PENTEST-XSS-PROBE] synthetic test marker'),
  ], users: [stubUser] });
  const html = await renderSection({ status: 'ready', items: data.items });
  assert.match(html, /id="app-feedback"/);
  assert.match(html, /id="app-feedback-product">Product feedback \(1\)/);
  assert.match(html, /id="app-feedback-labeled">Entries labeled as safety reports or security tests \(2\)/);
  assert.match(html, /Product suggestion/);
  assert.match(html, /Synthetic scene flag/);
  assert.match(html, /Security-test body hidden/);
  assert.doesNotMatch(html, /synthetic test marker/);
});
