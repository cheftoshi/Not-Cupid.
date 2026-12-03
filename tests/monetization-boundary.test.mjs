import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Love profiles, acceptance, replies, planning, and safety controls stay free', () => {
  const roster = read('../app/dashboard/roster-picker.tsx');
  const faq = read('../app/faq/page.tsx');
  const how = read('../app/how-it-works/page.tsx');
  const privacy = read('../app/privacy/page.tsx');
  const terms = read('../app/terms/page.tsx');

  assert.match(roster, /this profile is free/i);
  assert.match(faq, /The recipient never pays to accept or reply/i);
  assert.match(how, /accepting, replying, blocking and reporting never cost anything/i);
  assert.match(privacy, /before choosing/i);
  assert.match(terms, /Basic profile viewing, accepting connections, replying, blocking, reporting, and member-created plans are free/i);
  for (const source of [roster, faq, how, privacy, terms]) {
    assert.doesNotMatch(source, /unlocking a full match profile|Love profile unlocks|every private profile/i);
  }
});

test('core profiles stay free while optional AI decision support and extra picks can be paid', () => {
  const picker = read('../app/dashboard/roster-picker.tsx');
  const pick = read('../app/api/match/pick/route.ts');
  const reportRoute = read('../app/api/love/compatibility-read/[candidateId]/route.ts');
  const migration = read('../supabase/migrations/20260818143000_love_connection_picks.sql');
  const creditMigration = read('../supabase/migrations/20260818152000_paid_love_credit_returns.sql');
  assert.match(picker, /includedRemaining <= 0/i);
  assert.match(picker, /extra Love connection · one-time \$0\.99/i);
  assert.match(picker, /AI \+ HEXACO/i);
  assert.match(picker, /Raw answers and exact scores stay private/i);
  assert.match(reportRoute, /paywall: true/i);
  assert.match(reportRoute, /exact trait scores/i);
  assert.match(pick, /pickAccess\.includedRemaining > 0/i);
  assert.match(pick, /paywall: true/i);
  assert.match(migration, /recipient never pays/i);
  assert.match(creditMigration, /return_love_pick_entitlement/i);
  assert.match(creditMigration, /access_type in \('included', 'paid'\)/i);
});

test('payment routes prevent test charges and duplicate subscriber purchases', () => {
  const love = read('../app/api/match/connection-checkout/route.ts');
  const friend = read('../app/api/friend/checkout/route.ts');
  const pro = read('../app/api/pro/checkout/route.ts');

  for (const source of [love, friend, pro]) {
    assert.match(source, /Payments are disabled for test accounts/i);
  }
  assert.match(friend, /isPro\(user\)/i);
  assert.match(pro, /A subscription is already linked/i);
});

test('checkout analytics distinguish intent from an actual Stripe handoff', () => {
  const stats = read('../app/api/admin-stats/route.ts');
  const admin = read('../app/admin/admin-client.tsx');
  assert.match(stats, /checkout_clicked/i);
  assert.match(stats, /stripe_session_created/i);
  assert.match(stats, /row\.product !== 'love_profile'/i);
  assert.match(admin, /Checkout clicks/i);
  assert.match(admin, /Stripe sessions/i);
  assert.match(admin, /Current totals exclude the retired profile-view paywall/i);
});

test('Love coach uses free profile context without leaking paid deep answers', () => {
  const coach = read('../app/api/matches/[id]/coach/route.ts');
  assert.match(coach, /profileContext: \{ interests: safeInterests, bio:/i);
  assert.doesNotMatch(coach, /profileUnlocked|unlockedProfileContext|match_unlocks/);
});

test('an extra-connection purchase is pair-specific and never charges the recipient', () => {
  const webhook = read('../app/api/stripe-webhook/route.ts');
  const checkout = read('../app/api/match/connection-checkout/route.ts');
  assert.match(checkout, /metadata\[candidate_id\]/i);
  assert.match(checkout, /If mutual, chat is included/i);
  assert.match(checkout, /returns as an in-app credit/i);
  assert.doesNotMatch(webhook, /Someone unlocked your profile/);
});

test('a returned connection credit is reusable without forcing another AI-read checkout', () => {
  const picker = read('../app/dashboard/roster-picker.tsx');
  assert.match(picker, /submitPick\(c, hasCredit\)/i);
  assert.match(picker, /use returned credit/i);
  assert.doesNotMatch(picker, /A returned\/pre-release connection credit also carries the new read/);
});
