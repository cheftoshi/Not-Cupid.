'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FRIEND_QUESTIONS } from '@/lib/friend-quiz';
import styles from '../../quiz/quiz.module.css';
import friendStyles from './friend-quiz.module.css';

// Friend quiz, re-skinned to match the Love-line quiz aesthetic (same layout,
// type + chrome from quiz.module.css) with the friend palette: we flip the
// quiz's accent CSS vars to orange on the wrapper so it reads as a sibling.
const ORANGE_VARS: any = {
  '--accent': '#d6392f',
  '--accent-dim': 'rgba(38,22,28,0.12)',
  '--accent-mid': 'rgba(38,22,28,0.4)',
  '--gold': '#d6392f',
  '--gold-dim': 'rgba(210,83,15,0.14)',
  '--ink-muted': 'var(--h-text-dim)',
  '--ink-faint': 'var(--h-text-faint)',
  '--bg-card': 'var(--h-surface)',
  '--bg-subtle': 'var(--h-surface-3)',
  '--bg-dark': '#26161c',
  '--border': 'var(--h-border)',
  '--border-md': 'var(--h-border)',
  '--border-dark': 'var(--h-border)',
  '--green': '#2d7a4f',
};

const GENDERS = [
  { v: 'm', label: 'Men' },
  { v: 'f', label: 'Women' },
  { v: 'lgbtq', label: 'LGBTQ+' },
  { v: 'nb', label: 'Non-binary' },
  { v: 'all', label: 'Everyone' },
];

const QUESTION_COPY: Record<(typeof FRIEND_QUESTIONS)[number]['key'], string> = {
  intent: 'What kind of friends are you looking for?',
  activities: 'What would you like to do together? Pick a few.',
  cadence: 'How often would you like to hang out?',
  group_size: 'What size group feels right?',
  life_stage: 'Where are you in life right now?',
};

function optionLabel(option: string) {
  return option.charAt(0).toUpperCase() + option.slice(1).replace('boston', 'Boston');
}

export default function FriendQuizClient({ destination, resumeLogin }: { destination: string; resumeLogin?: string }) {
  const router = useRouter();
  const total = FRIEND_QUESTIONS.length + 2; // + gender step + age step
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, any>>({ activities: [] });
  const [seeking, setSeeking] = useState<string[]>([]);
  const [isLgbtq, setIsLgbtq] = useState<boolean | null>(null);
  const [ageMin, setAgeMin] = useState('');
  const [ageMax, setAgeMax] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [signInNeeded, setSignInNeeded] = useState(false);

  const onGender = step === FRIEND_QUESTIONS.length;
  const onAge = step === FRIEND_QUESTIONS.length + 1;
  const q = FRIEND_QUESTIONS[step];
  const stepNum = step + 1;
  const dim = onGender ? 'Friend preferences' : onAge ? 'Age range' : 'How you hang';

  function pickSingle(key: string, opt: string) {
    setAnswers((a) => ({ ...a, [key]: opt }));
    setTimeout(() => setStep((s) => s + 1), 160);
  }
  function toggleActivity(opt: string) {
    setAnswers((a) => {
      const cur: string[] = a.activities || [];
      return { ...a, activities: cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt] };
    });
  }
  function toggleGender(v: string) {
    setSeeking((s) => {
      // "all of them" is exclusive with the specific options.
      if (v === 'all') return s.includes('all') ? [] : ['all'];
      return s.includes(v) ? s.filter((x) => x !== v) : [...s.filter((x) => x !== 'all'), v];
    });
  }

  async function submit() {
    setBusy(true); setErr(''); setSignInNeeded(false);
    try {
      const res = await fetch('/api/friend/quiz', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          friend_vibes: answers,
          friend_seeking: seeking,
          is_lgbtq: isLgbtq,
          friend_age_min: ageMin || null,
          friend_age_max: ageMax || null,
        }),
      });
      if (res.status === 401 && resumeLogin) {
        setSignInNeeded(true);
        throw new Error('Your session ended. Sign in again to return to this plan.');
      }
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Something went wrong');
      router.push(destination);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  // ── chapter-style intro card (mirrors the love quiz) ──
  if (!started) {
    return (
      <div className={styles.screen} style={ORANGE_VARS}>
        <div className={styles.introWrap}>
          <div className={styles.introHero}>
            <p className={friendStyles.label}>Friend Line</p>
            <h1 className={styles.introH1}>
              Find your people
            </h1>
            <p className={styles.introLede}>
              Tell us what you like to do and who you’d like to meet.<br />
              <span className={styles.introLedeSub}>{total} quick questions.</span>
            </p>
          </div>
          <button className="btn-primary" onClick={() => setStarted(true)} style={{ width: '100%', justifyContent: 'center' }}>
            Start quiz
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.screen} style={ORANGE_VARS}>
      <div className={styles.quizWrap}>
        <div className={styles.quizTop}>
          <div className={friendStyles.label}>Friend Line</div>
          <div className={styles.qMeta}>
            <span className={styles.qDim}>{dim}</span>
            <span className={styles.qCount}>{stepNum}/{total}</span>
          </div>
        </div>

        <div className={styles.progressBar}>
          <div className={styles.progressFill} style={{ width: `${((step) / total) * 100}%` }} />
        </div>

        {/* ── regular friend question ── */}
        {!onGender && !onAge && q && (
          <>
            <h1 className={styles.qText}>{QUESTION_COPY[q.key]}</h1>
            {q.multi ? (
              <>
                <div className={styles.qOptions}>
                  {q.opts.map((opt, i) => (
                    <button key={opt} type="button"
                      className={`${styles.qOpt} ${(answers.activities || []).includes(opt) ? styles.qOptSelected : ''}`}
                      aria-pressed={(answers.activities || []).includes(opt)} onClick={() => toggleActivity(opt)}>

                      <span className={styles.qKey} aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                      <span className={styles.qOptText}>{optionLabel(opt)}</span>
                    </button>
                  ))}
                </div>
                <div className={styles.qNav}>
                  <button className={styles.qSkip} onClick={() => step > 0 && setStep((s) => s - 1)}>Back</button>
                  <button className="btn-primary" disabled={(answers.activities || []).length === 0}
                    onClick={() => setStep((s) => s + 1)}>Next</button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.qOptions}>
                  {q.opts.map((opt, i) => (
                    <button key={opt} type="button"
                      className={`${styles.qOpt} ${answers[q.key] === opt ? styles.qOptSelected : ''}`}
                      aria-pressed={answers[q.key] === opt} onClick={() => pickSingle(q.key, opt)}>
                      <span className={styles.qKey} aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                      <span className={styles.qOptText}>{optionLabel(opt)}</span>
                    </button>
                  ))}
                </div>
                {step > 0 && (
                  <div className={styles.qNav}>
                    <button className={styles.qSkip} onClick={() => setStep((s) => s - 1)}>Back</button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ── who you're open to + LGBTQ self-ID ── */}
        {onGender && (
          <>
            <h1 className={styles.qText}>Who would you like to meet?</h1>
            <div className={styles.qOptions}>
              {GENDERS.map((g, i) => (
                <button key={g.v} type="button"
                  className={`${styles.qOpt} ${seeking.includes(g.v) ? styles.qOptSelected : ''}`}
                  aria-pressed={seeking.includes(g.v)} onClick={() => toggleGender(g.v)}>
                  <span className={styles.qKey} aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                  <span className={styles.qOptText}>{g.label}</span>
                </button>
              ))}
            </div>
            <p className={friendStyles.hint}>
              Choose any, or leave blank if you’re open to everyone.
            </p>

            <h2 className={friendStyles.subquestion}>Do you identify as LGBTQ+?</h2>
            <p className={friendStyles.hint}>
              Optional. This helps LGBTQ+ people and events find you.
            </p>
            <div className={styles.qOptions}>
              {([[true, 'Yes'], [false, 'No']] as const).map(([v, label], i) => (
                <button key={label} type="button"
                  className={`${styles.qOpt} ${isLgbtq === v ? styles.qOptSelected : ''}`}
                  aria-pressed={isLgbtq === v} onClick={() => setIsLgbtq((cur) => (cur === v ? null : v))}>
                  <span className={styles.qKey} aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                  <span className={styles.qOptText}>{label}</span>
                </button>
              ))}
            </div>
            <div className={styles.qNav}>
              <button className={styles.qSkip} onClick={() => setStep((s) => s - 1)}>Back</button>
              <button className="btn-primary" onClick={() => setStep((s) => s + 1)}>Next</button>
            </div>
          </>
        )}

        {/* ── age range ── */}
        {onAge && (
          <>
            <h1 className={styles.qText}>What age range works for you?</h1>
            <div className={friendStyles.ageRange}>
              <input type="number" inputMode="numeric" min={18} max={100} placeholder="18" aria-label="Minimum age"
                value={ageMin} onChange={(e) => setAgeMin(e.target.value)} className={friendStyles.ageInput} />
              <span style={{ fontFamily: "'Inter', system-ui, sans-serif", color: 'var(--h-text-faint)' }}>to</span>
              <input type="number" inputMode="numeric" min={18} max={100} placeholder="99" aria-label="Maximum age"
                value={ageMax} onChange={(e) => setAgeMax(e.target.value)} className={friendStyles.ageInput} />
            </div>
            <p className={friendStyles.hint}>
              Leave the limits blank if you don’t have a preference.
            </p>
            {signInNeeded && resumeLogin && <a className="btn-ghost" href={resumeLogin}>Sign in again</a>}
            {err && <p style={{ color: 'var(--h-accent-2)', fontSize: '0.82rem', marginBottom: '1rem' }}>{err}</p>}
            <div className={styles.qNav}>
              <button className={styles.qSkip} onClick={() => setStep((s) => s - 1)}>Back</button>
              <button className="btn-primary" disabled={busy} onClick={submit}>
                {busy ? 'Saving…' : 'Find my crew'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
