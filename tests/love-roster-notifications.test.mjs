import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('maintenance cron only announces a roster after verified membership change', () => {
  const route = readFileSync(new URL('../app/api/cron/rematch/route.ts', import.meta.url), 'utf8');
  assert.match(route, /composeLoveRosterForUser/i);
  assert.match(route, /if \(result\.rosterChanged\) rostersChanged\+\+/i);
  assert.match(route, /changedAt <= handledAt/i);
  assert.match(route, /nudgedAt >= nudgeCutoff/i);
  assert.match(route, /roster_notification_attempted_at/i);
  assert.match(route, /6 \* 60 \* 60 \* 1000/i);
  assert.match(route, /sendEmail/i);
  assert.match(route, /sendPushToUser/i);
  assert.doesNotMatch(route, /roster_snapshot:\s*\[\]/);
  assert.match(route, /At least one fresh compatible person is now in your roster/i);
});

test('Love roster exposes only consented availability and coarse activity labels', () => {
  const route = readFileSync(new URL('../app/api/match/roster/route.ts', import.meta.url), 'utf8');
  const picker = readFileSync(new URL('../app/dashboard/roster-picker.tsx', import.meta.url), 'utf8');
  assert.match(route, /loveAvailability/i);
  assert.match(route, /activityLabel/i);
  assert.doesNotMatch(route, /lastUsedAt:/);
  assert.match(picker, /actively looking/i);
  assert.match(picker, /open to meeting/i);
  assert.doesNotMatch(picker, /weekly reminder by email/);
});
