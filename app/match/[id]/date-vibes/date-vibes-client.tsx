'use client';

import { useEffect, useMemo, useState } from 'react';
import { parseResponse } from '@/lib/fetch-helpers';
import { INTEREST_OPTIONS, type Activity, type Interest } from '@/lib/activities';

interface Props {
  matchId: string;
  currentUserId: string;
  partnerName: string;
}

interface ServerState {
  myInterests: Interest[];
  partnerInterests: Interest[];
  deck: Activity[];
  mutualMatches: Activity[];
  dateNumber: number;
  counts: { deck: number; mutual: number; partnerHasPicked: boolean; iPicked: boolean };
}

// Date-meter copy per tier.
const TIER_COPY: Record<number, { label: string; tagline: string }> = {
  1: { label: 'The warm-up', tagline: 'Keep it light and public: coffee, a walk, a museum.' },
  2: { label: 'Getting closer', tagline: 'Go longer: dinner, a show, something you do together.' },
  3: { label: 'The one that counts', tagline: 'Go deeper: cook in, a day trip, the kind of date you remember.' },
};

export default function DateVibesClient({ matchId, currentUserId, partnerName }: Props) {
  const [state, setState] = useState<ServerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<'loading' | 'picker' | 'deck'>('loading');
  const [picked, setPicked] = useState<Interest[]>([]);
  const [saving, setSaving] = useState(false);
  const [swipeIdx, setSwipeIdx] = useState(0);
  const [celebrate, setCelebrate] = useState<Activity | null>(null);

  // Initial load
  useEffect(() => {
    refresh().then((s) => {
      if (!s) return;
      if (s.myInterests.length === 0) {
        setPhase('picker');
      } else {
        setPicked(s.myInterests);
        setPhase('deck');
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function refresh(): Promise<ServerState | null> {
    try {
      const res = await fetch(`/api/match/${matchId}/date-vibes`);
      const data = await parseResponse<any>(res);
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setState(data);
      setError(null);
      return data;
    } catch (e: any) {
      setError(e.message || 'Could not load');
      return null;
    }
  }

  async function saveInterests() {
    if (picked.length === 0) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/match/${matchId}/date-vibes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interests: picked }),
      });
      const data = await parseResponse<any>(res);
      if (!res.ok) throw new Error(data.error || 'save failed');
      const fresh = await refresh();
      if (fresh) {
        setPhase('deck');
        setSwipeIdx(0);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function swipe(decision: 'yes' | 'no') {
    if (!state || swipeIdx >= state.deck.length) return;
    const activity = state.deck[swipeIdx];
    const idAtSwipe = activity.id;
    setSwipeIdx((i) => i + 1);
    try {
      const res = await fetch(`/api/match/${matchId}/date-vibes/swipe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityId: idAtSwipe, decision }),
      });
      const data = await parseResponse<any>(res);
      if (res.ok && data.mutual) {
        setCelebrate(activity);
        // Re-fetch to update mutualMatches list
        refresh();
      }
    } catch {
      /* swipe is optimistic; ignore network blip */
    }
  }

  if (phase === 'loading' && !state) {
    return <CenteredMsg text="Loading date ideas…" />;
  }
  if (error && !state) {
    return <CenteredMsg text={`Couldn't load: ${error}`} tone="error" />;
  }

  return (
    <main style={{ minHeight: '100vh', background: 'var(--h-bg)', padding: '2rem 1.25rem 4rem' }}>
      <div style={{ maxWidth: 640, margin: '0 auto' }}>
        <Header partnerName={partnerName} matchId={matchId} />

        {state && <DateMeter dateNumber={state.dateNumber || 1} />}

        {state && state.mutualMatches.length > 0 && (
          <MutualMatches matches={state.mutualMatches} partnerName={partnerName} />
        )}

        {phase === 'picker' && (
          <Picker
            picked={picked}
            onToggle={(v) => setPicked((p) => p.includes(v) ? p.filter((x) => x !== v) : [...p, v])}
            onSave={saveInterests}
            saving={saving}
            partnerInterests={state?.partnerInterests || []}
            partnerName={partnerName}
          />
        )}

        {phase === 'deck' && state && (
          <Deck
            deck={state.deck}
            idx={swipeIdx}
            partnerName={partnerName}
            onSwipe={swipe}
            onChangeInterests={() => { setPicked(state.myInterests); setPhase('picker'); }}
          />
        )}

        {error && state && (
          <p style={{ marginTop: 18, color: '#d94f3d', fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 12, textAlign: 'center' }}>{error}</p>
        )}
      </div>

      {celebrate && (
        <CelebrateModal activity={celebrate} partnerName={partnerName} onClose={() => setCelebrate(null)} />
      )}
    </main>
  );
}

// ─── Date meter ────────────────────────────────────────────────────────
// Visual 1 → 2 → 3 progression. Current date is highlighted; the tagline
// explains what tier of activities is unlocked. Escalates toward "the one
// that counts" — the goal being they're off the app by date 3.
function DateMeter({ dateNumber }: { dateNumber: number }) {
  const copy = TIER_COPY[dateNumber] || TIER_COPY[1];
  return (
    <div style={{
      background: 'var(--h-surface)', border: '1px solid var(--h-border)', borderRadius: 16,
      padding: '18px 20px', marginBottom: 20,
      boxShadow: '0 1px 2px rgba(11,11,11,0.03)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: 12 }}>
        {[1, 2, 3].map((n, i) => {
          const done = n < dateNumber;
          const active = n === dateNumber;
          const dotBg = done ? '#26161c' : active ? '#26161c' : 'var(--h-surface-2)';
          const dotColor = done || active ? '#fff' : 'var(--h-text-faint)';
          return (
            <div key={n} style={{ display: 'flex', alignItems: 'center', flex: i < 2 ? 1 : '0 0 auto' }}>
              <div style={{
                width: 30, height: 30, borderRadius: '50%', background: dotBg, color: dotColor,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: "'Inter', system-ui, sans-serif", fontSize: 13, fontWeight: 600,
                flexShrink: 0,
                boxShadow: active ? '0 0 0 4px rgba(38,22,28,0.15)' : 'none',
                transition: 'all 0.2s',
              }}>{done ? '✓' : n}</div>
              {i < 2 && (
                <div style={{ flex: 1, height: 2, background: n < dateNumber ? '#d6392f' : 'var(--h-surface-2)', margin: '0 6px' }} />
              )}
            </div>
          );
        })}
      </div>
      <div style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: 13, color: '#26161c', marginBottom: 4 }}>
        Date {dateNumber} · {copy.label}
      </div>
      <div style={{ fontFamily: 'Inter, system-ui, sans-serif', fontStyle: 'normal', fontSize: 14, color: 'var(--h-text-dim)', lineHeight: 1.45 }}>
        {copy.tagline}
      </div>
    </div>
  );
}

// ─── Header ──────────────────────────────────────────────────────────────
function Header({ partnerName, matchId }: { partnerName: string; matchId: string }) {
  const first = partnerName.split(' ')[0];
  return (
    <div style={{ marginBottom: 24 }}>
      <a href={`/match/${matchId}`} style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: '#26161c', textDecoration: 'none' }}>
        Back to chat with {first}
      </a>
      <h1 style={{ fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 36, color: 'var(--h-text)', margin: '14px 0 6px 0', lineHeight: 1.1 }}>
        Date ideas with {first}
      </h1>
      <p style={{ fontFamily: 'DM Sans, sans-serif', color: 'var(--h-text-dim)', fontSize: 14, margin: 0, lineHeight: 1.5 }}>
        Swipe through things you'd actually do together. When you both say yes to the same idea, it locks in. Nobody sees the other's passes.
      </p>
    </div>
  );
}

// ─── Mutual matches strip ───────────────────────────────────────────────
function MutualMatches({ matches, partnerName }: { matches: Activity[]; partnerName: string }) {
  const first = partnerName.split(' ')[0];
  return (
    <div style={{ background: 'var(--h-surface-2)', border: '1px solid rgba(240,82,75,0.4)', borderRadius: 14, padding: 18, marginBottom: 24 }}>
      <div style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: '#26161c', marginBottom: 10 }}>
        You both want this {matches.length > 1 ? `(${matches.length})` : ''}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {matches.map((a) => (
          <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '10px 12px', background: 'var(--h-surface)', borderRadius: 8, border: '1px solid var(--h-border)' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: 'Inter, system-ui, sans-serif', fontSize: 16, color: 'var(--h-text)', fontWeight: 500, lineHeight: 1.3 }}>{a.title}</div>
              <div style={{ fontFamily: 'DM Sans, sans-serif', fontSize: 12, color: 'var(--h-text-dim)', marginTop: 4 }}>
                {[a.venue, a.whenLabel].filter(Boolean).join(' · ')}
              </div>
            </div>
            {a.url && (
              <a href={a.url} target="_blank" rel="noopener noreferrer" style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: '#26161c', textDecoration: 'none', whiteSpace: 'nowrap' }}>
                Tickets
              </a>
            )}
          </div>
        ))}
      </div>
      <p style={{ fontFamily: 'Inter, system-ui, sans-serif', fontStyle: 'normal', fontSize: 13, color: 'var(--h-text-dim)', margin: '12px 0 0 0' }}>
        Send {first} a message and lock in the time.
      </p>
    </div>
  );
}

// ─── Interest picker ────────────────────────────────────────────────────
function Picker({
  picked, onToggle, onSave, saving, partnerInterests, partnerName,
}: {
  picked: Interest[];
  onToggle: (v: Interest) => void;
  onSave: () => void;
  saving: boolean;
  partnerInterests: Interest[];
  partnerName: string;
}) {
  const first = partnerName.split(' ')[0];
  const partnerHas = new Set(partnerInterests);
  return (
    <div style={{ background: 'var(--h-surface)', border: '1px solid var(--h-border)', borderRadius: 14, padding: 24 }}>
      <div style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: '#26161c', marginBottom: 10 }}>
        Set your date ideas
      </div>
      <h2 style={{ fontFamily: 'Inter, system-ui, sans-serif', fontSize: 22, color: 'var(--h-text)', margin: '0 0 8px 0', lineHeight: 1.2 }}>
        What's the first vibe date?
      </h2>
      <p style={{ fontFamily: 'DM Sans, sans-serif', color: 'var(--h-text-dim)', fontSize: 13, marginTop: 0, marginBottom: 18, lineHeight: 1.5 }}>
        Pick 3 to 8 things you're into. We use both of your picks to filter the deck.
        {partnerInterests.length > 0
          ? <> {first} has already picked {partnerInterests.length}. The <span style={{ color: '#26161c' }}>⋆</span> shows overlap.</>
          : <> {first} hasn't picked yet. The deck still works.</>
        }
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 22 }}>
        {INTEREST_OPTIONS.map((opt) => {
          const on = picked.includes(opt.value);
          const overlap = partnerHas.has(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onToggle(opt.value)}
              style={{
                background: on ? '#d6392f' : 'var(--h-surface)',
                color: on ? '#fff' : 'var(--h-text)',
                border: `1px solid ${on ? '#d6392f' : 'var(--h-border)'}`,
                padding: '10px 16px',
                fontFamily: 'DM Sans, sans-serif',
                fontSize: 14,
                fontWeight: 500,
                borderRadius: 999,
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              {opt.label}{overlap && <span style={{ marginLeft: 6, color: on ? '#fff' : '#c4302a' }}>⋆</span>}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onSave}
        disabled={saving || picked.length === 0}
        style={{
          background: '#d6392f',
          color: '#fff',
          borderRadius: 999,
          border: 'none',
          padding: '14px 28px',
          fontFamily: 'DM Sans, system-ui, sans-serif',
          fontSize: 15,
          fontWeight: 600,
          cursor: picked.length === 0 ? 'not-allowed' : (saving ? 'wait' : 'pointer'),
          opacity: picked.length === 0 ? 0.4 : (saving ? 0.7 : 1),
          width: '100%',
        }}
      >
        {saving ? 'Saving…' : `Save ${picked.length || 0} and start swiping`}
      </button>
    </div>
  );
}

// ─── Swipe deck ─────────────────────────────────────────────────────────
function Deck({
  deck, idx, partnerName, onSwipe, onChangeInterests,
}: {
  deck: Activity[];
  idx: number;
  partnerName: string;
  onSwipe: (d: 'yes' | 'no') => void;
  onChangeInterests: () => void;
}) {
  const card = deck[idx];
  const remaining = deck.length - idx;

  if (!card) {
    return (
      <div style={{ background: 'var(--h-surface)', border: '1px solid var(--h-border)', borderRadius: 14, padding: 32, textAlign: 'center' }}>
        <h2 style={{ fontFamily: 'Inter, system-ui, sans-serif', fontSize: 24, color: 'var(--h-text)', margin: '0 0 10px 0' }}>You're through the deck.</h2>
        <p style={{ fontFamily: 'DM Sans, sans-serif', color: 'var(--h-text-dim)', fontSize: 14, lineHeight: 1.6, margin: '0 0 18px 0' }}>
          Want more options? Add some interests, or check back later for new events.
        </p>
        <button type="button" onClick={onChangeInterests} style={btnSecondary}>Change interests</button>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: 'var(--h-text-dim)' }}>
          {remaining} left
        </div>
        <button type="button" onClick={onChangeInterests} style={{ background: 'transparent', border: 'none', fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: '#c4302a', cursor: 'pointer' }}>
          Edit interests
        </button>
      </div>

      <ActivityCard card={card} />

      <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
        <button type="button" onClick={() => onSwipe('no')} style={{ ...btnSecondary, flex: 1 }}>
          Pass
        </button>
        <button type="button" onClick={() => onSwipe('yes')} style={{ ...btnPrimary, flex: 1 }}>
          I'm in
        </button>
      </div>
    </div>
  );
}

function ActivityCard({ card }: { card: Activity }) {
  return (
    <div style={{ background: 'var(--h-surface)', border: '1px solid var(--h-border)', borderRadius: 14, overflow: 'hidden', boxShadow: '0 12px 32px -16px rgba(240,82,75,0.25)' }}>
      {card.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.imageUrl} alt="" style={{ width: '100%', height: 240, objectFit: 'cover', display: 'block' }} />
      )}
      <div style={{ padding: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 8, flexWrap: 'wrap' }}>
          <span style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: '#26161c' }}>
            {card.category}{sourceBadge(card.source)}
          </span>
          {card.whenLabel && (
            <span style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 11, color: 'var(--h-text)', fontWeight: 600 }}>{card.whenLabel}</span>
          )}
        </div>
        <h3 style={{ fontFamily: 'Inter, system-ui, sans-serif', fontSize: 22, color: 'var(--h-text)', margin: '0 0 10px 0', lineHeight: 1.25 }}>
          {card.title}
        </h3>
        <p style={{ fontFamily: 'DM Sans, sans-serif', color: 'var(--h-text-dim)', fontSize: 14, lineHeight: 1.55, margin: '0 0 14px 0' }}>
          {card.blurb}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {card.venue && (
            <span style={{ background: 'var(--h-surface-2)', color: 'var(--h-accent)', padding: '4px 10px', borderRadius: 999, fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13 }}>
              {card.venue}
            </span>
          )}
          {card.tags.map((t) => (
            <span key={t} style={{ background: 'var(--h-surface-2)', color: 'var(--h-text-dim)', padding: '4px 10px', borderRadius: 999, fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13 }}>
              {t}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function CelebrateModal({ activity, partnerName, onClose }: { activity: Activity; partnerName: string; onClose: () => void }) {
  const first = partnerName.split(' ')[0];
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(38,22,28,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 }} onClick={onClose}>
      <div style={{ background: 'var(--h-surface)', borderRadius: 14, maxWidth: 440, width: '100%', padding: 28, textAlign: 'center', border: '2px solid #d6392f' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: '#26161c', marginBottom: 10 }}>
          You both said yes
        </div>
        <h2 style={{ fontFamily: 'Inter, system-ui, sans-serif', fontSize: 26, color: 'var(--h-text)', margin: '0 0 12px 0', lineHeight: 1.2 }}>
          {activity.title}
        </h2>
        <p style={{ fontFamily: 'DM Sans, sans-serif', color: 'var(--h-text-dim)', fontSize: 14, lineHeight: 1.6, margin: '0 0 22px 0' }}>
          You and {first} both want this. Message them and lock in the time.
        </p>
        <button type="button" onClick={onClose} style={btnPrimary}>Keep swiping</button>
      </div>
    </div>
  );
}

function sourceBadge(source: Activity['source']): string {
  switch (source) {
    case 'ticketmaster':    return ' · Live';
    case 'yelp':            return ' · Trending';
    case 'boston-calendar': return " · Editor's pick";
    default:                return '';
  }
}

function CenteredMsg({ text, tone }: { text: string; tone?: 'error' }) {
  return (
    <main style={{ minHeight: '100vh', background: 'var(--h-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem' }}>
      <p style={{ fontFamily: 'DM Sans, system-ui, sans-serif', fontSize: 13, color: tone === 'error' ? '#d94f3d' : 'var(--h-text-dim)' }}>{text}</p>
    </main>
  );
}

// ─── Inline button styles (shared) ───────────────────────────────────────
const btnPrimary: React.CSSProperties = {
  background: '#d6392f',
  color: '#fff',
  border: 'none',
  borderRadius: 999,
  padding: '16px 24px',
  fontFamily: 'DM Sans, system-ui, sans-serif',
  fontSize: 15,
  cursor: 'pointer',
  fontWeight: 600,
};
const btnSecondary: React.CSSProperties = {
  background: 'transparent',
  color: 'var(--h-text-dim)',
  border: '1px solid var(--h-border)',
  borderRadius: 999,
  padding: '16px 24px',
  fontFamily: 'DM Sans, system-ui, sans-serif',
  fontSize: 15,
  cursor: 'pointer',
  fontWeight: 600,
};
