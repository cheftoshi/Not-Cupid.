// GET /api/admin/feedback — recent app feedback drops, with who sent each.
import { NextResponse } from 'next/server';
import { getCurrentAdmin } from '@/lib/admin';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

// Legacy rows have no category column. These are literal labels, not proof
// that a row came from a system, or a decision about its moderation status.
function feedbackKind(body: string) {
  if (/^\[FRIEND SAFETY REPORT\](?:\s|$)/.test(body)) return 'safety-report';
  if (/^\[PENTEST-XSS-PROBE\](?:\s|$)/.test(body)) return 'security-test';
  return 'product-feedback';
}

function loadFailure() {
  console.error('admin/feedback: could not load feedback');
  return NextResponse.json({ error: 'Could not load feedback' }, { status: 500 });
}

export async function GET() {
  const admin = await getCurrentAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const { data: rows, error: feedbackError } = await supabaseAdmin
      .from('feedback')
      .select('id, user_id, body, created_at, replied_at, reply_body')
      .order('created_at', { ascending: false })
      .limit(200);
    if (feedbackError || !Array.isArray(rows)) return loadFailure();

    const ids = Array.from(new Set((rows ?? []).map((r: any) => r.user_id).filter(Boolean)));
    const { data: users, error: authorError } = ids.length
      ? await supabaseAdmin.from('users').select('id, name, email').in('id', ids)
      : { data: [] as any[], error: null };
    const byId = new Map((authorError ? [] : users ?? []).map((u: any) => [u.id, u]));

    const items = (rows ?? []).map((r: any) => {
      const u = r.user_id ? byId.get(r.user_id) : null;
      const kind = feedbackKind(r.body);
      return {
        id: r.id,
        kind,
        body: kind === 'security-test' ? null : r.body,
        authorUnavailable: Boolean(r.user_id && !u),
        created_at: r.created_at,
        replied_at: r.replied_at,
        reply_body: r.reply_body,
        user: u ? { name: u.name, email: u.email } : null,
      };
    });

    return NextResponse.json({ items, total: items.length });
  } catch {
    return loadFailure();
  }
}
