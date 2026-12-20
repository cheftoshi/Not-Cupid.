'use client';

import { useState } from 'react';
import h from './friend-home.module.css';

export default function FriendInvite() {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [manual, setManual] = useState(false);
  const [status, setStatus] = useState('');

  const prepareInvite = async () => {
    setLoading(true);
    setStatus('');
    try {
      const response = await fetch('/api/invite', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || typeof data.url !== 'string' || !data.url) throw new Error();
      setUrl(data.url);
      setCanShare(typeof navigator.share === 'function');
      setStatus('Your invite link is ready.');
    } catch {
      setStatus('Couldn’t load your invite link. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const share = async () => {
    if (!url) return;
    setStatus('');
    try {
      // The link is ready before the click, so Safari gets an immediate tap.
      await navigator.share({ title: 'Join me on NotCupid', text: 'Come hang on NotCupid.', url });
    } catch (error) {
      if ((error as { name?: string } | null)?.name === 'AbortError') return;
      setStatus('Couldn’t open sharing. You can copy the link instead.');
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setManual(false);
      setStatus('Invite link copied.');
    } catch {
      setManual(true);
      setStatus('Copy didn’t work. You can select and copy the link below.');
    }
  };

  return (
    <section className={h.invite} aria-labelledby="fh-invite">
      <div><h2 id="fh-invite">Bring a friend</h2><p>You both get an extra friend pack when they join.</p></div>
      <div className={h.inviteControls}>
        {url ? <>
          {canShare && <button type="button" onClick={share} className={h.secondary}>Share invite</button>}
          <button type="button" onClick={copy} className={h.secondary}>Copy link</button>
        </> : (
          <button type="button" onClick={prepareInvite} disabled={loading} className={h.secondary}>
            {loading ? 'Getting link…' : 'Get invite link'}
          </button>
        )}
      </div>
      <div className={h.inviteStatus} role="status">{status}</div>
      {manual && url && (
        <input className={h.inviteLink} aria-label="Your invite link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
      )}
    </section>
  );
}
