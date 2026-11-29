import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { supabaseAdmin } from '@/lib/supabase';
import { metroOf, METRO_CENTERS } from '@/lib/quiz-data';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'You’re invited — NotCupid',
  description: 'A friend wants you on NotCupid — the connection experiment. Meet people, not profiles.',
};

// Warm invite landing: "<first name> wants you here." The CTA carries the ref
// code into the quiz so the signup records who brought them (users.referred_by).
export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await params;
  const code = String(rawCode || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  if (!code) redirect('/');

  const { data: inviter } = await supabaseAdmin
    .from('users')
    .select('name, photo_url, zip, is_test, deleted_at')
    .eq('invite_code', code)
    .maybeSingle();
  if (!inviter || inviter.deleted_at || inviter.is_test === true) redirect('/');

  const first = (inviter.name || 'A friend').split(' ')[0];
  const m = metroOf(inviter.zip);
  const city = m && METRO_CENTERS[m] ? METRO_CENTERS[m].city : null;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1.5rem', background: 'var(--brand-cream)', color: 'var(--brand-ink)', fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      <div style={{ maxWidth: 460, width: '100%', textAlign: 'center' }}>
        {inviter.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={inviter.photo_url} alt="" style={{ width: 84, height: 84, borderRadius: '50%', objectFit: 'cover', margin: '0 auto 1.1rem', display: 'block', border: '2px solid var(--brand-green)', boxShadow: 'var(--shadow-md)' }} />
        ) : (
          <div style={{ width: 84, height: 84, borderRadius: '50%', margin: '0 auto 1.1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--brand-mint)', border: '2px solid var(--brand-green)', fontFamily: "'Space Grotesk', system-ui, sans-serif", fontWeight: 600, fontSize: '2rem', color: 'var(--brand-green)' }}>{first[0]?.toUpperCase()}</div>
        )}
        <div style={{ fontSize: '0.8125rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--orange-deep)', marginBottom: '1rem' }}>You’re invited</div>
        <h1 style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", fontWeight: 600, fontSize: 'clamp(2rem, 7vw, 2.8rem)', lineHeight: 1.05, letterSpacing: '-0.02em', color: 'var(--brand-green)', margin: '0 0 1rem' }}>
          {first} wants you here.
        </h1>
        <p style={{ fontSize: '1.0625rem', lineHeight: 1.6, color: 'var(--brand-muted)', margin: '0 0 2rem' }}>
          NotCupid is a connection experiment{city ? ` in ${city}` : ''}: meet people, not profiles. Matching built on personality psychology suggests your people, and you choose who to meet. No swiping.
        </p>
        <a href={`/quiz?ref=${code}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, padding: '0 24px', borderRadius: 999, background: 'var(--brand-yellow)', color: 'var(--brand-ink)', fontWeight: 600, fontSize: '1rem', textDecoration: 'none' }}>
          Join {first} on NotCupid <span aria-hidden>→</span>
        </a>
        <div style={{ marginTop: '1rem', fontSize: '0.875rem', color: 'var(--brand-muted)' }}>
          Free to join. You both get a free friendship pack.
        </div>
      </div>
    </div>
  );
}
