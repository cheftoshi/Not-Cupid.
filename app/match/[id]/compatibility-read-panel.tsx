'use client';

import { useState } from 'react';
import { fetchWithTimeout, parseResponse } from '@/lib/fetch-helpers';
import { trackLoveEvent } from '@/lib/love-events-client';

type CompatibilityRead = {
  headline: string;
  overview: string;
  traits: Array<{ key: string; label: string; candidateBand: string; pairDynamic: string }>;
  strengths: string[];
  watchouts: string[];
  firstDateIdea: string;
  source: 'ai' | 'curated';
  disclosure: string;
};

export default function CompatibilityReadPanel({ candidateId, firstName }: { candidateId: string; firstName: string }) {
  const [read, setRead] = useState<CompatibilityRead | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function openRead() {
    if (loading || read) return;
    setLoading(true);
    setError('');
    trackLoveEvent('compatibility_read_requested', { candidateId });
    try {
      const response = await fetchWithTimeout(`/api/love/compatibility-read/${encodeURIComponent(candidateId)}`, {}, 30_000);
      const data = await parseResponse<any>(response);
      if (!response.ok || !data.read) throw new Error(data.error || 'Compatibility read unavailable.');
      setRead(data.read);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Compatibility read unavailable.');
    } finally {
      setLoading(false);
    }
  }

  if (!read) {
    return (
      <div style={{ display: 'grid', gap: '0.55rem', padding: '0.8rem', border: '1px solid rgba(38,22,28,0.24)', borderRadius: 12, background: 'rgba(240,82,75,0.05)' }}>
        <span style={kicker}>AI and HEXACO · Yours to keep</span>
        <strong style={{ fontFamily: 'Inter, system-ui, sans-serif', fontStyle: 'normal', fontSize: '0.96rem' }}>Your private compatibility read with {firstName}</strong>
        <p style={{ margin: 0, color: 'var(--h-text-dim)', fontSize: '0.875rem', lineHeight: 1.5 }}>Six broad personality signals, pair dynamics, and a first-date angle. Raw answers and exact scores stay private.</p>
        {error && <p role="alert" style={{ margin: 0, color: '#b42318', fontSize: '0.8125rem' }}>{error}</p>}
        <button type="button" onClick={openRead} disabled={loading} style={button}>
          {loading ? 'AI Connect Coach is reading…' : 'Open compatibility read'}
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '0.7rem', padding: '0.8rem', border: '1px solid rgba(38,22,28,0.24)', borderRadius: 12, background: 'rgba(240,82,75,0.05)' }}>
      <span style={kicker}>{read.source === 'ai' ? 'AI-personalized compatibility read' : 'Curated compatibility read'}</span>
      <strong style={{ fontFamily: 'Inter, system-ui, sans-serif', fontStyle: 'normal', fontSize: '1rem' }}>{read.headline}</strong>
      <p style={copy}>{read.overview}</p>
      <div style={{ display: 'grid', gap: '0.4rem' }}>
        {read.traits.map((trait) => (
          <div key={trait.key} style={{ padding: '0.58rem', border: '1px solid var(--h-border)', borderRadius: 10, background: 'var(--h-surface)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'baseline' }}>
              <strong style={{ fontSize: '0.875rem' }}>{trait.label}</strong>
              <span style={{ ...kicker, fontSize: '0.75rem', fontWeight: 500, color: 'var(--h-text-dim)', textAlign: 'right' }}>{firstName}: {trait.candidateBand}</span>
            </div>
            <p style={{ ...copy, marginTop: '0.25rem', fontSize: '0.8125rem' }}>{trait.pairDynamic}</p>
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gap: '0.4rem' }}>
        <span style={kicker}>Potential strengths</span>
        {read.strengths.map((item) => <p key={item} style={copy}>{item}</p>)}
        <span style={{ ...kicker, marginTop: '0.25rem' }}>Worth asking about</span>
        {read.watchouts.map((item) => <p key={item} style={copy}>{item}</p>)}
      </div>
      <div style={{ padding: '0.65rem', borderRadius: 10, background: 'rgba(240,82,75,0.08)' }}>
        <span style={{ ...kicker, color: '#c4302a' }}>First-date angle</span>
        <p style={{ ...copy, marginTop: '0.3rem' }}>{read.firstDateIdea}</p>
      </div>
      <small style={{ color: 'var(--h-text-faint)', fontSize: '0.75rem', lineHeight: 1.45 }}>{read.disclosure}</small>
    </div>
  );
}

const kicker: React.CSSProperties = {
  color: '#26161c', fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.8125rem',
  fontWeight: 600,
};
const copy: React.CSSProperties = { margin: 0, color: 'var(--h-text-dim)', fontSize: '0.875rem', lineHeight: 1.48 };
const button: React.CSSProperties = {
  minHeight: 44, border: 0, borderRadius: 999, background: '#d6392f', color: '#fff',
  fontFamily: "'Inter', system-ui, sans-serif", fontSize: '0.9375rem', fontWeight: 600,
  cursor: 'pointer',
};

