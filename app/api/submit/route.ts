import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { createSession } from '@/lib/auth'
import { cookies } from 'next/headers'
import { verifySignupProof, SIGNUP_PROOF_COOKIE } from '@/lib/signup-proof'
import { metroOf } from '@/lib/quiz-data'
import { metroGenderCounts, shouldHoldForBalance } from '@/lib/balance'
import { renderEmail, sendEmail, button, C, escapeHtml } from '@/lib/email'
import { sendPushToUser } from '@/lib/push'
import { acquisitionColumns, sanitizeAcquisition } from '@/lib/acquisition'

const PROFILE_COMPLETION_EMAIL_APPROVAL_VERSION = 'profile-completion-v2-2026-10-07'

async function sendCoreCompletionEmail(user: { id: string; email: string; name?: string | null; archetype?: string | null }, held: boolean) {
  if (!user.email) return
  if (process.env.PROFILE_COMPLETION_EMAIL_APPROVAL_VERSION !== PROFILE_COMPLETION_EMAIL_APPROVAL_VERSION) return
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://notcupid.com'
  const first = (user.name || 'there').split(' ')[0]
  const html = renderEmail({
    preheader: held
      ? 'Your NotCupid profile is complete. We’ll open your roster as the local pool balances.'
      : 'Your NotCupid baseline is complete. Continue the line you chose whenever you’re ready.',
    eyebrow: 'profile complete',
    headline: `${first}, you're in.`,
    bodyHtml: `
      <p style="margin:0 0 14px 0;">Your core profile is live. This is the baseline that powers both lines: Love for dating, Friend for plans, crews, and people you might actually click with.</p>
      ${user.archetype ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${C.lavSoft};border-radius:10px;margin:16px 0;"><tr><td style="padding:18px 20px;"><div style="font-family:'DM Mono','SF Mono',monospace;font-size:10px;color:${C.lav};letter-spacing:0.16em;text-transform:uppercase;margin-bottom:6px;">your starting signal</div><div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;color:${C.ink};line-height:1.1;">${escapeHtml(user.archetype)}</div></td></tr></table>` : ''}
      <p style="margin:0 0 18px 0;">Next step: continue the line you chose. You can add or change lines from the Hub anytime. No swiping. No endless browsing. Just a smaller set of real openings.</p>
      ${button({ href: `${base}/hub`, label: 'continue in NotCupid →' })}
      ${held ? `<p style="margin:16px 0 0 0;font-size:13px;color:${C.muted};">Small note: your local roster may open a little slower while we keep the pool balanced. Your profile is still complete and ready.</p>` : ''}
    `,
    recipientId: user.id,
    footerNote: 'meet people. not profiles.',
  })
  await sendEmail({ to: user.email, subject: "You're in — your NotCupid profile is ready", html })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const {
      name, age, gender, seeking, zip, email,
      age_min, age_max,
      score_honesty, score_emotionality, score_extraversion,
      score_agreeableness, score_conscientiousness, score_openness,
      archetype,
      vibes,
      relationship_style,
      attach_anxiety, attach_avoidance, attach_style, values_profile,
      ref,
    } = body
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''

    const VALID_RELATIONSHIP_STYLES = new Set([
      'marriage_track', 'dink', 'enm_poly', 'casual', 'open',
    ])

    if (!name || !age || !gender || !seeking || !zip || !normalizedEmail) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // Server-side validation (don't trust the client): bound everything that
    // gets written, so oversized junk / out-of-range scores can't be stored.
    const ageNum = parseInt(age)
    if (!Number.isFinite(ageNum) || ageNum < 18 || ageNum > 120) {
      return NextResponse.json({ error: 'Invalid age' }, { status: 400 })
    }
    if (!/^\d{5}$/.test(String(zip).trim())) {
      return NextResponse.json({ error: 'Invalid ZIP code' }, { status: 400 })
    }
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json({ error: 'Invalid email' }, { status: 400 })
    }
    if (!['m', 'f', 'nb', 'o', 'b'].includes(gender)) {
      return NextResponse.json({ error: 'Invalid gender' }, { status: 400 })
    }
    if (!['m', 'f', 'b', 'both'].includes(seeking)) {
      return NextResponse.json({ error: 'Invalid seeking preference' }, { status: 400 })
    }
    const cleanName = String(name).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
    if (!cleanName) return NextResponse.json({ error: 'Name required' }, { status: 400 })
    // HEXACO dimensions are 0–8 (2 questions × 4 pts); clamp so a tampered
    // client can't store fake personality scores that skew matching.
    const clampScore = (v: any) => Math.max(0, Math.min(8, Number(v) || 0)) // 2 questions/dim × 4 = max 8
    const clampAge = (v: any, d: number) => { const n = parseInt(v); return Number.isFinite(n) ? Math.max(18, Math.min(120, n)) : d }
    const cleanAgeMin = clampAge(age_min, 18)
    const cleanAgeMax = clampAge(age_max, 99)
    if (cleanAgeMin > cleanAgeMax) {
      return NextResponse.json({ error: 'Invalid age range' }, { status: 400 })
    }
    const boundedObject = (value: unknown, maxLength = 5000) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false
      try { return JSON.stringify(value).length <= maxLength } catch { return false }
    }

    const insertRow: any = {
      name: cleanName, age: ageNum, gender, seeking, zip: String(zip).trim(), email: normalizedEmail,
      age_min: cleanAgeMin, age_max: cleanAgeMax,
      score_honesty: clampScore(score_honesty), score_emotionality: clampScore(score_emotionality),
      score_extraversion: clampScore(score_extraversion), score_agreeableness: clampScore(score_agreeableness),
      score_conscientiousness: clampScore(score_conscientiousness), score_openness: clampScore(score_openness),
      archetype: archetype ? String(archetype).slice(0, 80) : archetype, status: 'waiting',
      ...acquisitionColumns(sanitizeAcquisition(body.acquisition)),
    }
    if (vibes != null && !boundedObject(vibes)) {
      return NextResponse.json({ error: 'Invalid vibes' }, { status: 400 })
    }
    if (boundedObject(vibes)) insertRow.vibes = vibes
    if (relationship_style && VALID_RELATIONSHIP_STYLES.has(relationship_style)) {
      insertRow.relationship_style = relationship_style
    }
    // Quiz v2: attachment (0–100) + values profile.
    const clamp100 = (v: any) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)))
    if (attach_anxiety != null) insertRow.attach_anxiety = clamp100(attach_anxiety)
    if (attach_avoidance != null) insertRow.attach_avoidance = clamp100(attach_avoidance)
    if (['secure', 'anxious', 'avoidant', 'fearful'].includes(attach_style)) insertRow.attach_style = attach_style
    if (values_profile != null && !boundedObject(values_profile)) {
      return NextResponse.json({ error: 'Invalid values profile' }, { status: 400 })
    }
    if (boundedObject(values_profile)) insertRow.values_profile = values_profile

    const cookieStore = await cookies()
    const proof = verifySignupProof(cookieStore.get(SIGNUP_PROOF_COOKIE)?.value, normalizedEmail)
    if (!proof) {
      return NextResponse.json({ error: 'Please verify your email again in this browser.', code: 'signup_verification_required' }, { status: 403 })
    }
    // Verify first, then consume only after the unique user insert succeeds.
    // users_email_unique serializes concurrent submissions: only the insert
    // winner can create a session. A duplicate never logs in an existing user.
    // A transient insert failure must not burn the code and force a restart.
    const { data: verifiedOtp, error: verifyError } = await supabaseAdmin
      .from('otp_codes')
      .select('email')
      .eq('email', normalizedEmail)
      .eq('code', proof.codeHash)
      .eq('verified', true)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()
    if (verifyError) {
      console.error('Submit: OTP verification read failed:', verifyError)
      return NextResponse.json({ error: 'Could not verify email ownership' }, { status: 500 })
    }
    if (!verifiedOtp) {
      return NextResponse.json({ error: 'Please verify your email again.', code: 'signup_verification_required' }, { status: 403 })
    }

    // Invite attribution — best-effort, never blocks signup. A valid ref code
    // records who brought them (users.referred_by); anything else is ignored.
    if (typeof ref === 'string' && /^[a-z0-9]{4,12}$/.test(ref)) {
      const { data: inviter } = await supabaseAdmin
        .from('users').select('id, deleted_at, is_test, is_blocked').eq('invite_code', ref).maybeSingle()
      if (inviter?.id && !inviter.deleted_at && !inviter.is_test && !inviter.is_blocked) {
        insertRow.referred_by = inviter.id
      }
    }

    let { data, error } = await supabaseAdmin
      .from('users')
      .insert([insertRow])
      .select().single()

    // Graceful fallback: if the quiz-v2 columns aren't migrated yet, retry
    // without them so signup never breaks (run 20260609_quiz_v2.sql to activate).
    if (error && /attach_|values_profile|referred_by|column|schema cache/i.test(error.message || '') && error.code !== '23505') {
      delete insertRow.attach_anxiety; delete insertRow.attach_avoidance; delete insertRow.attach_style; delete insertRow.values_profile; delete insertRow.referred_by
      delete insertRow.acquisition_source; delete insertRow.acquisition_medium; delete insertRow.acquisition_campaign
      delete insertRow.acquisition_kind; delete insertRow.acquisition_landing_path; delete insertRow.acquisition_captured_at
      console.warn('Submit: quiz-v2 columns missing — run 20260609 migration. Saving without them.')
      ;({ data, error } = await supabaseAdmin.from('users').insert([insertRow]).select().single())
    }

if (error) {
  if (error.code === '23505') {
    // Expected, handled case — client looks up the existing user and
    // redirects to their dashboard. Logged as warn (not error) so real
    // failures stand out in Vercel logs.
    console.warn('Submit: duplicate email, redirecting to existing account')
    return NextResponse.json({ error: 'already_registered' }, { status: 409 })
  }
  console.error('Submit: supabase error:', error)
  return NextResponse.json({ error: 'Failed to save' }, { status: 500 })
}
    const { error: consumeError } = await supabaseAdmin
      .from('otp_codes')
      .delete()
      .eq('email', normalizedEmail)
      .eq('code', proof.codeHash)
      .eq('verified', true)
    if (consumeError) console.error('Submit: verified OTP cleanup failed:', consumeError)
    cookieStore.delete(SIGNUP_PROOF_COOKIE)
    // Referral reward — BOTH sides get a free friend pack when an invite lands
    // (a free match round each; idempotent per referred signup via the unique
    // synthetic payment ids). Best-effort: never blocks signup.
    if (insertRow.referred_by && data?.id) {
      try {
        const { error: rewardError } = await supabaseAdmin.from('friend_match_rounds').upsert(
          [
            { user_id: insertRow.referred_by, stripe_payment_id: `ref-${data.id}` },
            { user_id: data.id, stripe_payment_id: `refwelcome-${data.id}` },
          ],
          { onConflict: 'stripe_payment_id', ignoreDuplicates: true }
        )
        if (rewardError) {
          console.error('Submit: referral reward not saved (signup unaffected):', rewardError.code)
        } else {
          await sendPushToUser(insertRow.referred_by, {
            title: 'your invite worked 🧡',
            body: 'A friend just joined. You both got a free friend pack.',
            url: '/friends/pack',
            tag: 'ref-reward',
          }).catch(() => {})
        }
      } catch {
        console.error('Submit: referral reward request failed (signup unaffected)')
      }
    }

    // Gender-balance intake gate: if this signup would push their metro's
    // active pool past the ratio ceiling, hold them in a soft "early access"
    // state (pool_active=false) instead of matching. The cron releases them
    // as the scarce side joins, or after a 3-day cap. They just see the normal
    // positive "in the queue" state — no negative messaging.
    let held = false
    try {
      const counts = await metroGenderCounts()
      const metro = metroOf(data.zip) ?? 'unknown'
      if (shouldHoldForBalance(counts[metro], data.gender)) {
        await supabaseAdmin
          .from('users')
          .update({ pool_active: false, balance_hold_at: new Date().toISOString() })
          .eq('id', data.id)
        held = true
      }
    } catch (e) {
      console.error('Submit: balance gate check failed (matching anyway):', e)
    }

    // Log the new user in. Without this, a brand-new signup had no session,
    // so when the quiz redirected them to /dashboard, getCurrentUser() was
    // null → bounced to "/" — i.e. "I registered but it didn't work." Now
    // they land on the dashboard authenticated. (verify-otp doesn't create a
    // session for not-yet-existing users, so this is the only place to do it.)
    let sessionCreated = false
    try {
      await createSession(data.id)
      sessionCreated = true
    } catch (e) {
      console.error('Submit: createSession failed (user saved, not logged in):', e)
    }

    // Roster-first: we no longer auto-assign a single match on signup. Unless
    // they were balance-held (pool_active=false), the user lands on the
    // dashboard and picks from their top ~5 (GET /api/match/roster → /pick).
    await sendCoreCompletionEmail({
      id: data.id,
      email: data.email,
      name: data.name,
      archetype: data.archetype,
    }, held).catch((e) => console.error('Submit: completion email failed', e))

    return NextResponse.json({ success: true, userId: data.id, held, sessionCreated })
  } catch (err) {
    console.error('Submit error:', err)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
