// Pure copy for the public "real activity" line. Kept separate from the
// database read so it can be unit tested without Supabase.
//
// Rules: only real counts, rounded DOWN to a round number (never up), and
// nothing at all below a floor, so a small or empty city never shows a
// number that reads as an invented crowd.
export const PUBLIC_MEMBER_FLOOR = 100;
export const PUBLIC_PLAN_FLOOR = 3;

export function roundDownForDisplay(n: number): number {
  if (n >= 1000) return Math.floor(n / 100) * 100;
  return Math.floor(n / 10) * 10;
}

export function publicActivityLine(
  city: string,
  members: number | null | undefined,
  openPlans: number | null | undefined,
): string | null {
  const parts: string[] = [];
  if (typeof members === 'number' && Number.isFinite(members) && members >= PUBLIC_MEMBER_FLOOR) {
    parts.push(`${roundDownForDisplay(members).toLocaleString('en-US')}+ people in ${city} have joined`);
  }
  if (parts.length && typeof openPlans === 'number' && Number.isFinite(openPlans) && openPlans >= PUBLIC_PLAN_FLOOR) {
    parts.push(`${openPlans} open plans right now`);
  }
  return parts.length ? parts.join(' · ') : null;
}
