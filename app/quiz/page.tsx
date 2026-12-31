'use client'

import { useState, useEffect, useCallback, useRef, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { planReturnPath } from '@/lib/plan-discovery'
import { friendPlanFromQuiz, friendPlanCoreQuiz, friendPlanLogin, friendPlanSetup } from '@/lib/friend-plan-resume'
import Nav from '@/components/Nav'
import Wordmark from '@/components/wordmark'
import TypeStoryCard from '@/components/type-story-card'
import { readQuizDraft, quizDraftKey, type QuizDraft } from '@/lib/quiz-draft'
import { suggestEmailCorrection } from '@/lib/email-typos'
import { QUESTIONS, DIMS, DIM_SHORT, VIBE_QUESTIONS, VIBE_HEADS, vibesFromAnswers, vibeLabel, validateZip, computeScores, pickArchetype, ATTACHMENT_QUESTIONS, computeAttachment, VALUES_QUESTIONS, valuesFromAnswers, RAPID_FIRE, rapidFromAnswers, PARTNER_QUESTIONS, partnerFromAnswers, typeSlug, vibeOrderFor, missingVibeQuestions, recordVibeAnswer, questionWording } from '@/lib/quiz-data'
import type { VibeKey } from '@/lib/quiz-data'
import { parseResponse } from '@/lib/fetch-helpers'
import { toast } from '@/components/feedback'
import { readStoredAcquisition } from '@/lib/acquisition'
import { loadQuizProfile } from '@/lib/quiz-profile-loader'
import styles from './quiz.module.css'

type Screen = 'intro' | 'details' | 'verify' | 'save-error' | 'quiz-intro' | 'quiz' | 'vibes-intro' | 'vibes' | 'rapid-intro' | 'rapid' | 'love-preferences' | 'partner-intro' | 'partner' | 'attach-intro' | 'attach' | 'values-intro' | 'values' | 'loading' | 'reveal' | 'result' | 'love-done'

interface FormData {
  name: string; age: string; gender: string; seek: string
  zip: string; email: string; ageMin: string; ageMax: string
}


const INTENT_OPTIONS = [
  {
    value: 'love',
    eyebrow: 'Love Line',
    icon: '',
    title: 'I want to date.',
    body: 'Meet people who are also looking for a romantic connection.',
    next: 'Shared profile, then dating preferences',
  },
  {
    value: 'friends',
    eyebrow: 'Friend Line',
    icon: '',
    title: 'I want more people around me.',
    body: 'Meet friends, join small plans, and find your community.',
    next: 'Shared profile, then friendship interests',
  },
  {
    value: 'both',
    eyebrow: 'Both',
    icon: '',
    title: 'I am open to both.',
    body: 'Explore dating and friendship, with separate preferences for each.',
    next: 'Set up one at a time',
  },
] as const

// Named chapters so the quiz reads like an experience, not a form.
// Two tracks: the CORE quiz (everyone — personality + lifestyle + fun) and the
// LOVE-line deep quiz (only when you board Love — partner + attachment + values).
const CHAPTERS: Record<string, { n: number; total: number; title: string; lede: string; sub: string; eyebrow?: string }> = {
  // ── core track (1–3 of 3)
  who:     { n: 1, total: 3, title: 'Who you are',          lede: 'Answer honestly. There are no right answers.', sub: '12 quick ones.' },
  vibes:   { n: 2, total: 3, title: 'Day to day',           lede: 'How you actually live: your rhythm, energy and pace.',                        sub: '6 quick ones.' },
  rapid:   { n: 3, total: 3, title: 'Rapid fire',           lede: 'Go with your gut and tap fast.',                          sub: '8 this-or-thats.' },
  // ── love-deep track (1–3 of 3)
  partner: { n: 1, total: 3, title: 'What you’re looking for', eyebrow: 'Love Line', lede: 'The kind of partner and relationship you want.', sub: '5 quick ones.' },
  attach:  { n: 2, total: 3, title: 'How you connect',      eyebrow: 'Love Line', lede: 'How you bond says a lot about how a relationship will feel.', sub: '8 quick reads.' },
  values:  { n: 3, total: 3, title: 'What matters',         eyebrow: 'Love Line', lede: 'The things that make or break a match, like kids, faith and ambition.', sub: '7 honest ones.' },
}

function ChapterCard({ k, onStart, onSkip, styles, sub }: { k: string; onStart: () => void; onSkip?: () => void; styles: any; sub?: string }) {
  const c = CHAPTERS[k]
  if (!c) return null
  // Staggered reveal — eyebrow → title → lede → button (inline animation names
  // resolve against the GLOBAL fadeUp keyframes; inline styles bypass module scoping).
  const stag = (delay: number): React.CSSProperties => ({ animation: `fadeUp 0.45s ease ${delay}s both` })
  return (
    <div className={styles.screen}>
      <div className={styles.introWrap}>
        <div className={styles.introHero}>
          <div className={styles.stickerRow} style={stag(0.05)}>
            {c.eyebrow && <span className={styles.sticker}>{c.eyebrow}</span>}
            <span className={styles.stickerGold}>Part {c.n} of {c.total}</span>
          </div>
          <h1 className={styles.introH1} style={stag(0.2)}>
            {k === 'rapid' ? <>Rapid <em>fire.</em></> : <em>{c.title}.</em>}
          </h1>
          <p className={styles.introLede} style={stag(0.38)}>
            {c.lede}<br />
            <span className={styles.introLedeSub}>{sub ?? c.sub}</span>
          </p>
        </div>
        <button className="btn-primary" onClick={onStart} style={{ width: '100%', justifyContent: 'center', ...stag(0.55) }}>
          {k === 'rapid' ? 'Let’s go' : 'Start'}
        </button>
        {onSkip && (
          <button className="btn-ghost" onClick={onSkip} style={{ width: '100%', justifyContent: 'center', marginTop: '.6rem' }}>
            Skip for now
          </button>
        )}
      </div>
    </div>
  )
}

export default function QuizPage() {
  return (
    <Suspense fallback={<div role="status" style={{ padding: '6rem 2rem' }}>Preparing your quiz…</div>}>
      <QuizInner />
    </Suspense>
  )
}

function QuizInner() {
  const searchParams = useSearchParams()
  const isRetake = searchParams.get('retake') === '1'
  const requestedNext = searchParams.get('next')
  const returnTo = planReturnPath(searchParams.get('returnTo'))
  const nextIntent = requestedNext === 'friends' ? 'friends' : requestedNext === 'experiment' ? 'experiment' : null
  const selectedPlan = nextIntent === 'friends' ? friendPlanFromQuiz(searchParams) : null
  const selectedPlanSetup = selectedPlan ? friendPlanSetup(selectedPlan) : null
  const selectedPlanLogin = selectedPlan ? friendPlanLogin(selectedPlan) : null
  const selectedPlanLoveQuiz = selectedPlan ? friendPlanCoreQuiz(selectedPlan, { love: true }) : null
  const selectedPlanRetake = selectedPlan ? friendPlanCoreQuiz(selectedPlan, { retake: true }) : null
  const afterCorePath = selectedPlanSetup || returnTo || (nextIntent === 'friends' ? '/friends/quiz' : nextIntent === 'experiment' ? '/dating-experiment' : '/hub')
  // Love-line deep quiz: /quiz?line=love (logged-in users, after the core quiz).
  const isLoveDeep = searchParams.get('line') === 'love'
  // Invite attribution: /quiz?ref=<code> (from a /join/<code> link). Kept in
  // localStorage so it survives the OTP round-trip, sent with /api/submit.
  const refCode = (() => {
    const fromUrl = (searchParams.get('ref') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)
    if (typeof window !== 'undefined') {
      try {
        if (fromUrl) { localStorage.setItem('nc_ref', fromUrl); return fromUrl }
        return localStorage.getItem('nc_ref') || ''
      } catch { return fromUrl }
    }
    return fromUrl
  })()
  const [screen, setScreen] = useState<Screen>('intro')
  const [profileLoadState, setProfileLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [profileLoadAttempt, setProfileLoadAttempt] = useState(0)
  const [form, setForm] = useState<FormData>({ name:'', age:'', gender:'', seek:'', zip:'', email:'', ageMin:'22', ageMax:'38' })
  // Live pool teaser for the entered ZIP ("214 people in the Boston experiment").
  const [poolPeek, setPoolPeek] = useState<{ city: string; count: number; recent: number } | null>(null)
  // ONE-FLOW ONBOARDING: "what are you here for?" — asked at signup so the core
  // quiz can route STRAIGHT into the right deep quiz (no hub fork mid-flow).
  // State (not a ref) so the result screen re-renders when signup completes.
  // Friend referral links carry their intent in the URL; the "both" handoff also
  // carries its next step in the URL, so the rendered selection never depends on
  // browser-only storage during hydration.
  const [intent, setIntentState] = useState<'' | 'love' | 'friends' | 'both'>(() => {
    if (nextIntent === 'friends' && !isLoveDeep) return 'friends'
    if (nextIntent === 'experiment') return 'love'
    return ''
  })
  const setIntent = (v: '' | 'love' | 'friends' | 'both') => {
    setIntentState(v)
  }
  const [postQuizPath, setPostQuizPath] = useState<string | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [zipStatus, setZipStatus] = useState<'idle'|'valid'|'invalid'|'outofrange'>('idle')
  const [otp, setOtp] = useState(['','','','','',''])
  const [otpError, setOtpError] = useState('')
  const [otpSending, setOtpSending] = useState(false)
  const [otpVerifying, setOtpVerifying] = useState(false)
  const [coreSaveError, setCoreSaveError] = useState(false)
  const [resendTimer, setResendTimer] = useState(0)
  const [autoAdvance, setAutoAdvance] = useState(true)
  const [savedDraft, setSavedDraft] = useState<QuizDraft | null>(null)
  const [draftStatus, setDraftStatus] = useState('')
  const draftKeyRef = useRef('')
  const questionRef = useRef<HTMLParagraphElement>(null)
  const [currentQ, setCurrentQ] = useState(0)
  const [selectedOpt, setSelectedOpt] = useState<number|null>(null)
  const [restoredSelection, setRestoredSelection] = useState(false)
  const [answers, setAnswers] = useState<number[]>([])
  const [currentVibeQ, setCurrentVibeQ] = useState(0)
  const [vibeAnswers, setVibeAnswers] = useState<number[]>([])
  const [vibeCompleted, setVibeCompleted] = useState<number[]>([])
  // A path change after the reveal asks only the newly required questions.
  // Keep this order fixed while answering it, not filtered on every render.
  const [vibeResumeOrder, setVibeResumeOrder] = useState<number[] | null>(null)
  const [vibeSelected, setVibeSelected] = useState<number|null>(null)
  // v2: attachment (Likert 1–5) + values (single-choice)
  const [currentAttachQ, setCurrentAttachQ] = useState(0)
  const [attachAnswers, setAttachAnswers] = useState<number[]>([])
  const [attachSelected, setAttachSelected] = useState<number|null>(null)
  const [currentValuesQ, setCurrentValuesQ] = useState(0)
  const [valuesAnswers, setValuesAnswers] = useState<number[]>([])
  const [valuesSelected, setValuesSelected] = useState<number|null>(null)
  // v2: rapid fire (this-or-that; selected value is 0 or 1, skip = -1)
  const [currentRapidQ, setCurrentRapidQ] = useState(0)
  const [rapidAnswers, setRapidAnswers] = useState<number[]>([])
  const [rapidSelected, setRapidSelected] = useState<number|null>(null)
  // love-deep: partner preferences (single-choice; skip = -1)
  const [currentPartnerQ, setCurrentPartnerQ] = useState(0)
  const [partnerAnswers, setPartnerAnswers] = useState<(number | number[])[]>([])
  const [partnerSelected, setPartnerSelected] = useState<number|null>(null)
  const [partnerMulti, setPartnerMulti] = useState<number[]>([]) // multi-select picks for the current Q
  const [loveSaveError, setLoveSaveError] = useState('')
  const [loveSaveBusy, setLoveSaveBusy] = useState(false)
  const [archetype, setArchetype] = useState<ReturnType<typeof pickArchetype>|null>(null)
  const [scores, setScores] = useState<Record<string,number>>({})
  const [barsVisible, setBarsVisible] = useState(false)
  const [shake, setShake] = useState(false)
  const userIdRef = useRef<string>('')

  // All quiz entry paths share one bounded, cancellable profile check. A
  // failed connection must not masquerade as logout or restart signup.
  useEffect(() => {
    const controller = new AbortController()
    setProfileLoadState('loading')
    void (async () => {
      try {
        const result = await loadQuizProfile({ signal: controller.signal })
        if (controller.signal.aborted || result.status === 'cancelled') return
        if (result.status === 'error') {
          setProfileLoadState('error')
          return
        }
        if (result.status === 'signed-out') {
          if (isLoveDeep || isRetake) {
            const destination = isLoveDeep ? '/quiz?line=love' : '/quiz?retake=1'
            window.location.replace(selectedPlanLogin || '/login?next=' + encodeURIComponent(destination))
          } else {
            setProfileLoadState('ready')
          }
          return
        }
        if (result.status !== 'ready') return
        const user = result.user
        if (isLoveDeep) {
          if (!user.archetype) {
            window.location.replace(selectedPlanRetake || '/quiz?retake=1')
            return
          }
          const seeking = user.seeking || ''
          const ageMin = Number(user.age_min) || 18
          const ageMax = Number(user.age_max) || 99
          setForm((f) => ({
            ...f, name: user.name || '', email: user.email || '',
            seek: seeking, ageMin: String(ageMin), ageMax: String(ageMax),
          }))
          const needsLovePreferences = !seeking || ageMin < 18 || ageMax <= ageMin ||
            (seeking === 'b' && ageMin === 18 && ageMax === 99)
          setScreen(needsLovePreferences ? 'love-preferences' : 'partner-intro')
        } else if (isRetake) {
          setForm((f) => ({
            ...f,
            name: user.name || '', age: String(user.age || ''),
            gender: user.gender || '', seek: user.seeking || '',
            zip: user.zip || '', email: user.email || '',
            ageMin: String(user.age_min || 22), ageMax: String(user.age_max || 38),
          }))
          setScreen('quiz')
        } else {
          // Existing accounts resume their baseline without re-verifying email.
          const params = new URLSearchParams(searchParams.toString())
          params.set('retake', '1')
          window.location.replace('/quiz?' + params.toString())
          return
        }
        setProfileLoadState('ready')
      } catch {
        if (!controller.signal.aborted) setProfileLoadState('error')
      }
    })()
    return () => controller.abort()
  }, [isRetake, isLoveDeep, profileLoadAttempt, searchParams, selectedPlanLogin, selectedPlanRetake])

  // Only offer a draft after the existing profile/OTP gates reach the core quiz.
  useEffect(() => {
    if (screen !== 'quiz' || !form.email || profileLoadState !== 'ready') return;
    let cancelled = false;
    void quizDraftKey(form.email).then(key => {
      if (cancelled) return;
      draftKeyRef.current = key;
      try {
        const raw = localStorage.getItem(key);
        const draft = readQuizDraft(raw);
        if (raw && !draft) localStorage.removeItem(key);
        setSavedDraft(draft);
      } catch { setDraftStatus('Device storage is unavailable. Keep this tab open to retain your answers.'); }
    }).catch(() => { if (!cancelled) setDraftStatus('Device saving is unavailable in this browser.'); });
    return () => { cancelled = true; };
  }, [screen, form.email, profileLoadState]);

  function saveCoreDraft() {
    try {
      if (!draftKeyRef.current) throw new Error('No draft identity');
      localStorage.setItem(draftKeyRef.current, JSON.stringify({ version: 1, savedAt: Date.now(), answers, currentQ, selectedOpt }));
      setDraftStatus('Core answers saved on this device for 24 hours. Sign in or verify the same email to resume. Later quiz sections are not saved here.');
    } catch { setDraftStatus('Could not save on this device. Keep this tab open to retain your answers.'); }
  }
  function clearCoreDraft() {
    try { if (draftKeyRef.current) localStorage.removeItem(draftKeyRef.current); } catch { /* storage may be unavailable */ }
    setSavedDraft(null);
  }

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)
  const friendOnly = intent === 'friends'
  // A Friend-only path asks only shared Day to day questions. Completion is
  // separate from the score slots: -1 is also used for explicit optional skips.
  const missingVibes = missingVibeQuestions(friendOnly, vibeCompleted)
  const vibeOrder = vibeResumeOrder ?? vibeOrderFor(friendOnly)
  const vibeQ = VIBE_QUESTIONS[vibeOrder[currentVibeQ] ?? -1]
  const loveDeepPreferenceValid = ['m', 'f', 'b'].includes(form.seek) &&
    parseInt(form.ageMin) >= 18 && parseInt(form.ageMax) > parseInt(form.ageMin) && parseInt(form.ageMax) <= 99
  const lovePreferenceValid = friendOnly || (form.seek && parseInt(form.ageMin) >= 18 && parseInt(form.ageMax) > parseInt(form.ageMin))
  const formValid = form.name.trim() && parseInt(form.age) >= 18 && form.gender && lovePreferenceValid &&
    emailValid && zipStatus === 'valid'
  const otpComplete = otp.every(d => d !== '')
  const otherCoreAnswersComplete = !!archetype &&
    answers.length === QUESTIONS.length &&
    rapidAnswers.length === RAPID_FIRE.length
  const coreAnswersComplete = otherCoreAnswersComplete && missingVibes.length === 0

  function continueFromIntent() {
    if (!intent) return
    // Quiz first: keep the completed shared answers when changing paths from
    // Account details. Ask any missing Day to day prompts before returning.
    if (otherCoreAnswersComplete) {
      if (missingVibes.length > 0) {
        setVibeResumeOrder(missingVibes)
        setCurrentVibeQ(0)
        setVibeSelected(null)
        setScreen('vibes-intro')
      } else {
        setScreen('details')
      }
    } else {
      setScreen('quiz-intro')
    }
  }

  function handleZip(z: string) {
    setForm(f => ({...f, zip: z}))
    if (z.length < 5) { setZipStatus('idle'); setPoolPeek(null); return }
    const result = validateZip(z)
    setZipStatus(result === 'incomplete' ? 'idle' : result as any)
    // The "who's waiting" teaser — show the pool is real the moment the ZIP is in.
    if (result === 'valid') {
      fetch(`/api/pool-preview?zip=${z}`)
        .then((r) => r.json())
        .then((d) => { if (d?.ok) setPoolPeek(d) })
        .catch(() => {})
    } else setPoolPeek(null)
  }

  async function sendOtp() {
    setOtpSending(true)
    setOtpError('')
    try {
      const response = await fetch('/api/send-otp', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ email: form.email })
      })
      const data = await parseResponse<{ error?: string }>(response)
      if (!response.ok) {
        setOtpError(data.error || 'Could not send the code. Try again.')
        return
      }
      setScreen('verify')
      setResendTimer(60)
    } catch { setOtpError('Could not send the code. Try again.') }
    finally { setOtpSending(false) }
  }

  useEffect(() => {
    if (resendTimer <= 0) return
    const t = setTimeout(() => setResendTimer(r => r - 1), 1000)
    return () => clearTimeout(t)
  }, [resendTimer])

  function handleOtpInput(val: string, idx: number) {
    if (!/^\d*$/.test(val)) return
    const next = [...otp]
    next[idx] = val.slice(-1)
    setOtp(next)
    setOtpError('')
    if (val && idx < 5) document.getElementById(`otp-${idx+1}`)?.focus()
  }

  function handleOtpKey(e: React.KeyboardEvent, idx: number) {
    if (e.key === 'Backspace' && !otp[idx] && idx > 0) {
      document.getElementById(`otp-${idx-1}`)?.focus()
    }
  }

  async function verifyOtp() {
    setOtpVerifying(true)
    setOtpError('')
    try {
      const res = await fetch('/api/verify-otp', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ email: form.email, code: otp.join('') })
      })
      const data = await parseResponse<any>(res)
      if (data.success) {
        // Brand-new email → continue the signup quiz here.
        // Existing account → honor the server's redirect (either /hub if
        // they finished the quiz before, or /quiz?retake=1 if they didn't).
        // This avoids re-running the quiz and hitting a duplicate-email
        // 409 at /api/submit.
        if (data.needsQuiz) {
          if (archetype && coreAnswersComplete) {
            setCoreSaveError(false)
            setScreen('loading')
            void submitCore(scores, archetype, vibeAnswers, rapidAnswers)
          } else {
            setScreen('quiz-intro')
          }
        } else {
          window.location.href = data.redirect || '/hub'
        }
      } else {
        setOtpError(data.error === 'Code expired' ? 'Code expired. Request a new one.' : 'Wrong code. Try again.')
        setShake(true)
        setTimeout(() => setShake(false), 600)
        setOtp(['','','','','',''])
        document.getElementById('otp-0')?.focus()
      }
    } catch { setOtpError('Something went wrong.') }
    finally { setOtpVerifying(false) }
  }

  // CORE submit — personality + lifestyle + rapid. Lands on /hub (the line
  // chooser). Attachment/values are NOT here; they're the love-deep quiz.
  const submitCore = useCallback(async (finalScores: Record<string, number>, arch: ReturnType<typeof pickArchetype>, vibeAns: number[], rapidAns: number[]) => {
    try {
      // Rapid-fire ⚡ lives under vibes.rapid (light this-or-that signal).
      const vibes = { ...vibesFromAnswers(vibeAns, intent === 'friends'), rapid: rapidFromAnswers(rapidAns) }
      const scorePayload = {
        score_honesty: finalScores['Honesty-Humility'] ?? 0,
        score_emotionality: finalScores['Emotionality'] ?? 0,
        score_extraversion: finalScores['Extraversion'] ?? 0,
        score_agreeableness: finalScores['Agreeableness'] ?? 0,
        score_conscientiousness: finalScores['Conscientiousness'] ?? 0,
        score_openness: finalScores['Openness'] ?? 0,
        archetype: arch.name,
        vibes,
      }

      // Retake path: existing logged-in user → UPDATE row, don't re-insert.
      // Land on /hub (the line chooser), NOT the love dashboard — finishing the
      // CORE quiz means "pick a line," and this path also catches users who
      // signed up before the quiz existed (verify-otp routes them here).
      if (isRetake) {
        const res = await fetch('/api/quiz/update', {
          method: 'POST', headers: {'Content-Type':'application/json'},
          body: JSON.stringify(scorePayload),
        })
        if (res.ok) {
          window.location.href = afterCorePath
          return
        }
        if (res.status === 401 && selectedPlanLogin) {
          window.location.href = selectedPlanLogin
          return
        }
        // IMPORTANT: do NOT fall through to /api/submit — their email already
        // has an account, so submit 409s → login → verify-otp sees no archetype
        // → back to retake → loop ("it keeps telling me to retake the quiz").
        // Keep the answers in memory and offer a real retry. Never make a
        // failed save look like a successful result.
        console.error('Retake save failed', res.status)
        setCoreSaveError(true)
        setScreen('save-error')
        return
      }

      const res = await fetch('/api/submit', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({
          name: form.name, age: form.age, gender: form.gender,
          zip: form.zip, email: form.email,
          // Friend-only signup keeps neutral defaults for the legacy required
          // Love columns, even if they previously entered dating preferences.
          ...(intent === 'friends'
            ? { seeking: 'b', age_min: 18, age_max: 99 }
            : { seeking: form.seek, age_min: parseInt(form.ageMin), age_max: parseInt(form.ageMax) }),
          ...(refCode ? { ref: refCode } : {}),
          acquisition: readStoredAcquisition(),
          ...scorePayload,
        })
      })
      const data = await parseResponse<any>(res)
      if (res.status === 409) {
        // Email already has an account — send them to log in (they own the email,
        // so they can OTP in). We never expose user ids to the browser.
        window.location.href = selectedPlanLogin || '/login?next=' + encodeURIComponent(afterCorePath)
        return
      }
      if (!res.ok || !data.userId) throw new Error(data.error || 'Could not save your profile')
      if (data.userId) {
        if (data.sessionCreated === false) {
          window.location.href = selectedPlanLogin || '/login?next=' + encodeURIComponent(afterCorePath)
          return
        }
        userIdRef.current = data.userId
        // Session exists server-side. Do NOT redirect — let the loading screen
        // finish into the RESULT screen (the archetype reveal is the quiz's
        // payoff + share moment). The result's continue button routes by the
        // intent they picked at signup: straight into the right deep quiz, no
        // hub fork mid-flow.
        setPostQuizPath(
          (selectedPlanSetup && intent === 'friends' ? selectedPlanSetup : null) ||
          (selectedPlanLoveQuiz && intent === 'both' ? selectedPlanLoveQuiz : null) ||
          (!selectedPlanSetup ? returnTo : null) || (nextIntent === 'experiment' ? '/quiz?line=love&next=experiment'
          : intent === 'friends' ? '/friends/quiz'
          : intent === 'both' ? '/quiz?line=love&next=friends'
          : intent === 'love' ? '/quiz?line=love'
          : afterCorePath)
        )
        setScreen('result')
        setBarsVisible(true)
      }
    } catch (err) {
      console.error('Failed to submit:', err)
      setCoreSaveError(true)
      setOtp(['','','','','',''])
      setOtpError('')
      setScreen('save-error')
    }
  }, [form, isRetake, afterCorePath, intent, nextIntent, returnTo, selectedPlanSetup, selectedPlanLogin, selectedPlanLoveQuiz])

  // LOVE-DEEP submit — partner prefs + attachment + values. Enriches the love
  // profile (best-effort) and lands on the love dashboard.
  const submitLoveDeep = useCallback(async (attachAns: number[], valuesAns: number[], partnerAns: (number | number[])[]) => {
    userIdRef.current = 'done' // prevent the loading screen's result fallback
    setLoveSaveBusy(true)
    try {
      const attach = computeAttachment(attachAns)
      const { relationship_style, partner } = partnerFromAnswers(partnerAns)
      const values_profile = { ...valuesFromAnswers(valuesAns), partner }
      const response = await fetch('/api/quiz/love-deep', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attach_anxiety: attach.anxiety,
          attach_avoidance: attach.avoidance,
          attach_style: attach.style,
          values_profile,
          relationship_style,
          seeking: form.seek,
          age_min: parseInt(form.ageMin),
          age_max: parseInt(form.ageMax),
        }),
      })
      if (!response.ok) {
        const data = await parseResponse<{ error?: string }>(response)
        throw new Error(data.error || 'Could not save your Love setup')
      }
      setLoveSaveError('')
    } catch (err) {
      console.error('Love-deep submit failed:', err)
      setLoveSaveError('Your answers are still here. We just need to try saving them again.')
    } finally {
      // A finish MOMENT, not an abrupt bounce — the core quiz gets a result
      // reveal; the love-deep deserves its own beat before the dashboard.
      setScreen('love-done')
      setLoveSaveBusy(false)
    }
  }, [form.seek, form.ageMin, form.ageMax])

  const advance = useCallback((ans: number) => {
    const newAnswers = [...answers]
    newAnswers[currentQ] = ans
    setAnswers(newAnswers)
    const followingAnswer = newAnswers[currentQ + 1]
    setSelectedOpt(followingAnswer >= 0 ? followingAnswer : null)
    setRestoredSelection(followingAnswer !== undefined)
    if (currentQ + 1 >= QUESTIONS.length) {
      clearCoreDraft()
      // HEXACO is done — move to the vibes mini-quiz.
      const finalScores = computeScores(newAnswers)
      const arch = pickArchetype(finalScores, newAnswers)
      setScores(finalScores)
      setArchetype(arch)
      setScreen('vibes-intro')
    } else { setCurrentQ(q => q + 1) }
  }, [answers, currentQ])

  useEffect(() => {
    if (screen !== 'quiz' || !autoAdvance || restoredSelection || selectedOpt === null) return;
    const timer = window.setTimeout(() => advance(selectedOpt), 350);
    return () => window.clearTimeout(timer);
  }, [screen, autoAdvance, restoredSelection, selectedOpt, advance]);

  useEffect(() => {
    if (screen === 'quiz') questionRef.current?.focus({ preventScroll: true });
  }, [currentQ, screen]);

  function chooseCoreOption(index: number) { setRestoredSelection(false); setSelectedOpt(index) }

  function nextQ() { if (selectedOpt !== null) advance(selectedOpt) }
  function skipQ() { advance(-1) }

  const advanceVibe = useCallback((ans: number) => {
    const asked = vibeOrder[currentVibeQ]
    const newAnswers = recordVibeAnswer(vibeAnswers, asked, ans)
    setVibeAnswers(newAnswers)
    setVibeCompleted(completed => completed.includes(asked) ? completed : [...completed, asked])
    setVibeSelected(null)
    if (currentVibeQ + 1 >= vibeOrder.length) {
      if (vibeResumeOrder !== null) {
        setVibeResumeOrder(null)
        setScreen('details')
      } else {
        setScreen('rapid-intro') // core chapter 3: rapid fire
      }
    } else { setCurrentVibeQ(q => q + 1) }
  }, [vibeAnswers, currentVibeQ, vibeOrder, vibeResumeOrder])

  function nextVibe() { if (vibeSelected !== null) advanceVibe(vibeSelected) }
  function skipVibe() { advanceVibe(-1) }

  // love-deep: partner preferences. Single Qs store an index; `multi` Qs store
  // an array of indices (skip = -1 / []).
  const advancePartner = useCallback((ans: number | number[]) => {
    const newAnswers = [...partnerAnswers, ans]
    setPartnerAnswers(newAnswers)
    setPartnerSelected(null)
    setPartnerMulti([])
    if (currentPartnerQ + 1 >= PARTNER_QUESTIONS.length) {
      setScreen('attach-intro') // love chapter 2: how you connect
    } else { setCurrentPartnerQ(q => q + 1) }
  }, [partnerAnswers, currentPartnerQ])
  function togglePartnerMulti(i: number) {
    setPartnerMulti(cur => cur.includes(i) ? cur.filter(x => x !== i) : [...cur, i])
  }
  function nextPartner() {
    const q = PARTNER_QUESTIONS[currentPartnerQ]
    if (q?.multi) { if (partnerMulti.length > 0) advancePartner([...partnerMulti].sort((a, b) => a - b)) }
    else if (partnerSelected !== null) advancePartner(partnerSelected)
  }
  function skipPartner() { advancePartner(PARTNER_QUESTIONS[currentPartnerQ]?.multi ? [] : -1) }

  // v2: attachment (Likert 1–5; selected value is the 1–5 rating, skip = -1)
  const advanceAttach = useCallback((ans: number) => {
    const newAnswers = [...attachAnswers, ans]
    setAttachAnswers(newAnswers)
    setAttachSelected(null)
    if (currentAttachQ + 1 >= ATTACHMENT_QUESTIONS.length) {
      setScreen('values-intro') // love chapter 3: what matters
    } else { setCurrentAttachQ(q => q + 1) }
  }, [attachAnswers, currentAttachQ])
  function nextAttach() { if (attachSelected !== null) advanceAttach(attachSelected) }
  function skipAttach() { advanceAttach(-1) }

  // love-deep: values (single-choice index) — last love chapter → submit love-deep.
  const advanceValues = useCallback((ans: number) => {
    const newAnswers = [...valuesAnswers, ans]
    setValuesAnswers(newAnswers)
    setValuesSelected(null)
    if (currentValuesQ + 1 >= VALUES_QUESTIONS.length) {
      setScreen('loading')
      submitLoveDeep(attachAnswers, newAnswers, partnerAnswers)
    } else { setCurrentValuesQ(q => q + 1) }
  }, [valuesAnswers, currentValuesQ, submitLoveDeep, attachAnswers, partnerAnswers])
  function nextValues() { if (valuesSelected !== null) advanceValues(valuesSelected) }
  function skipValues() { advanceValues(-1) }

  // core: rapid fire (this-or-that; 0/1, skip = -1) — last core chapter → submit core.
  const advanceRapid = useCallback((ans: number) => {
    const newAnswers = [...rapidAnswers, ans]
    setRapidAnswers(newAnswers)
    setRapidSelected(null)
    if (currentRapidQ + 1 >= RAPID_FIRE.length) {
      if (!isRetake) {
        // New signup: no account yet. Show the type, then ask for details and
        // email to save it. verifyOtp submits these answers.
        setScreen('reveal')
        return
      }
      setScreen('loading')
      submitCore(scores, archetype!, vibeAnswers, newAnswers)
    } else { setCurrentRapidQ(q => q + 1) }
  }, [rapidAnswers, currentRapidQ, submitCore, scores, archetype, vibeAnswers, isRetake])
  function skipRapid() { advanceRapid(-1) }

  useEffect(() => {
    if (screen !== 'quiz') return
    function onKey(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof HTMLElement) {
        if (e.target.closest('input, select, textarea, a, [contenteditable=true]')) return;
        const button = e.target.closest('button');
        if (button && !button.hasAttribute('data-core-answer')) return;
      }
      const map: Record<string, number> = {a:0,b:1,c:2,d:3}
      if (map[e.key.toLowerCase()] !== undefined) { e.preventDefault(); chooseCoreOption(map[e.key.toLowerCase()]) }
      if (e.key === 'Enter' && selectedOpt !== null) { e.preventDefault(); nextQ() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, selectedOpt, nextQ])

  useEffect(() => {
    if (screen !== 'vibes') return
    function onKey(e: KeyboardEvent) {
      const map: Record<string, number> = {a:0,b:1,c:2,d:3}
      if (map[e.key.toLowerCase()] !== undefined) setVibeSelected(map[e.key.toLowerCase()])
      if (e.key === 'Enter' && vibeSelected !== null) nextVibe()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, vibeSelected, nextVibe])

  const q = QUESTIONS[currentQ]
  const qWording = q ? questionWording(q, friendOnly) : null
  const progress = (currentQ / QUESTIONS.length) * 100
  const MAX_SCORE = 8 // HEXACO trimmed to 2 questions/dim × 4 pts

  if (profileLoadState !== 'ready') {
    return (
      <>
        <Nav /><main>
        <div className={styles.screen}>
          <div className={styles.introWrap}>
            {profileLoadState === 'loading' ? (
              <div aria-busy="true">
                <p role="status" className={styles.introLede}>Loading your quiz…</p>
                <h1 className={styles.introH1}>A little more about you.</h1>
                <p className={styles.introLede}>One question at a time. We’re checking your session so you start in the right place.</p>
                <div className={styles.quizSkeleton} aria-hidden="true"><span /><span /><span /></div>
              </div>
            ) : (
              <>
                <div role="alert">
                  <h1 className={styles.introH1}>Couldn&apos;t load your profile.</h1>
                  <p className={styles.introLede}>Check your connection and try again. Your saved profile hasn&apos;t changed.</p>
                </div>
                <button className="btn-primary" onClick={() => {
                  setProfileLoadState('loading')
                  setProfileLoadAttempt((attempt) => attempt + 1)
                }}>Retry loading quiz</button>
                <a className="btn-ghost" href="/hub">Back to Home</a>
              </>
            )}
          </div>
        </div>
      </main></>
    )
  }

  return (
    <>
      <Nav /><main>

      {screen === 'intro' && (
        <div className={styles.screen}>
          <div className={styles.intentWrap}>
            <div className={styles.introHero}>
              <h1 className={styles.introH1}>
                What are you<br />here to <em>find?</em>
              </h1>
              <p className={styles.introLede}>
                What kind of connection would you like?
                <span className={styles.introLedeSub}>Your choice guides your setup. You can add another path later.</span>
              </p>
            </div>

            <div className={styles.intentGrid} role="radiogroup" aria-label="Choose what you want from NotCupid">
              {INTENT_OPTIONS.map((option) => {
                const selected = intent === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`${styles.intentCard} ${selected ? styles.intentCardSelected : ''}`}
                    onClick={() => setIntent(option.value)}
                  >
                                        <span className={styles.intentCopy}>
                      <span className={styles.intentEyebrow}>{option.eyebrow}</span>
                      <strong>{option.title}</strong>
                      <span>{option.body}</span>
                      <em>{option.next}</em>
                    </span>
                    <span className={styles.intentCheck} aria-hidden="true" />
                  </button>
                )
              })}
            </div>

            <button className="btn-primary" onClick={continueFromIntent} disabled={!intent}
              style={{width:'100%',justifyContent:'center',marginTop:'1rem'}}>
              Continue with {intent === 'friends' ? 'Friend Line' : intent === 'love' ? 'Love Line' : intent === 'both' ? 'both' : 'your choice'}
            </button>
            <p className={styles.formNote}>About 4 minutes for your shared profile. You can pause after that.</p>
          </div>
        </div>
      )}

      {screen === 'details' && (
        <div className={styles.screen}>
          <div className={styles.introWrap}>
            <div className={styles.detailsHeader}>
              <div className={styles.stickerRow}>
                <span className={styles.stickerGold}>Account details</span>
                <span className={styles.pathPill}>{intent === 'friends' ? 'Friend Line' : intent === 'love' ? 'Love Line' : 'Friend and Love Line'}</span>
              </div>
              <h1 className={styles.detailsTitle}>About you</h1>
              <p className={styles.detailsLede}>
                {coreAnswersComplete ? 'Verify your email to save your type and profile.' : 'Next: verify your email, then answer your profile questions.'}
                {friendOnly
                  ? ' Dating preferences stay out of your Friend-first signup.'
                  : ' Love preferences help us avoid showing you people outside your range.'}
              </p>
              <button type="button" className={styles.changePath} onClick={() => setScreen('intro')}>Change my path</button>
            </div>

            <div className={styles.formBlock}>
              <div className={styles.fieldGrid}>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="setup-field-1">First name</label>
                  <input id="setup-field-1" className={styles.input} placeholder="Your name" value={form.name}
                    onChange={e => setForm(f=>({...f,name:e.target.value}))} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="setup-field-2">Age</label>
                  <input id="setup-field-2" className={styles.input} type="number" placeholder="27" min={18} max={99}
                    value={form.age} onChange={e => setForm(f=>({...f,age:e.target.value}))} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="setup-field-3">How do you describe yourself?</label>
                  <select id="setup-field-3" className={styles.input} value={form.gender}
                    onChange={e => setForm(f=>({...f,gender:e.target.value}))}>
                    <option value="">—</option>
                    <option value="m">Man</option>
                    <option value="f">Woman</option>
                    <option value="nb">Non-binary</option>
                    <option value="o">Another identity</option>
                  </select>
                </div>

                {!friendOnly && (
                  <>
                    <div className={styles.field}>
                      <label className={styles.label} htmlFor="setup-field-4">Who should Love Line show you?</label>
                      <select id="setup-field-4" className={styles.input} value={form.seek}
                        onChange={e => setForm(f=>({...f,seek:e.target.value}))}>
                        <option value="">—</option>
                        <option value="f">Women</option>
                        <option value="m">Men</option>
                        <option value="b">Everyone</option>
                      </select>
                    </div>

                    <div className={`${styles.field} ${styles.fieldFull}`}>
                      <label className={styles.label}>Love match age range</label>
                      <div className={styles.ageRangeWrap}>
                        <input className={styles.input} type="number" placeholder="22" min={18} max={99}
                          aria-label="Minimum match age" value={form.ageMin} onChange={e => setForm(f=>({...f,ageMin:e.target.value}))} style={{flex:1}} />
                        <span className={styles.ageSep}>—</span>
                        <input className={styles.input} type="number" placeholder="35" min={18} max={99}
                          aria-label="Maximum match age" value={form.ageMax} onChange={e => setForm(f=>({...f,ageMax:e.target.value}))} style={{flex:1}} />
                      </div>
                    </div>
                  </>
                )}

                {friendOnly && (
                  <div className={`${styles.friendFirstNote} ${styles.fieldFull}`}>

                    <span>Choose your friendship preferences after your profile.</span>
                  </div>
                )}

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <label className={styles.label} htmlFor="setup-zip">ZIP code</label>
                  <div className={styles.zipWrap}>
                    <input id="setup-zip" className={styles.input} placeholder="02116" maxLength={5}
                      value={form.zip} onChange={e => handleZip(e.target.value)} />
                    {zipStatus === 'valid' && <span className={styles.zipOk}>You’re in</span>}
                    {zipStatus === 'outofrange' && <span className={styles.zipBad}>Outside our area. <a href="/out-of-range" style={{color:'var(--lav)'}}>Join the waitlist</a></span>}
                    {zipStatus === 'invalid' && <span className={styles.zipBad}>Not in our area yet</span>}
                  </div>
                  {poolPeek && poolPeek.count > 0 && zipStatus === 'valid' && (
                    <div style={{ marginTop: '0.5rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem', background: 'rgba(240,82,75,0.08)', border: '1px solid rgba(240,82,75,0.25)', borderRadius: 999, padding: '0.4rem 0.9rem', fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.8125rem', letterSpacing: '0.04em', color: 'var(--h-accent)' }}>
                      {poolPeek.count.toLocaleString()} {poolPeek.count === 1 ? 'person is' : 'people are'} in the {poolPeek.city} experiment{poolPeek.recent > 0 ? ` · ${poolPeek.recent} joined this month` : ''}
                    </div>
                  )}
                </div>

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <label className={styles.label} htmlFor="setup-field-5">Email</label>
                  <input id="setup-field-5" className={styles.input} type="email" placeholder="you@email.com"
                    value={form.email} onChange={e => setForm(f=>({...f,email:e.target.value}))} />
                  {form.email && !emailValid && (
                    <span className={styles.fieldError}>That doesn’t look like an email</span>
                  )}
                  {form.email.includes('@') && (() => {
                    const suggestion = suggestEmailCorrection(form.email)
                    if (!suggestion) return null
                    return (
                      <div style={{fontFamily:"'Inter', system-ui, sans-serif",fontSize: '0.8125rem',letterSpacing:'.06em',color:'var(--h-accent)',marginTop:'.35rem'}}>
                        did you mean{' '}
                        <button
                          type="button"
                          onClick={() => setForm(f => ({ ...f, email: suggestion }))}
                          style={{background:'rgba(240,82,75,0.15)',border:'1px solid rgba(240,82,75,0.4)',color:'var(--h-accent)',padding:'.15rem .5rem',borderRadius:'4px',fontFamily:'inherit',fontSize:'inherit',cursor:'pointer'}}
                        >
                          {suggestion}
                        </button>
                        {' '}?
                      </div>
                    )
                  })()}
                </div>
              </div>

              <label style={{display:'flex',alignItems:'flex-start',gap:'0.55rem',margin:'0.9rem 0 0.2rem',cursor:'pointer',textAlign:'left'}}>
                <input type="checkbox" checked={agreed} onChange={e=>setAgreed(e.target.checked)}
                  style={{width:17,height:17,marginTop:'0.15rem',flexShrink:0,accentColor:'var(--h-accent)'}} />
                <span style={{fontFamily:"'Inter', system-ui, sans-serif",fontSize: '0.8125rem',letterSpacing:'0.03em',lineHeight:1.5,color:'var(--h-text-dim)'}}>
                  I&apos;m 18 or older and I agree to NotCupid&apos;s{' '}
                  <a href="/terms" target="_blank" style={{color:'var(--h-accent)'}}>Terms</a>,{' '}
                  <a href="/privacy" target="_blank" style={{color:'var(--h-accent)'}}>Privacy Policy</a> &amp;{' '}
                  <a href="/safety" target="_blank" style={{color:'var(--h-accent)'}}>community guidelines</a>.
                </span>
              </label>
              {otpError && <p className={styles.otpError} role="alert">{otpError}</p>}
              <button className="btn-primary" onClick={sendOtp}
                disabled={!formValid || !agreed || otpSending}
                style={{width:'100%',justifyContent:'center',marginTop:'0.5rem'}}>
                {otpSending ? 'Sending code…' : 'Verify my email'}
              </button>
              <p className={styles.formNote}>We’ll send a 6-digit code. No password needed.</p>
            </div>
          </div>
        </div>
      )}

      {screen === 'verify' && (
        <div className={styles.screen}>
          <div className={styles.verifyWrap}>
            <div className={styles.verifyTop}>
                            <h2 className={styles.verifyH2}>Check your inbox.</h2>
              <p className={styles.verifySub}>
                We sent a 6-digit code to<br />
                <strong>{form.email}</strong>
              </p>
              <p className={styles.verifyNote}>Check spam if it hasn’t arrived in a minute.</p>
            </div>

            <div className={`${styles.otpRow} ${shake ? styles.shake : ''}`}>
              {otp.map((digit, i) => (
                <input
                  key={i}
                  id={`otp-${i}`}
                  className={`${styles.otpBox} ${otpError ? styles.otpBoxError : ''}`}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  aria-label={`Verification code digit ${i + 1}`}
                  onChange={e => handleOtpInput(e.target.value, i)}
                  onKeyDown={e => handleOtpKey(e, i)}
                  autoFocus={i === 0}
                />
              ))}
            </div>

            {otpError && <p className={styles.otpError}>{otpError}</p>}

            <button className="btn-primary" onClick={verifyOtp}
              disabled={!otpComplete || otpVerifying}
              style={{width:'100%',justifyContent:'center'}}>
              {otpVerifying ? 'Checking…' : 'Confirm code'}
            </button>

            <div className={styles.resendRow}>
              {resendTimer > 0
                ? <span className={styles.resendTimer}>Resend in {resendTimer}s</span>
                : <button className={styles.resendBtn} onClick={() => { sendOtp(); setOtp(['','','','','','']) }}>
                    Resend code
                  </button>
              }
              <span className={styles.resendDot}>·</span>
              <button className={styles.resendBtn} onClick={() => setScreen('details')}>
                Wrong email?
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === 'save-error' && (
        <div className={styles.screen}>
          <div className={styles.verifyWrap}>
            <div className={styles.verifyTop}>
                            <h2 className={styles.verifyH2}>Your answers are safe.</h2>
              <p className={styles.verifySub}>
                {isRetake
                  ? 'We couldn’t update your baseline. Try saving again without redoing the quiz.'
                  : 'We couldn’t save your baseline. Request a fresh code and we’ll retry without making you redo the quiz.'}
              </p>
            </div>
            {otpError && <p className={styles.otpError} role="alert">{otpError}</p>}
            {isRetake ? (
              <button className="btn-primary" disabled={!archetype}
                onClick={() => {
                  if (!archetype) return
                  setCoreSaveError(false)
                  void submitCore(scores, archetype, vibeAnswers, rapidAnswers)
                }}
                style={{width:'100%',justifyContent:'center'}}>
                Try saving again
              </button>
            ) : (
              <button className="btn-primary" onClick={sendOtp} disabled={otpSending}
                style={{width:'100%',justifyContent:'center'}}>
                {otpSending ? 'Sending code…' : 'Send a new code'}
              </button>
            )}
          </div>
        </div>
      )}

      {screen === 'love-preferences' && (
        <div className={styles.screen}>
          <div className={styles.introWrap}>
            <div className={styles.detailsHeader}>
              <div className={styles.stickerRow}>
                <span className={styles.sticker}>Love Line</span>
                <span className={styles.stickerGold}>Before matching</span>
              </div>
              <h1 className={styles.detailsTitle}>Who should we<br /><em>look for?</em></h1>
              <p className={styles.detailsLede}>Your Friend setup never needed dating preferences. Love Line does, so let’s set them now.</p>
            </div>
            <div className={styles.formBlock}>
              <div className={styles.fieldGrid}>
                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <label className={styles.label} htmlFor="setup-field-6">Show me</label>
                  <select id="setup-field-6" className={styles.input} value={form.seek}
                    onChange={e => setForm(f => ({ ...f, seek: e.target.value }))}>
                    <option value="">—</option>
                    <option value="f">Women</option>
                    <option value="m">Men</option>
                    <option value="b">Everyone</option>
                  </select>
                </div>
                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <label className={styles.label}>Match age range</label>
                  <div className={styles.ageRangeWrap}>
                    <input className={styles.input} type="number" min={18} max={99}
                      aria-label="Minimum match age" value={form.ageMin} onChange={e => setForm(f => ({ ...f, ageMin: e.target.value }))} style={{flex:1}} />
                    <span className={styles.ageSep}>—</span>
                    <input className={styles.input} type="number" min={18} max={99}
                      aria-label="Maximum match age" value={form.ageMax} onChange={e => setForm(f => ({ ...f, ageMax: e.target.value }))} style={{flex:1}} />
                  </div>
                </div>
              </div>
              <button className="btn-primary" disabled={!loveDeepPreferenceValid}
                onClick={() => setScreen('partner-intro')}
                style={{width:'100%',justifyContent:'center',marginTop:'0.9rem'}}>
                Continue
              </button>
              <p className={styles.formNote}>Private, editable later and only used for Love Line.</p>
            </div>
          </div>
        </div>
      )}

      {screen === 'quiz-intro' && (
        <ChapterCard k="who" onStart={() => setScreen('quiz')} styles={styles} />
      )}

      {screen === 'quiz' && q && qWording && (
        <div className={styles.screen}>
          <div className={styles.quizWrap}>
            <div className={styles.quizTop}>
              <Wordmark size={1.1} />
              <div className={styles.qMeta}>
                <span className={styles.qCount}>{currentQ + 1}/{QUESTIONS.length}</span>
              </div>
            </div>

            <div className={styles.progressBar} role="progressbar" aria-label="Core personality quiz" aria-valuemin={0} aria-valuemax={QUESTIONS.length} aria-valuenow={currentQ}>
              <div className={styles.progressFill} style={{width:`${progress}%`}} />
            </div>

            <div className={styles.quizTools}>
              <span>{QUESTIONS.length - currentQ === 1 ? 'Last question in this section' : `${QUESTIONS.length - currentQ} questions left in this section`}</span>
              <label><input type="checkbox" checked={autoAdvance} onChange={e => setAutoAdvance(e.target.checked)} /> Advance after choosing</label>
            </div>
            {savedDraft && currentQ === 0 && <div className={styles.draftNotice}>
              <p>Saved core answers are available on this device.</p>
              <button type="button" className="btn-ghost" onClick={() => { setAnswers(savedDraft.answers); setCurrentQ(savedDraft.currentQ ?? savedDraft.answers.length); setSelectedOpt(savedDraft.selectedOpt ?? null); setRestoredSelection(true); setSavedDraft(null); }}>Resume saved answers</button>
              <button type="button" className="btn-ghost" onClick={clearCoreDraft}>Delete saved answers</button>
            </div>}
            {currentQ === Math.floor(QUESTIONS.length / 2) && <p className={styles.draftNotice}>Halfway through the personality questions. Your type is based on the full set of dimensions.</p>}
            {/* keyed by question index so each step slides in instead of hard-cutting */}
            <div key={currentQ} className={styles.qStep}>
              <p className={styles.qText} tabIndex={-1} ref={questionRef}>{qWording.q}</p>

              <div className={styles.qOptions}>
                {qWording.opts.map((opt, i) => (
                  <button key={i}
                    className={`${styles.qOpt} ${selectedOpt === i ? styles.qOptSelected : ''}`}
                    aria-pressed={selectedOpt === i}
                    data-core-answer onClick={() => chooseCoreOption(i)}>
                    <span className={styles.qKey}>{String.fromCharCode(65+i)}</span>
                    <span className={styles.qOptText}>{opt}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.qNav}>
              <button className={styles.qSkip} disabled={currentQ === 0} onClick={() => { const previousAnswer = answers[currentQ - 1]; setCurrentQ(q => q - 1); setSelectedOpt(previousAnswer >= 0 ? previousAnswer : null); setRestoredSelection(true); }}>Back</button>
              <button className={styles.qSkip} onClick={skipQ}>Skip this one</button>
              <button className="btn-primary" onClick={nextQ} disabled={selectedOpt === null}>
                {currentQ + 1 === QUESTIONS.length ? 'Finish' : 'Next'}
              </button>
            </div>
            {form.email && <button type="button" className="btn-ghost" onClick={saveCoreDraft}>Save core answers for later</button>}
            <p role="status" className={styles.draftStatus}>{draftStatus}</p>
          </div>
        </div>
      )}

      {screen === 'vibes-intro' && (
        <ChapterCard k="vibes" onStart={() => setScreen('vibes')} styles={styles} sub={`${vibeOrder.length} quick ones.`} />
      )}

      {screen === 'vibes' && vibeQ && (
        <div className={styles.screen}>
          <div className={styles.quizWrap}>
            <div className={styles.quizTop}>
              <Wordmark size={1.1} />
              <div className={styles.qMeta}>
                <span className={styles.qDim}>{vibeQ.short}</span>
                <span className={styles.qCount}>{currentVibeQ + 1}/{vibeOrder.length}</span>
              </div>
            </div>

            <div className={styles.progressBar}>
              <div className={styles.progressFill} style={{width:`${(currentVibeQ / vibeOrder.length) * 100}%`}} />
            </div>

            <p className={styles.qText}>{vibeQ.q}</p>

            <div className={styles.qOptions}>
              {vibeQ.opts.map((opt, i) => (
                <button key={i}
                  className={`${styles.qOpt} ${vibeSelected === i ? styles.qOptSelected : ''}`}
                  onClick={() => setVibeSelected(i)}>
                  <span className={styles.qKey}>{String.fromCharCode(65+i)}</span>
                  <span className={styles.qOptText}>{opt}</span>
                </button>
              ))}
            </div>

            <div className={styles.qNav}>
              <button className={styles.qSkip} onClick={skipVibe}>Skip this one</button>
              <button className="btn-primary" onClick={nextVibe} disabled={vibeSelected === null}>
                {currentVibeQ + 1 === vibeOrder.length ? 'Finish' : 'Next'}
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === 'partner-intro' && (
        <ChapterCard
          k="partner"
          onStart={() => setScreen('partner')}
          onSkip={() => { window.location.href = selectedPlanSetup || (nextIntent === 'friends' ? '/friends/quiz' : '/dashboard') }}
          styles={styles}
        />
      )}

      {screen === 'partner' && PARTNER_QUESTIONS[currentPartnerQ] && (
        <div className={styles.screen}>
          <div className={styles.quizWrap}>
            <div className={styles.quizTop}>
              <Wordmark size={1.1} />
              <div className={styles.qMeta}>
                <span className={styles.qDim}>{PARTNER_QUESTIONS[currentPartnerQ].short}</span>
                <span className={styles.qCount}>{currentPartnerQ + 1}/{PARTNER_QUESTIONS.length}</span>
              </div>
            </div>
            <div className={styles.progressBar}>
              <div className={styles.progressFill} style={{ width: `${(currentPartnerQ / PARTNER_QUESTIONS.length) * 100}%` }} />
            </div>
            <p className={styles.qText}>{PARTNER_QUESTIONS[currentPartnerQ].q}</p>
            {PARTNER_QUESTIONS[currentPartnerQ].hint && (
              <p style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.8125rem', letterSpacing: 0, color: '#26161c', margin: '-0.4rem 0 0.9rem' }}>
                {PARTNER_QUESTIONS[currentPartnerQ].hint}
              </p>
            )}
            <div className={styles.qOptions}>
              {PARTNER_QUESTIONS[currentPartnerQ].opts.map((opt, i) => {
                const isMulti = !!PARTNER_QUESTIONS[currentPartnerQ].multi
                const on = isMulti ? partnerMulti.includes(i) : partnerSelected === i
                return (
                  <button key={i}
                    className={`${styles.qOpt} ${on ? styles.qOptSelected : ''}`}
                    onClick={() => (isMulti ? togglePartnerMulti(i) : setPartnerSelected(i))}>
                    <span className={styles.qKey}>{isMulti ? (on ? '✓' : '+') : String.fromCharCode(65 + i)}</span>
                    <span className={styles.qOptText}>{opt}</span>
                  </button>
                )
              })}
            </div>
            <div className={styles.qNav}>
              <button className={styles.qSkip} onClick={skipPartner}>Skip this one</button>
              <button className="btn-primary" onClick={nextPartner} disabled={PARTNER_QUESTIONS[currentPartnerQ].multi ? partnerMulti.length === 0 : partnerSelected === null}>
                {PARTNER_QUESTIONS[currentPartnerQ].multi && partnerMulti.length > 0 ? `Next (${partnerMulti.length})` : 'Next'}
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === 'attach-intro' && (
        <ChapterCard k="attach" onStart={() => setScreen('attach')} styles={styles} />
      )}

      {screen === 'attach' && ATTACHMENT_QUESTIONS[currentAttachQ] && (
        <div className={styles.screen}>
          <div className={styles.quizWrap}>
            <div className={styles.quizTop}>
              <Wordmark size={1.1} />
              <div className={styles.qMeta}>
                <span className={styles.qDim}>How you connect</span>
                <span className={styles.qCount}>{currentAttachQ + 1}/{ATTACHMENT_QUESTIONS.length}</span>
              </div>
            </div>
            <div className={styles.progressBar}>
              <div className={styles.progressFill} style={{ width: `${(currentAttachQ / ATTACHMENT_QUESTIONS.length) * 100}%` }} />
            </div>
            <p className={styles.qText}>{ATTACHMENT_QUESTIONS[currentAttachQ].q}</p>
            <div className={styles.qOptions}>
              {[['1', 'Strongly disagree'], ['2', 'Disagree'], ['3', 'Neutral'], ['4', 'Agree'], ['5', 'Strongly agree']].map(([val, label]) => {
                const v = parseInt(val)
                return (
                  <button key={val}
                    className={`${styles.qOpt} ${attachSelected === v ? styles.qOptSelected : ''}`}
                    onClick={() => setAttachSelected(v)}>
                    <span className={styles.qKey}>{val}</span>
                    <span className={styles.qOptText}>{label}</span>
                  </button>
                )
              })}
            </div>
            <div className={styles.qNav}>
              <button className={styles.qSkip} onClick={skipAttach}>Skip this one</button>
              <button className="btn-primary" onClick={nextAttach} disabled={attachSelected === null}>
                {currentAttachQ + 1 === ATTACHMENT_QUESTIONS.length ? 'Next' : 'Next'}
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === 'values-intro' && (
        <ChapterCard k="values" onStart={() => setScreen('values')} styles={styles} />
      )}

      {screen === 'values' && VALUES_QUESTIONS[currentValuesQ] && (
        <div className={styles.screen}>
          <div className={styles.quizWrap}>
            <div className={styles.quizTop}>
              <Wordmark size={1.1} />
              <div className={styles.qMeta}>
                <span className={styles.qDim}>{VALUES_QUESTIONS[currentValuesQ].short}</span>
                <span className={styles.qCount}>{currentValuesQ + 1}/{VALUES_QUESTIONS.length}</span>
              </div>
            </div>
            <div className={styles.progressBar}>
              <div className={styles.progressFill} style={{ width: `${(currentValuesQ / VALUES_QUESTIONS.length) * 100}%` }} />
            </div>
            <p className={styles.qText}>{VALUES_QUESTIONS[currentValuesQ].q}</p>
            <div className={styles.qOptions}>
              {VALUES_QUESTIONS[currentValuesQ].opts.map((opt, i) => (
                <button key={i}
                  className={`${styles.qOpt} ${valuesSelected === i ? styles.qOptSelected : ''}`}
                  onClick={() => setValuesSelected(i)}>
                  <span className={styles.qKey}>{String.fromCharCode(65 + i)}</span>
                  <span className={styles.qOptText}>{opt}</span>
                </button>
              ))}
            </div>
            <div className={styles.qNav}>
              <button className={styles.qSkip} onClick={skipValues}>Skip this one</button>
              <button className="btn-primary" onClick={nextValues} disabled={valuesSelected === null}>
                {currentValuesQ + 1 === VALUES_QUESTIONS.length ? 'Finish' : 'Next'}
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === 'rapid-intro' && (
        <ChapterCard k="rapid" onStart={() => setScreen('rapid')} styles={styles} />
      )}

      {screen === 'rapid' && RAPID_FIRE[currentRapidQ] && (
        <div className={styles.screen}>
          <div className={styles.quizWrap}>
            <div className={styles.quizTop}>
              <Wordmark size={1.1} />
              <div className={styles.qMeta}>
                <span className={styles.qDim}>Rapid fire</span>
                <span className={styles.qCount}>{currentRapidQ + 1}/{RAPID_FIRE.length}</span>
              </div>
            </div>
            <div className={styles.progressBar}>
              <div className={styles.progressFill} style={{ width: `${(currentRapidQ / RAPID_FIRE.length) * 100}%` }} />
            </div>
            <p className={styles.qText}>{RAPID_FIRE[currentRapidQ].q}</p>
            <div className={styles.qOptions}>
              {[RAPID_FIRE[currentRapidQ].a, RAPID_FIRE[currentRapidQ].b].map((opt, i) => (
                <button key={i}
                  className={`${styles.qOpt} ${rapidSelected === i ? styles.qOptSelected : ''}`}
                  onClick={() => { setRapidSelected(i); advanceRapid(i) }}>
                  <span className={styles.qKey}>{i === 0 ? 'A' : 'B'}</span>
                  <span className={styles.qOptText}>{opt}</span>
                </button>
              ))}
            </div>
            <div className={styles.qNav}>
              <button className={styles.qSkip} onClick={skipRapid}>No preference</button>
            </div>
          </div>
        </div>
      )}

      {screen === 'reveal' && archetype && (
        <div className={styles.screen}>
          <div className={styles.resultWrap}>
            <div className={styles.resultHero}>
              <p className={styles.resultEyebrow}>Your personality snapshot</p>
              <h1 className={styles.resultH1}>You are<br /><em>{archetype.name}.</em></h1>
              <p className={styles.resultTag}>{archetype.tag}</p>
            </div>
            <div className={styles.resultDescCard}>
              <p className={styles.resultDesc}>{friendOnly && archetype.friendDesc ? archetype.friendDesc : archetype.desc}</p>
            </div>
            <p className={styles.formNote}>{friendOnly
              ? 'Add a few details and verify your email to keep your type and meet people who fit. Nothing is saved until you do.'
              : 'Add a few details and verify your email to keep your type and get matched. Nothing is saved until you do.'}</p>
            <button className="btn-primary" onClick={() => setScreen('details')}
              style={{width:'100%',justifyContent:'center',marginTop:'1rem'}}>
              Save my type
            </button>
          </div>
        </div>
      )}

      {screen === 'loading' && (
        <div className={styles.screen}>
          <div className={styles.loadingWrap}>
            <div className={styles.loadingGlyph}>⧖</div>
            <h2 className={styles.loadingH2}>Saving your profile…</h2>
            <p role="status" className={styles.loadingStatus}>Keep this page open. Your answers are being saved.</p>
          </div>
        </div>
      )}

      {screen === 'love-done' && (
        <div className={styles.screen}>
          <div className={styles.introWrap} style={{ textAlign: 'center' }}>
            {loveSaveError ? (
              <>
                <div style={{ fontSize: '2.6rem', marginBottom: '0.8rem' }}>↻</div>
                <div style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.8125rem', letterSpacing: 0, color: 'var(--h-accent-2)', marginBottom: '0.9rem' }}>Save interrupted</div>
                <h1 style={{ fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 'clamp(1.9rem, 7vw, 2.6rem)', lineHeight: 1.08, margin: '0 0 0.9rem' }}>Nothing was lost.</h1>
                <p style={{ fontFamily: 'system-ui, sans-serif', fontSize: '0.92rem', lineHeight: 1.6, color: 'var(--h-text-dim)', margin: '0 0 1.6rem' }}>{loveSaveError}</p>
                <button className="btn-primary" disabled={loveSaveBusy} onClick={() => submitLoveDeep(attachAnswers, valuesAnswers, partnerAnswers)} style={{ width: '100%', justifyContent: 'center' }}>
                  {loveSaveBusy ? 'Saving…' : 'Try saving again'}
                </button>
              </>
            ) : (
              <>
                                <div style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.8125rem', letterSpacing: 0, color: 'var(--blue)', marginBottom: '0.9rem', animation: 'fadeUp 0.45s ease 0.12s both' }}>Love profile complete</div>
                <h1 style={{ fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 'clamp(1.9rem, 7vw, 2.6rem)', lineHeight: 1.08, margin: '0 0 0.9rem', animation: 'fadeUp 0.45s ease 0.24s both' }}>
                  Your Love profile<br />has a clearer <em style={{ color: 'var(--blue)', fontWeight: 700 }}>signal.</em>
                </h1>
                <p style={{ fontFamily: 'system-ui, sans-serif', fontSize: '0.92rem', lineHeight: 1.6, color: 'var(--h-text-dim)', margin: '0 0 1.6rem', animation: 'fadeUp 0.45s ease 0.36s both' }}>
                  How you connect and what you value now shape your roster. You can tune these preferences anytime.
                </p>
                <button className="btn-primary" onClick={() => { window.location.href = selectedPlanSetup || (nextIntent === 'friends' ? '/friends/quiz' : nextIntent === 'experiment' ? '/dating-experiment' : '/dashboard') }} style={{ width: '100%', justifyContent: 'center', animation: 'fadeUp 0.45s ease 0.5s both' }}>
                  {nextIntent === 'friends' ? 'Continue to Friend setup' : nextIntent === 'experiment' ? 'Join the Dating Experiment' : 'See your Love Line'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {screen === 'result' && archetype && (
        <div className={styles.screen}>
          <div className={styles.resultWrap}>
            <div className={styles.resultHero}>
              <p className={styles.resultEyebrow}>Your personality snapshot</p>
              <h1 className={styles.resultH1}>You are<br /><em>{archetype.name}.</em></h1>
              <p className={styles.resultTag}>{archetype.tag}</p>
            </div>

            <div className={styles.resultDescCard}>
              <p className={styles.resultDesc}>{friendOnly && archetype.friendDesc ? archetype.friendDesc : archetype.desc}</p>
            </div>

            {postQuizPath && (
              <button className="btn-primary"
                onClick={() => { window.location.href = postQuizPath }}
                style={{margin:'0 0 1rem',width:'100%',justifyContent:'center'}}>
                {postQuizPath.startsWith('/friends/quiz') ? 'Continue to Friend setup'
                  : postQuizPath.includes('line=love') ? 'Continue to Love setup'
                  : 'Continue to your hub'}
              </button>
            )}

            {selectedPlanSetup && intent === 'love' && <a className="btn-ghost" href={selectedPlanSetup}>Return to your Friend plan instead</a>}

            <TypeStoryCard name={archetype.name} tag={archetype.tag} />

            {/* share your type — the viral surface (unfurls the OG card) */}
            <button
              type="button"
              onClick={async () => {
                const url = `${window.location.origin}/type/${typeSlug(archetype.name)}`
                try {
                  if (typeof navigator !== 'undefined' && navigator.share) {
                    await navigator.share({ title: `I'm ${archetype.name}`, text: `NotCupid says I'm ${archetype.name}. Find your type:`, url })
                  } else {
                    await navigator.clipboard.writeText(url)
                    toast('Link copied. Share your type.', 'success')
                  }
                } catch { /* share sheet closed */ }
              }}
              style={{ display: 'block', margin: '0.9rem auto 0', background: 'transparent', border: '1.5px solid var(--h-border)', color: 'var(--h-text)', borderRadius: 999, padding: '0.7rem 1.5rem', fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.8125rem', letterSpacing: 0, cursor: 'pointer' }}
            >
              Share your type
            </button>
            <a href="/types" target="_blank" style={{ display: 'block', textAlign: 'center', marginTop: '0.6rem', fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.8125rem', letterSpacing: 0, color: 'var(--h-text-faint)', textDecoration: 'underline', textUnderlineOffset: 3 }}>See all the types</a>

            <div className={styles.profileCard}>
              <div className={styles.profileHeader}>
                <span className={styles.profileTitle}>Your HEXACO profile</span>
                <span className={styles.profileLock}>Full breakdown on your profile</span>
              </div>
              <div className={styles.dimRows}>
                {DIMS.map((dim, i) => {
                  const pct = Math.round(((scores[dim] ?? 0) / MAX_SCORE) * 100)
                  const blurred = i > 1
                  return (
                    <div key={dim} className={`${styles.dimRow} ${blurred ? styles.blurred : ''}`}>
                      <span className={styles.dimName}>{DIM_SHORT[dim]}</span>
                      <div className={styles.dimBarBg}>
                        <div className={styles.dimBarFill} style={{width: barsVisible && !blurred ? `${pct}%` : '0%'}} />
                      </div>
                      <span className={styles.dimScore}>{blurred ? '??' : `${pct}%`}</span>
                    </div>
                  )
                })}
              </div>
            </div>

            {vibeAnswers.length > 0 && (
              <div className={styles.profileCard}>
                <div className={styles.profileHeader}>
                  <span className={styles.profileTitle}>Your vibes</span>
                </div>
                <div style={{display:'flex',flexWrap:'wrap',gap:'.4rem'}}>
                  {vibeOrderFor(friendOnly).map(i => {
                    const vq = VIBE_QUESTIONS[i]
                    const idx = vibeAnswers[i]
                    if (idx === undefined || idx < 0) return null
                    const score = vq.score[idx]
                    const label = vibeLabel(vq.key as VibeKey, score)
                    if (!label) return null
                    return (
                      <span
                        key={vq.key}
                        style={{
                          background:'rgba(240,82,75,0.13)',
                          color:'var(--h-accent)',
                          border:'1px solid rgba(38,22,28,0.35)',
                          borderRadius:'999px',
                          padding:'.4rem .9rem',
                          fontFamily:"'Inter', system-ui, sans-serif",
                          fontSize:'.72rem',
                          letterSpacing:'.04em',
                        }}
                      >
                        <span style={{opacity:.6,marginRight:'.4rem',fontSize: '0.8125rem',letterSpacing: 0}}>{VIBE_HEADS[vq.key as VibeKey]}</span>
                        {label}
                      </span>
                    )
                  })}
                </div>
              </div>
            )}

            <div className={styles.matchCard}>
              <div className={styles.matchBadge}>Baseline complete</div>
              <p className={styles.matchTitle}>One step at a time.</p>
              <p className={styles.matchDesc}>
                {intent === 'friends'
                  ? 'Next is a short Friend setup about how you like to spend time. Then we can introduce people and plans that fit.'
                  : intent === 'both'
                    ? 'Next we finish your Love setup, then your Friend setup. Each line stays separate, and you can pause between them.'
                    : intent === 'love'
                      ? 'Next is a focused Love setup about what you want and how you connect. Then your curated Love options can open.'
                      : 'Your baseline is ready. Open the Hub whenever you want to choose a line.'}
              </p>
            </div>

            <button className="btn-ghost"
              onClick={() => {
                setScreen('intro')
                setAnswers([])
                setCurrentQ(0)
                setSelectedOpt(null)
                setRestoredSelection(false)
                setVibeAnswers([])
                setVibeCompleted([])
                setVibeResumeOrder(null)
                setCurrentVibeQ(0)
                setVibeSelected(null)
                setRapidAnswers([])
                setCurrentRapidQ(0)
                setRapidSelected(null)
                setArchetype(null)
                setScores({})
                setOtp(['','','','','',''])
              }}
              style={{marginTop:'1rem',width:'100%',justifyContent:'center'}}>
              Retake the quiz
            </button>
          </div>
        </div>
      )}

    </main></>
  )
}
