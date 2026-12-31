import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUESTIONS, VIBE_QUESTIONS, ARCHETYPES, FRIEND_VIBE_KEYS,
  questionWording, vibeOrderFor, missingVibeQuestions, recordVibeAnswer, vibesFromAnswers, computeScores,
} from '../lib/quiz-data.ts';

const DATING_KEYS = ['date_freq', 'future', 'comm'];

test('Friend-only signups are asked only the non-dating Day to day questions', () => {
  const order = vibeOrderFor(true);
  assert.deepEqual(order.map(i => VIBE_QUESTIONS[i].key), [...FRIEND_VIBE_KEYS]);
  for (const i of order) assert.ok(!DATING_KEYS.includes(VIBE_QUESTIONS[i].key));
});

test('Love and Both signups still get every Day to day question in the same order', () => {
  assert.deepEqual(vibeOrderFor(false), VIBE_QUESTIONS.map((_, i) => i));
});

test('distinct Friend answers persist under their own keys and dating keys stay absent', () => {
  const order = vibeOrderFor(true);
  let answers = [];
  order.forEach((qi, n) => { answers = recordVibeAnswer(answers, qi, n); }); // options A, B, C
  assert.equal(answers.length, VIBE_QUESTIONS.length);
  const vibes = vibesFromAnswers(answers);
  const expected = Object.fromEntries(order.map((qi, n) => [VIBE_QUESTIONS[qi].key, VIBE_QUESTIONS[qi].score[n]]));
  assert.deepEqual(vibes, expected);
  for (const key of DATING_KEYS) assert.equal(key in vibes, false);
});

test('a skipped Friend question is stored as a skip, not a score', () => {
  const [first, second] = vibeOrderFor(true);
  let answers = recordVibeAnswer([], first, -1);
  answers = recordVibeAnswer(answers, second, 2);
  const vibes = vibesFromAnswers(answers);
  assert.equal(VIBE_QUESTIONS[first].key in vibes, false);
  assert.equal(vibes[VIBE_QUESTIONS[second].key], VIBE_QUESTIONS[second].score[2]);
});

test('Love answers are unchanged by the helper', () => {
  let answers = [];
  vibeOrderFor(false).forEach(i => { answers = recordVibeAnswer(answers, i, 1); });
  assert.deepEqual(answers, VIBE_QUESTIONS.map(() => 1));
  assert.deepEqual(vibesFromAnswers(answers), Object.fromEntries(VIBE_QUESTIONS.map(q => [q.key, q.score[1]])));
});

test('friend wording keeps every option slot, so saved drafts and scores line up', () => {
  for (const q of QUESTIONS) {
    const friend = questionWording(q, true);
    assert.equal(friend.opts.length, q.opts.length, q.q);
    assert.deepEqual(questionWording(q, false), { q: q.q, opts: q.opts });
  }
  // A draft answered under either wording scores the same: answers are option indexes.
  const answers = QUESTIONS.map((_, i) => i % 4);
  assert.deepEqual(computeScores(answers), computeScores([...answers]));
});

test('friend wording never mentions dating, and every type has friend copy', () => {
  const dating = /\b(ex|date|dating|partner|match)\b/i;
  for (const q of QUESTIONS) {
    const { q: text, opts } = questionWording(q, true);
    if (q.friendQ) { assert.doesNotMatch(text, dating); for (const o of opts) assert.doesNotMatch(o, dating); }
  }
  for (const a of ARCHETYPES) { assert.ok(a.friendDesc); assert.doesNotMatch(a.friendDesc, /your match/i); }
});

test('required vibe completion is path-aware even for fully padded and explicitly skipped answers', () => {
  const friend = vibeOrderFor(true);
  const all = vibeOrderFor(false);
  let answers = [];
  for (const i of friend) answers = recordVibeAnswer(answers, i, -1);
  assert.equal(answers.length, all.length); // not sufficient evidence of completion
  assert.deepEqual(missingVibeQuestions(true, friend), []);
  const missing = missingVibeQuestions(false, friend);
  assert.deepEqual(missing.map(i => VIBE_QUESTIONS[i].key), DATING_KEYS);
  assert.deepEqual(missingVibeQuestions(false, [...friend, ...missing]), []);
  assert.deepEqual(vibesFromAnswers(answers, true), {});
  assert.deepEqual(vibesFromAnswers(answers), {});
});

test('switching from Friend to Love or Both keeps shared scores and asks only new questions', () => {
  const friend = vibeOrderFor(true);
  let answers = [];
  friend.forEach((qi, n) => { answers = recordVibeAnswer(answers, qi, n); });
  const shared = vibesFromAnswers(answers, true);
  const missing = missingVibeQuestions(false, friend);
  missing.forEach((qi, n) => { answers = recordVibeAnswer(answers, qi, n === 1 ? -1 : n); });
  const completed = [...friend, ...missing];
  assert.deepEqual(vibesFromAnswers(answers, true), shared);
  assert.deepEqual(vibesFromAnswers(answers), { ...shared, date_freq: 4, comm: 2 });
  // Changing back to Friend and then Love does not re-ask explicit skips.
  assert.deepEqual(missingVibeQuestions(true, completed), []);
  assert.deepEqual(missingVibeQuestions(false, completed), []);
  assert.equal(answers[VIBE_QUESTIONS.findIndex(q => q.key === 'future')], -1);
});

test('final Friend serialization excludes previously answered dating-only keys without changing in-memory answers', () => {
  let answers = [];
  for (const i of vibeOrderFor(false)) answers = recordVibeAnswer(answers, i, i % 4);
  const original = [...answers];
  const forLove = vibesFromAnswers(answers);
  const forFriend = vibesFromAnswers(answers, true);
  assert.deepEqual(Object.keys(forFriend), [...FRIEND_VIBE_KEYS]);
  for (const key of FRIEND_VIBE_KEYS) assert.equal(forFriend[key], forLove[key]);
  for (const key of DATING_KEYS) assert.equal(key in forFriend, false);
  assert.deepEqual(answers, original);
  assert.deepEqual(vibesFromAnswers(answers), forLove);
});
