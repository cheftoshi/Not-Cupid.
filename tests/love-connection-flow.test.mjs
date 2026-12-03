import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOVE_INCLUDED_PICKS, LOVE_MAX_CONNECTIONS, LOVE_MAX_PENDING_INCOMING, LOVE_ROSTER_OPTIONS } from '../lib/matching-policy.ts';

test('Love Line exposes three included picks plus seven alternatives and a hard safety ceiling', () => {
  const pick = readFileSync(new URL('../app/api/match/pick/route.ts', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../supabase/migrations/20260818143000_love_connection_picks.sql', import.meta.url), 'utf8');
  assert.equal(LOVE_ROSTER_OPTIONS, 10);
  assert.equal(LOVE_INCLUDED_PICKS, 3);
  assert.equal(LOVE_MAX_CONNECTIONS, 10);
  assert.equal(LOVE_MAX_PENDING_INCOMING, 3);
  assert.match(pick, /create_love_pick/i);
  assert.match(pick, /p_max_connections: MAX_CONNECTIONS/i);
  assert.match(pick, /status: 402/i);
  assert.match(pick, /p_access_type: accessType/i);
  assert.match(pick, /await acceptMatch\(matchId, user\.id\)/i);
  assert.match(migration, /v_included_used >= 3/i);
  assert.match(migration, /p_access_type = 'paid'/i);
  assert.match(migration, /unique \(user_id, candidate_id\)/i);
});

test('phone-critical Love requests reuse expiry cleanup results instead of rereading live matches', () => {
  const actions = readFileSync(new URL('../lib/match-actions.ts', import.meta.url), 'utf8');
  const roster = readFileSync(new URL('../app/api/match/roster/route.ts', import.meta.url), 'utf8');
  const pick = readFileSync(new URL('../app/api/match/pick/route.ts', import.meta.url), 'utf8');
  const dashboard = readFileSync(new URL('../app/dashboard/page.tsx', import.meta.url), 'utf8');
  assert.match(actions, /releaseTimedOutMatches\(userId: string\): Promise<any\[\]>/i);
  assert.match(actions, /return liveMatches/i);
  assert.match(roster, /const \[myLive, features\] = await Promise\.all/i);
  assert.doesNotMatch(roster, /liveMatchesFor/);
  assert.match(pick, /const myLive = await releaseTimedOutMatches/i);
  assert.match(pick, /const pickAccess = await lovePickAccessFor/i);
  assert.match(dashboard, /const liveMatches = await releaseTimedOutMatches/i);
  assert.doesNotMatch(dashboard, /liveMatchesFor/);
});

test('every Love roster option has a free, phone-safe profile preview before choosing', () => {
  const route = readFileSync(new URL('../app/api/match/roster/route.ts', import.meta.url), 'utf8');
  const pick = readFileSync(new URL('../app/api/match/pick/route.ts', import.meta.url), 'utf8');
  const picker = readFileSync(new URL('../app/dashboard/roster-picker.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../app/dashboard/dashboard.module.css', import.meta.url), 'utf8');
  assert.match(route, /bio, prompts, relationship_style/i);
  assert.match(route, /prompts: normalizeProfilePrompts/i);
  assert.match(route, /interests: Array\.from\(new Set/i);
  assert.match(picker, /view \{first\}&apos;s profile/i);
  assert.match(picker, /role="dialog"/i);
  assert.match(picker, /Free profile/);
  assert.doesNotMatch(picker, /disabled=\{!!picking \|\| !!pickedId\}/);
  assert.match(picker, /reason: typeof data\.code === 'string'/i);
  assert.match(pick, /wasRecentlyExposed/i);
  assert.match(picker, /this profile is free/i);
  assert.match(picker, /document\.body\.style\.overflow = 'hidden'/i);
  assert.match(css, /\.loveProfilePreviewSheet \{/i);
  assert.match(css, /max-height: calc\(var\(--app-visual-viewport-height, 100dvh\)/i);
  assert.match(css, /app-safe-bottom/i);
  assert.match(css, /\.loveProfilePreviewToolbar \{/i);
  assert.match(css, /\.loveProfilePreviewScroll \{/i);
});

test('a pick notifies the other person and mutual acceptance notifies both', () => {
  const actions = readFileSync(new URL('../lib/match-actions.ts', import.meta.url), 'utf8');
  const acceptMigration = readFileSync(new URL('../supabase/migrations/20260819043011_atomic_love_match_acceptance.sql', import.meta.url), 'utf8');
  assert.match(actions, /chose you 👀/i);
  assert.match(actions, /Review their profile, then choose Yes or Pass/i);
  assert.match(actions, /sendInterestNudge/i);
  assert.match(actions, /sendItsAMatchEmails/i);
  assert.match(actions, /idempotencyKey: `match-interest-/i);
  assert.match(actions, /idempotencyKey: `mutual-match-/i);
  assert.match(actions, /participantIds\.map/i);
  assert.match(actions, /claimLoveNotificationEvent/i);
  assert.match(actions, /love_event_id/i);
  assert.match(actions, /rpc\('accept_love_match'/i);
  assert.doesNotMatch(actions, /infoCard\(\{ eyebrow: `\$\{otherName\}'s email`/);
  assert.match(acceptMigration, /for update/i);
  assert.match(acceptMigration, /'accepted_mutual'/i);
  assert.match(acceptMigration, /grant execute on function public\.accept_love_match[\s\S]*to service_role/i);
});

test('Love concierge records and deduplicates immediate, 24h, push-only 48h, final, decision, and expiry events', () => {
  const migration = readFileSync(new URL('../supabase/migrations/20260818174000_love_concierge_event_ledger.sql', import.meta.url), 'utf8');
  const ledger = readFileSync(new URL('../lib/love-notification-ledger.ts', import.meta.url), 'utf8');
  const cron = readFileSync(new URL('../app/api/cron/expiring-soon/route.ts', import.meta.url), 'utf8');
  const dashboard = readFileSync(new URL('../app/dashboard/love-connections.tsx', import.meta.url), 'utf8');
  const stats = readFileSync(new URL('../app/api/admin-stats/route.ts', import.meta.url), 'utf8');
  assert.match(migration, /create table if not exists public\.love_notification_events/i);
  assert.match(migration, /claim_love_notification_event/i);
  assert.match(migration, /claim_love_notification_event/i);
  assert.match(ledger, /recordLoveDecision/i);
  assert.match(ledger, /recordLoveExpiry/i);
  assert.match(cron, /decision_24h/i);
  assert.match(cron, /decision_48h/i);
  assert.match(cron, /decision_final/i);
  assert.match(cron, /isMidpoint\s*\?\s*\[\]/i);
  assert.match(cron, /pushed48h/i);
  assert.match(cron, /You have a Love Line choice waiting/i);
  assert.match(cron, /Your Love Line choice closes soon/i);
  assert.match(cron, /loveDashboardUrl/i);
  assert.match(dashboard, /They chose you\. Say yes or pass\./);
  assert.match(dashboard, /Review and decide/);
  assert.match(stats, /loveFunnel/i);
  assert.match(stats, /peopleNeedToAnswer/i);
});

test('the mutual no-message nudge is deduplicated and fail-closed behind exact approval', () => {
  const cron = readFileSync(new URL('../app/api/cron/expiring-soon/route.ts', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../supabase/migrations/20260818184532_love_performance_and_interaction_funnel.sql', import.meta.url), 'utf8');
  assert.match(cron, /MUTUAL_NUDGE_VERSION = 'love-mutual-no-message-v2-2026-10-07'/i);
  assert.match(cron, /process\.env\.LOVE_MUTUAL_NUDGE_APPROVAL_VERSION === MUTUAL_NUDGE_VERSION/i);
  assert.match(cron, /if \(mutualNudgeEnabled\)/i);
  assert.match(cron, /mutual_no_message_12h/i);
  assert.match(migration, /'mutual_no_message_12h'/i);
  assert.match(migration, /claim_love_notification_event/i);
});

test('roster rotation email retries are idempotent', () => {
  const rematch = readFileSync(new URL('../app/api/cron/rematch/route.ts', import.meta.url), 'utf8');
  assert.match(rematch, /idempotencyKey: `roster-rotation-/i);
  assert.match(rematch, /value: 'roster_rotation'/i);
});

test('chat notification email failures remain retryable and route retries are idempotent', () => {
  const messages = readFileSync(new URL('../app/api/messages/route.ts', import.meta.url), 'utf8');
  const notification = readFileSync(new URL('../lib/love-message-notification.ts', import.meta.url), 'utf8');
  const email = readFileSync(new URL('../lib/email.ts', import.meta.url), 'utf8');
  assert.match(messages, /enqueueLoveMessageNotification\([\s\S]*messageId: message\.id/i);
  assert.match(notification, /idempotencyKey: `chat-message-/i);
  assert.match(notification, /if \(!emailResult\.ok\)\s+return \{ complete: false/i);
  assert.match(email, /providerMessage: safeProviderMessage/i);
  assert.match(email, /redacted-email/i);
});

test('admin engagement metrics exclude test accounts and show notification reach', () => {
  const route = readFileSync(new URL('../app/api/admin/pools/route.ts', import.meta.url), 'utf8');
  assert.match(route, /\.not\('is_test', 'is', true\)/i);
  assert.match(route, /loggedIn24h/i);
  assert.match(route, /loggedIn48h/i);
  assert.match(route, /loggedIn12d/i);
  assert.match(route, /emailReachable12d/i);
  assert.match(route, /pushReachable12d/i);
  assert.match(route, /rosterNotified7d/i);
});

test('Love dashboard keeps pending and mutual people in one filterable connection inbox', () => {
  const dashboard = readFileSync(new URL('../app/dashboard/page.tsx', import.meta.url), 'utf8');
  const inbox = readFileSync(new URL('../app/dashboard/love-connections.tsx', import.meta.url), 'utf8');
  assert.match(dashboard, /<LoveConnections/i);
  assert.doesNotMatch(dashboard, /className=\{styles\.loveChatPanel\}/);
  assert.doesNotMatch(dashboard, /lockedOffers|profileUnlocked|unlockItems|LoveUnlockOffer/);
  assert.match(inbox, /your-move/i);
  assert.match(inbox, /chatting/i);
  assert.match(inbox, /waiting/i);
  assert.match(inbox, />end</i);
  assert.match(inbox, /<EndMatchDialog/i);
  assert.match(inbox, /visible\.map\(\(connection\)/i);
  assert.doesNotMatch(inbox, /LoveUnlockOffer|unlockItems|paywall/);
  const room = readFileSync(new URL('../app/match/[id]/chat-room.tsx', import.meta.url), 'utf8');
  assert.match(room, /Do you want to connect with/i);
  assert.match(room, /answerIncomingChoice\('yes'\)/i);
  assert.match(room, /answerIncomingChoice\('pass'\)/i);
});

test('the full compatibility profile is included after mutual connection', () => {
  const page = readFileSync(new URL('../app/match/[id]/page.tsx', import.meta.url), 'utf8');
  const room = readFileSync(new URL('../app/match/[id]/chat-room.tsx', import.meta.url), 'utf8');
  assert.match(page, /visibleOtherUser = mutuallyConnected \? safeOtherUser : freeLoveProfileView/i);
  assert.match(page, /profileUnlocked=\{mutuallyConnected\}/i);
  assert.match(room, /full compatibility profile included/i);
  assert.doesNotMatch(room, /unlock-checkout|unlock once · \$0\.99|unlockAvailable/);
});

test('extra connection checkout is person-specific, transparent, and idempotent', () => {
  const checkout = readFileSync(new URL('../app/api/match/connection-checkout/route.ts', import.meta.url), 'utf8');
  const complete = readFileSync(new URL('../app/api/match/connection-complete/route.ts', import.meta.url), 'utf8');
  const access = readFileSync(new URL('../lib/love-pick-access.ts', import.meta.url), 'utf8');
  const webhook = readFileSync(new URL('../app/api/stripe-webhook/route.ts', import.meta.url), 'utf8');
  const lintCleanup = readFileSync(new URL('../supabase/migrations/20260818144500_love_pick_lint_cleanup.sql', import.meta.url), 'utf8');
  assert.match(checkout, /Payments are disabled for test accounts/i);
  assert.match(checkout, /Their profile stays free/i);
  assert.match(checkout, /decline or the request expires first/i);
  assert.match(checkout, /metadata\[candidate_id\]/i);
  assert.match(complete, /recordLoveConnectionPurchase/i);
  assert.match(access, /never reset an already-consumed credit/i);
  assert.match(access, /payment_status === 'paid'/i);
  assert.doesNotMatch(access, /payment_status === 'paid' \|\| session\?\.status === 'complete'/);
  assert.match(webhook, /type === 'love_connection'/i);
  assert.match(webhook, /product: 'love_connection'/i);
  assert.match(lintCleanup, /perform u\.id from public\.love_connection_unlocks/i);
  assert.doesNotMatch(lintCleanup, /v_unlock/);
});

test('a paid fourth pick returns as an in-app credit when it never becomes mutual', () => {
  const migration = readFileSync(new URL('../supabase/migrations/20260818152000_paid_love_credit_returns.sql', import.meta.url), 'utf8');
  const access = readFileSync(new URL('../lib/love-pick-access.ts', import.meta.url), 'utf8');
  const checkout = readFileSync(new URL('../app/api/match/connection-checkout/route.ts', import.meta.url), 'utf8');
  const roster = readFileSync(new URL('../app/dashboard/roster-picker.tsx', import.meta.url), 'utf8');
  const pass = readFileSync(new URL('../app/api/matches/[id]/pass/route.ts', import.meta.url), 'utf8');
  const expiry = readFileSync(new URL('../lib/match-actions.ts', import.meta.url), 'utf8');
  assert.match(migration, /drop constraint if exists love_pick_ledger_unlock_id_key/i);
  assert.match(migration, /p_decliner_id = v_ledger\.user_id[\s\S]*return null/i);
  assert.match(migration, /set status = 'credit', intended_candidate_id = null, match_id = null/i);
  assert.match(migration, /return 'paid'/i);
  assert.match(access, /Your Love credit is back/i);
  assert.match(access, /Your next extra Love pick is covered in the app/i);
  assert.match(checkout, /credit && checkoutMode === 'extra_connection'/i);
  assert.doesNotMatch(checkout, /bindLoveCreditToCompatibilityRead/);
  assert.doesNotMatch(readFileSync(new URL('../lib/love-compatibility-access.ts', import.meta.url), 'utf8'), /bindLoveCreditToCompatibilityRead/);
  assert.match(roster, /One Love credit is ready/);
  assert.match(roster, /Match and chat with/);
  assert.match(pass, /returnLovePickEntitlement\(id, user\.id\)/i);
  assert.match(expiry, /returnLovePickEntitlement\(claimed\.id, null\)/i);
  assert.match(expiry, /\.is\('ended_at', null\)/i);
});

test('one paid Love entitlement opens a private AI compatibility read and the same person-specific connection', () => {
  const migration = readFileSync(new URL('../supabase/migrations/20260818203000_love_ai_compatibility_reads.sql', import.meta.url), 'utf8');
  const checkout = readFileSync(new URL('../app/api/match/connection-checkout/route.ts', import.meta.url), 'utf8');
  const paymentProvider = readFileSync(new URL('../lib/payment-provider.ts', import.meta.url), 'utf8');
  const complete = readFileSync(new URL('../app/api/match/connection-complete/route.ts', import.meta.url), 'utf8');
  const access = readFileSync(new URL('../lib/love-compatibility-access.ts', import.meta.url), 'utf8');
  const report = readFileSync(new URL('../app/api/love/compatibility-read/[candidateId]/route.ts', import.meta.url), 'utf8');
  const picker = readFileSync(new URL('../app/dashboard/roster-picker.tsx', import.meta.url), 'utf8');
  const matchPage = readFileSync(new URL('../app/match/[id]/page.tsx', import.meta.url), 'utf8');
  const matchPanel = readFileSync(new URL('../app/match/[id]/compatibility-read-panel.tsx', import.meta.url), 'utf8');
  const privacy = readFileSync(new URL('../app/privacy/page.tsx', import.meta.url), 'utf8');
  assert.match(migration, /create table if not exists public\.love_compatibility_reads/i);
  assert.match(migration, /unique \(user_id, candidate_id\)/i);
  assert.match(migration, /connection_unlock_id uuid unique/i);
  assert.match(checkout, /AI Compatibility Read \+ Love connection/i);
  assert.match(checkout, /idempotencyKey/i);
  assert.match(paymentProvider, /Idempotency-Key/i);
  assert.match(checkout, /metadata\[checkout_mode\]/i);
  assert.match(complete, /compatibility_read=ready/i);
  assert.match(access, /ensureCompatibilityReadEntitlement/i);
  assert.match(report, /sixSignalBands/i);
  assert.match(report, /Exact scores and raw answers are intentionally absent/i);
  assert.match(report, /not the full research inventory/i);
  assert.doesNotMatch(report, /from\('messages'\)/);
  assert.match(picker, /AI \+ HEXACO/i);
  assert.match(picker, /Unlock read and connection · \$0\.99/);
  assert.match(picker, /never a second charge/i);
  assert.match(matchPage, /compatibilityReadAvailable/i);
  assert.match(matchPanel, /yours to keep/i);
  assert.match(matchPanel, /open compatibility read/i);
  assert.match(privacy, /reveal your raw quiz answers or exact trait scores/i);
  const stats = readFileSync(new URL('../app/api/admin-stats/route.ts', import.meta.url), 'utf8');
  assert.match(stats, /compatibilityReadOpens/i);
  assert.match(stats, /compatibility_read_paywall/i);
});

test('the isolated admin seed world mirrors the populated Love roster', () => {
  const seeder = readFileSync(new URL('../app/api/admin/seed-test/route.ts', import.meta.url), 'utf8');
  const admin = readFileSync(new URL('../app/admin/admin-client.tsx', import.meta.url), 'utf8');
  assert.match(seeder, /up to ten when supply allows/i);
  assert.match(seeder, /love_pick_ledger/i);
  assert.match(seeder, /love_connection_unlocks/i);
  assert.match(admin, /12 test accounts/i);
  assert.match(admin, /populated curated roster/i);
});

test('Love responsiveness caps pending incoming choices and only resets on an explicit decision', () => {
  const roster = readFileSync(new URL('../app/api/match/roster/route.ts', import.meta.url), 'utf8');
  const pick = readFileSync(new URL('../app/api/match/pick/route.ts', import.meta.url), 'utf8');
  const pass = readFileSync(new URL('../app/api/matches/[id]/pass/route.ts', import.meta.url), 'utf8');
  const emailPass = readFileSync(new URL('../app/api/match-pass/route.ts', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../supabase/migrations/20260818184532_love_performance_and_interaction_funnel.sql', import.meta.url), 'utf8');
  assert.match(roster, /pendingIncoming\.get\(p\.id\).*LOVE_MAX_PENDING_INCOMING/i);
  assert.doesNotMatch(roster, /ignored_picks:\s*0/);
  assert.match(pick, /candidatePendingIncoming < LOVE_MAX_PENDING_INCOMING/i);
  assert.match(pick, /already:\s*true/i);
  assert.match(pass, /ignored_picks:\s*0/i);
  assert.match(emailPass, /ignored_picks:\s*0/i);
  assert.match(migration, /v_candidate_pending_incoming >= 3/i);
});

test('Love interaction and performance events are measurable without raw client payloads', () => {
  const events = readFileSync(new URL('../app/api/love/events/route.ts', import.meta.url), 'utf8');
  const performance = readFileSync(new URL('../app/api/performance/route.ts', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../supabase/migrations/20260818184532_love_performance_and_interaction_funnel.sql', import.meta.url), 'utf8');
  const vitals = readFileSync(new URL('../components/web-vitals.tsx', import.meta.url), 'utf8');
  const stats = readFileSync(new URL('../app/api/admin-stats/route.ts', import.meta.url), 'utf8');
  assert.match(events, /const EVENTS = new Set/i);
  assert.match(events, /safeMetadata/i);
  assert.match(performance, /web_vital/i);
  assert.match(vitals, /useReportWebVitals/i);
  assert.match(migration, /create table if not exists public\.app_client_events/i);
  assert.match(migration, /app_experience_summary/i);
  assert.match(stats, /appExperience/i);
});

test('chat polling is incremental, idempotent, adaptive, and paginates older history', () => {
  const messages = readFileSync(new URL('../app/api/messages/route.ts', import.meta.url), 'utf8');
  const room = readFileSync(new URL('../app/match/[id]/chat-room.tsx', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../app/match/[id]/page.tsx', import.meta.url), 'utf8');
  assert.match(messages, /client_id/i);
  assert.match(messages, /\.lt\('created_at', before\)/i);
  assert.match(messages, /hasMore/i);
  assert.match(room, /chatPollDelay\(realtimeConnected, document.visibilityState === 'visible'\)/i);
  assert.match(room, /useChatRealtime\(realtimeTopic/i);
  assert.match(room, /loadOlderMessages/i);
  assert.match(room, /client_id: clientId/i);
  assert.match(page, /\.limit\(100\)/i);
  assert.match(page, /hasOlderMessages/i);
});

test('phone match room separates chat, plan, and profile below the measured PWA nav', () => {
  const room = readFileSync(new URL('../app/match/[id]/chat-room.tsx', import.meta.url), 'utf8');
  const roomCss = readFileSync(new URL('../app/match/[id]/chat.module.css', import.meta.url), 'utf8');
  const nav = readFileSync(new URL('../components/top-nav.tsx', import.meta.url), 'utf8');
  assert.match(room, /'chat' \| 'plan' \| 'profile'/i);
  assert.match(room, /data-mobile-panel=\{mobilePanel\}/i);
  assert.match(room, /role="group"/i);
  assert.match(room, /aria-pressed=\{mobilePanel === panel\}/i);
  assert.match(room, /mutual=\{!!\(liveMatch\?\.user_1_accepted/i);
  assert.match(room, /plan together after the mutual yes/i);
  assert.match(room, /if \(pendingAccept\)/i);
  assert.doesNotMatch(room, /Math\.random\(\).*PLACEHOLDERS|PLACEHOLDERS\[Math\.floor/);
  assert.doesNotMatch(room, /useState\(\(\) => Date\.now\(\)\)/);
  assert.match(room, /timeZone: 'America\/New_York'/i);
  assert.match(roomCss, /var\(--app-top-nav-height/i);
  assert.match(roomCss, /data-mobile-panel='plan'/i);
  assert.match(roomCss, /data-mobile-panel='profile'/i);
  assert.match(nav, /ResizeObserver/i);
});

test('ending remains free and safe but does not replenish a user-started roster pick', () => {
  const route = readFileSync(new URL('../app/api/matches/[id]/end/route.ts', import.meta.url), 'utf8');
  const dialog = readFileSync(new URL('../components/end-match-dialog.tsx', import.meta.url), 'utf8');
  // State/history/penalty transitions now execute atomically in PostgreSQL.
  // Runtime eligibility is exercised in safety-group-three.sql and route tests.
  assert.match(route, /end_love_match_safely/i);
  assert.match(dialog, /does not replenish a pick you started/i);
  assert.match(dialog, /end connection →/i);
  assert.match(route, /returnLovePickEntitlement\(id, user\.id\)/i);
});

test('every terminal or legacy Love pair is excluded before another pick can fail', () => {
  const actions = readFileSync(new URL('../lib/match-actions.ts', import.meta.url), 'utf8');
  const roster = readFileSync(new URL('../app/api/match/roster/route.ts', import.meta.url), 'utf8');
  const pick = readFileSync(new URL('../app/api/match/pick/route.ts', import.meta.url), 'utf8');
  const cron = readFileSync(new URL('../app/api/cron/rematch/route.ts', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../supabase/migrations/20260906200000_close_love_history_and_shadow_gaps.sql', import.meta.url), 'utf8');
  assert.match(actions, /await recordMatchHistory\(claimed, 'expired'\)/i);
  assert.match(cron, /recordMatchHistory\(match, 'expired', nowIso\)/i);
  assert.match(roster, /priorMatchesResult/i);
  assert.match(pick, /code: 'already_matched'/i);
  assert.match(pick, /claimErr\.code === '23505'/i);
  assert.match(migration, /capture_terminal_love_match_history_trigger/i);
  assert.match(migration, /with newest_terminal as/i);
});
