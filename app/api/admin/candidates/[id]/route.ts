import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { CANDIDATE_STATUSES } from '@/lib/constants';
import { normalizeUSPhone } from '@/lib/phone';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** PATCH /api/admin/candidates/:id — edit a single candidate */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid candidate id');

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError('Invalid body');

  const update: Record<string, unknown> = {};

  if (body.full_name !== undefined) {
    const name = typeof body.full_name === 'string' ? body.full_name.trim() : '';
    if (!name) return jsonError('Full name cannot be empty');
    update.full_name = name.slice(0, 160);
  }

  if (body.phone_number !== undefined) {
    const phone = normalizeUSPhone(body.phone_number);
    if (!phone) return jsonError('Valid 10-digit US phone number is required');
    update.phone_number = phone;
  }

  if (body.email !== undefined) {
    update.email = typeof body.email === 'string' && body.email.trim() ? body.email.trim().slice(0, 160) : null;
  }

  if (body.visa_status !== undefined) {
    update.visa_status =
      typeof body.visa_status === 'string' && body.visa_status.trim() ? body.visa_status.trim().slice(0, 64) : null;
  }

  if (body.status !== undefined) {
    if (!(CANDIDATE_STATUSES as readonly string[]).includes(body.status)) return jsonError('Invalid status');
    update.status = body.status;
  }

  if (body.notes !== undefined) {
    update.notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 5000) : null;
  }

  if (body.assigned_to !== undefined) {
    if (body.assigned_to === null || body.assigned_to === '') {
      update.assigned_to = null;
    } else if (isUuid(body.assigned_to)) {
      update.assigned_to = body.assigned_to;
    } else {
      return jsonError('Invalid assigned_to');
    }
  }

  if (body.follow_up_at !== undefined) {
    if (body.follow_up_at === null || body.follow_up_at === '') {
      update.follow_up_at = null;
    } else {
      const d = new Date(body.follow_up_at);
      if (Number.isNaN(d.getTime())) return jsonError('Invalid follow_up_at');
      update.follow_up_at = d.toISOString();
    }
  }

  if (body.do_not_call !== undefined) {
    update.do_not_call = Boolean(body.do_not_call);
  }

  if (Object.keys(update).length === 0) return jsonError('Nothing to update');

  let { data, error } = await auth.supabase
    .from('candidates')
    .update(update)
    .eq('id', id)
    .select('*')
    .single();

  if (error?.code === 'PGRST204') {
    delete update.follow_up_at;
    delete update.do_not_call;
    if (Object.keys(update).length === 0) return NextResponse.json({ ok: true });
    ({ data, error } = await auth.supabase.from('candidates').update(update).eq('id', id).select('*').single());
  }

  if (error) {
    if (error.code === '23505') return jsonError('A lead with this phone number already exists', 409);
    return jsonError(error.message, 400);
  }

  return NextResponse.json({ candidate: data });
}
