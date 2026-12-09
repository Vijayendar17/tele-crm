import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { CALL_STATUSES, TERMINAL_CALL_STATUSES, type CallStatus } from '@/lib/constants';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PATCH /api/call-logs/:id
 * Client-side call progress (status, duration, provider leg id) for the
 * rep's OWN call log. Only whitelisted fields are accepted; recording columns can
 * never be written from here. Webhook data (authoritative) is never overwritten.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole('sales');
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');

  const body = (await req.json().catch(() => null)) as {
    call_status?: string;
    duration_seconds?: number;
    telnyx_call_control_id?: string;
    answered?: boolean;
    disposition?: string | null;
    notes?: string | null;
  } | null;
  if (!body) return jsonError('Invalid body');

  const admin = createAdminClient();
  const { data: log } = await admin
    .from('call_logs')
    .select('id, sales_rep_id, call_status, duration_seconds, telnyx_call_control_id, answered_at, ended_at')
    .eq('id', id)
    .eq('sales_rep_id', auth.user.id)
    .maybeSingle();
  if (!log) return jsonError('Not found', 404);

  const update: Record<string, unknown> = {};

  const status = body.call_status as CallStatus | undefined;
  if (status && (CALL_STATUSES as readonly string[]).includes(status)) {
    const alreadyFinal = !!log.ended_at || TERMINAL_CALL_STATUSES.includes(log.call_status as CallStatus);
    if (!alreadyFinal) update.call_status = status;
  }

  if (body.answered && !log.answered_at) update.answered_at = new Date().toISOString();

  if (
    typeof body.duration_seconds === 'number' &&
    Number.isFinite(body.duration_seconds) &&
    body.duration_seconds >= 0 &&
    body.duration_seconds < 6 * 3600 &&
    log.duration_seconds === null
  ) {
    update.duration_seconds = Math.round(body.duration_seconds);
  }

  if (
    typeof body.telnyx_call_control_id === 'string' &&
    body.telnyx_call_control_id.length > 0 &&
    body.telnyx_call_control_id.length < 256 &&
    !log.telnyx_call_control_id
  ) {
    update.telnyx_call_control_id = body.telnyx_call_control_id;
  }

  if (body.disposition !== undefined) {
    update.disposition =
      typeof body.disposition === 'string' && body.disposition.trim()
        ? body.disposition.trim().slice(0, 64)
        : null;
  }

  if (body.notes !== undefined) {
    update.notes =
      typeof body.notes === 'string' && body.notes.trim()
        ? body.notes.trim().slice(0, 2000)
        : null;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ ok: true, updated: false });
  }

  let { error } = await admin.from('call_logs').update(update).eq('id', id);
  if (error?.code === 'PGRST204') {
    delete update.disposition;
    delete update.notes;
    if (Object.keys(update).length === 0) return NextResponse.json({ ok: true, updated: false });
    ({ error } = await admin.from('call_logs').update(update).eq('id', id));
  }
  if (error) {
    // Unique violation on telnyx_call_control_id → webhook already linked another row; ignore it.
    if (error.code === '23505' && 'telnyx_call_control_id' in update) {
      delete update.telnyx_call_control_id;
      if (Object.keys(update).length) await admin.from('call_logs').update(update).eq('id', id);
    } else {
      console.error('[call-logs:patch]', error);
      return jsonError('Update failed', 500);
    }
  }
  return NextResponse.json({ ok: true, updated: true });
}
