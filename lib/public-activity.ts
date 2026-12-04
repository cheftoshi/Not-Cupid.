import { unstable_cache } from 'next/cache';
import { supabaseAdmin } from '@/lib/supabase';
import { metroOf } from '@/lib/quiz-data';
import { publicActivityLine } from '@/lib/public-activity-copy';

// Real, cached counts for public pages. Excludes test and deleted accounts and
// test plans. Read at most once an hour; any failure shows nothing rather than
// a guess.
async function readBostonActivity(): Promise<{ members: number | null; openPlans: number | null }> {
  try {
    const [users, plans] = await Promise.all([
      supabaseAdmin.from('users').select('zip')
        .is('deleted_at', null).not('is_test', 'is', true)
        .abortSignal(AbortSignal.timeout(3000)).limit(10000),
      supabaseAdmin.from('friend_activities').select('id', { count: 'exact', head: true })
        .eq('kind', 'event').eq('is_test', false).eq('metro', 'boston')
        .gt('expires_at', new Date().toISOString())
        .abortSignal(AbortSignal.timeout(3000)),
    ]);
    const members = users.error || !users.data
      ? null
      : users.data.filter((u: { zip: string | null }) => metroOf(u.zip) === 'boston').length;
    const openPlans = plans.error ? null : (plans.count ?? null);
    return { members, openPlans };
  } catch {
    return { members: null, openPlans: null };
  }
}

const cachedBostonActivity = unstable_cache(readBostonActivity, ['public-activity-boston-v1'], { revalidate: 3600 });

export async function bostonActivityLine(): Promise<string | null> {
  try {
    const { members, openPlans } = await cachedBostonActivity();
    return publicActivityLine('Boston', members, openPlans);
  } catch {
    return null;
  }
}
