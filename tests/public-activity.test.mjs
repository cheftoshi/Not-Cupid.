import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PUBLIC_MEMBER_FLOOR,
  PUBLIC_PLAN_FLOOR,
  publicActivityLine,
  roundDownForDisplay,
} from '../lib/public-activity-copy.ts';

test('public counts round down, never up', () => {
  assert.equal(roundDownForDisplay(597), 590);
  assert.equal(roundDownForDisplay(100), 100);
  assert.equal(roundDownForDisplay(1234), 1200);
  assert.equal(roundDownForDisplay(1299), 1200);
});

test('nothing shows below the member floor or when the read failed', () => {
  assert.equal(PUBLIC_MEMBER_FLOOR, 100);
  assert.equal(publicActivityLine('Boston', 99, 20), null);
  assert.equal(publicActivityLine('Boston', null, 20), null);
  assert.equal(publicActivityLine('Boston', undefined, undefined), null);
  assert.equal(publicActivityLine('Boston', Number.NaN, 5), null);
});

test('member line uses the real rounded count', () => {
  assert.equal(publicActivityLine('Boston', 597, null), '590+ people in Boston have joined');
  assert.equal(publicActivityLine('Boston', 1234, 0), '1,200+ people in Boston have joined');
});

test('open plans only show with enough of them and alongside the member line', () => {
  assert.equal(PUBLIC_PLAN_FLOOR, 3);
  assert.equal(publicActivityLine('Boston', 597, 2), '590+ people in Boston have joined');
  assert.equal(publicActivityLine('Boston', 597, 3), '590+ people in Boston have joined · 3 open plans right now');
  assert.equal(publicActivityLine('Boston', 50, 12), null);
});

test('landing reads real counts on the server and excludes test and deleted accounts', () => {
  const reader = readFileSync(new URL('../lib/public-activity.ts', import.meta.url), 'utf8');
  assert.match(reader, /\.is\('deleted_at', null\)/);
  assert.match(reader, /\.not\('is_test', 'is', true\)/);
  assert.match(reader, /\.eq\('is_test', false\)/);
  assert.match(reader, /revalidate: 3600/);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /bostonActivityLine/);
  const client = readFileSync(new URL('../app/landing-client.tsx', import.meta.url), 'utf8');
  assert.match(client, /\{activity && <p className=\{styles\.liveCount\}>\{activity\}<\/p>\}/);
});
