'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { signLabel } from '@/lib/astrology';
import styles from './pack.module.css';

type Friend = {
  otherId: string; name: string; age: number | null; photo_url: string | null;
  archetype: string | null; metro: string | null; sharedActivities: string[]; score: number | null;
  sunSign?: string | null;
  visiting?: boolean;
};
type Phase = 'loading' | 'ready' | 'opening' | 'revealed' | 'empty' | 'ghosted';

export default function PackClient({ firstName, pro }: { firstName: string; pro: boolean }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [openedCount, setOpenedCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [termsOk, setTermsOk] = useState(false);
  const trackedPaywall = useRef(false);
  useEffect(() => { try { if (localStorage.getItem('nc-friend-terms') === '1') setTermsOk(true); } catch { /* ignore */ } }, []);
  function agreeTerms() { setTermsOk(true); try { localStorage.setItem('nc-friend-terms', '1'); } catch { /* ignore */ } }

  // Pick someone from the pack → they get pinged that you chose them. When they
  // accept you back, you become connections.
  async function connectFriend(otherId: string) {
    if (!termsOk) return;
    setRequested((prev) => new Set(prev).add(otherId));
    try {
      const response = await fetch('/api/friend/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ candidateId: otherId }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'could not send that connection');
    } catch (error) {
      setRequested((prev) => {
        const next = new Set(prev);
        next.delete(otherId);
        return next;
      });
      setErr(error instanceof Error ? error.message : 'could not send that connection');
    }
  }

  async function load() {
    setErr('');
    try {
      const r = await fetch('/api/friend/pack');
      const d = await r.json();
      if (d.ghosted) { setPhase('ghosted'); return; }
      setOpenedCount(d.openedCount || 0);
      if (Array.isArray(d.sealed) && d.sealed.length > 0) { setFriends(d.sealed); setPhase('ready'); }
      else setPhase('empty');
    } catch { setErr('something glitched — try again'); setPhase('empty'); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (pro || trackedPaywall.current || !['revealed', 'empty'].includes(phase)) return;
    trackedPaywall.current = true;
    fetch('/api/monetization/view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product: 'friend_pack',
        surface: phase === 'revealed' ? 'friend_pack_revealed' : 'friend_pack_empty',
      }),
    }).catch(() => {});
  }, [phase, pro]);

  async function openPack() {
    if (phase !== 'ready') return;
    setPhase('opening');
    setErr('');
    try {
      const response = await fetch('/api/friend/pack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'open' }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'could not open this pack');
      setPhase('revealed');
    } catch (error) {
      setPhase('ready');
      setErr(error instanceof Error ? error.message : 'could not open this pack');
    }
  }

  // "Open another pack": free for All-Access (grant + reload), else $0.99 checkout.
  async function anotherPack() {
    setBusy(true); setErr('');
    try {
      if (pro) {
        const r = await fetch('/api/friend/pack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'grant' }) });
        const d = await r.json();
        if (!r.ok) { setErr(d.error || 'could not open a pack'); return; }
        if (!d.created) { setErr('no fresh friends to pack right now — check back soon'); return; }
        await load();
      } else {
        const r = await fetch('/api/friend/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
        const d = await r.json();
        if (d.url) window.location.href = d.url;
        else setErr(r.status === 503
          ? 'Payments are temporarily unavailable. Nothing was charged. Please try again later.'
          : d.error || 'checkout unavailable');
      }
    } catch { setErr('something glitched — try again'); }
    finally { setBusy(false); }
  }

  return (
    <div className={styles.stage}>
      <nav aria-label="Friend pack navigation" className={styles.nav}>
        <Link href="/friends?view=crew" className={styles.back}>Back to People</Link>
      </nav>

      {phase === 'loading' && <p role="status" className={styles.subtle}>Loading your pack…</p>}

      {phase === 'ghosted' && (
        <section className={styles.panel}>
          <h1 className={styles.headline}>Matching is paused</h1>
          <p className={styles.subtle}>You can return to Friends when you’re ready.</p>
          <Link href="/friends" className={styles.cta}>Back to Friends</Link>
        </section>
      )}

      {(phase === 'ready' || phase === 'opening') && (
        <section className={styles.panel}>
          <h1 className={styles.headline}>Your weekly pack</h1>
          <p className={styles.subtle}>{firstName}, you have {friends.length} {friends.length === 1 ? 'person' : 'people'} to meet.</p>
          <button type="button" className={styles.cta} onClick={openPack} aria-disabled={phase === 'opening'} aria-label="Open your friendship pack">
            {phase === 'opening' ? 'Opening…' : 'Open your friendship pack'}
          </button>
          {err && <p role="alert" className={styles.error}>{err}</p>}
        </section>
      )}

      {phase === 'revealed' && (
        <div className={styles.reveal}>
          <h1 className={styles.headline}>Meet your people</h1>
          <p className={styles.subtle}>Send a request. It becomes a connection if they accept.</p>
          {!termsOk && (
            <label className={styles.terms}>
              <input type="checkbox" checked={termsOk} onChange={agreeTerms} style={{ width: 17, height: 17, marginTop: '0.1rem', flexShrink: 0 }} />
              <span>
                I agree to the <a href="/terms">terms</a> and <a href="/safety">community guidelines</a> before connecting.
              </span>
            </label>
          )}
          <div className={styles.cardGrid}>
            {friends.map((f) => (
                <article key={f.otherId} className={styles.fcard}>
                  {f.photo_url
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={f.photo_url} alt="" className={styles.fphoto} />
                    : <div aria-hidden="true" className={styles.fphotoEmpty}>{(f.name || '?').charAt(0)}</div>}
                  <h2 className={styles.fname}>{(f.name || 'friend').split(' ')[0]}{f.age ? `, ${f.age}` : ''}</h2>
                  {f.archetype && <div className={styles.farch}>{f.archetype}</div>}
                  {f.sunSign && <div className={styles.farch}>{signLabel(f.sunSign)}</div>}
                  {f.metro && <div className={styles.farch}>{f.visiting ? `Visiting ${f.metro}` : f.metro}</div>}
                  {f.sharedActivities.length > 0 && (
                    <div className={styles.fshared}>Both into {f.sharedActivities.slice(0, 2).join(' · ')}</div>
                  )}
                  {requested.has(f.otherId)
                    ? <div className={styles.requestSent}>Request sent</div>
                    : <button onClick={() => connectFriend(f.otherId)} disabled={!termsOk} className={styles.connect}>Connect</button>}
                </article>
            ))}
          </div>
          <div className={styles.actions}>
            <Link href="/friends?view=crew" className={styles.secondary}>Go to People</Link>
            <button type="button" onClick={anotherPack} disabled={busy} className={styles.secondary}>
              {busy ? 'Working…' : pro ? 'Open another pack (free)' : 'Open another pack ($0.99)'}
            </button>
            {err && <p role="alert" className={styles.error}>{err}</p>}
          </div>
        </div>
      )}

      {phase === 'empty' && (
        <section className={styles.panel}>
          <h1 className={styles.headline}>No unopened packs</h1>
          <p className={styles.subtle}>{openedCount > 0
            ? 'You already opened your current pack.'
            : 'Your first pack isn’t ready. Check back or request a new one.'}</p>
          <button type="button" onClick={anotherPack} disabled={busy} className={styles.cta}>
            {busy ? 'Working…' : pro ? 'Open a pack (free)' : 'Open a pack ($0.99)'}
          </button>
          {!pro && <Link href="/pro" className={styles.secondary}>Pro: unlimited packs ($3.99/month)</Link>}
          {err && <p role="alert" className={styles.error}>{err}</p>}
        </section>
      )}
    </div>
  );
}
