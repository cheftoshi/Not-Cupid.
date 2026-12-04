'use client';

import { usePathname } from 'next/navigation';
import CorpFooter from './corp-footer';

// One permanent footer for the whole app — mounted once in the root layout.
// Hidden on the few intentionally-dark/immersive surfaces that carry their own
// footer (the cinematic friend-pack page + the dark /pro sales page), and the
// quiz, where a footer under the form reads as a distraction.
const HIDE = ['/hub', '/friends/pack', '/pro', '/match', '/quiz'];

export default function SiteFooter() {
  const pathname = usePathname() || '';
  if (HIDE.some((h) => pathname === h || pathname.startsWith(h + '/'))) return null;
  return <div className="siteFooterShell"><CorpFooter /></div>;
}
