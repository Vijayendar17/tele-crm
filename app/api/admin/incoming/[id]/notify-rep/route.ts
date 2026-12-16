import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { notifyRepAboutIncomingCall } from '@/lib/incoming-notify';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/admin/incoming/:id/notify-rep: admin emails the lead's rep about this call. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');

  const r = await notifyRepAboutIncomingCall(createAdminClient(), id, { force: true });
  if (!r.ok) return jsonError(r.reason, r.status);
  return NextResponse.json({ sent: true, to: r.to });
}
