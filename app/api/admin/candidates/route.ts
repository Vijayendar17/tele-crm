import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { planAssignments, type AssignmentMode } from '@/lib/assignment';
import { CANDIDATE_STATUSES } from '@/lib/constants';
import { normalizeUSPhone } from '@/lib/phone';
import { chunk, isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/admin/candidates — create a single candidate */
export async function POST(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const fullName = typeof body?.full_name === 'string' ? body.full_name.trim() : '';
  if (!fullName) return jsonError('Full name is required');

  const phone = normalizeUSPhone(body?.phone_number);
  if (!phone) return jsonError('Valid 10-digit US phone number is required');

  const status = typeof body?.status === 'string' && (CANDIDATE_STATUSES as readonly string[]).includes(body.status)
    ? body.status
    : 'New';

  const assignedTo = body?.assigned_to === null || body?.assigned_to === ''
    ? null
    : isUuid(body?.assigned_to)
      ? body.assigned_to
      : undefined;
  if (assignedTo === undefined) return jsonError('Invalid assigned_to');

  const followUpAt =
    typeof body?.follow_up_at === 'string' && body.follow_up_at.trim()
      ? new Date(body.follow_up_at).toISOString()
      : null;

  const baseRow = {
    full_name: fullName.slice(0, 160),
    phone_number: phone,
    email: typeof body?.email === 'string' && body.email.trim() ? body.email.trim().slice(0, 160) : null,
    visa_status: typeof body?.visa_status === 'string' && body.visa_status.trim() ? body.visa_status.trim().slice(0, 64) : null,
    status,
    notes: typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 5000) : null,
    assigned_to: assignedTo,
  };

  let { data, error } = await auth.supabase
    .from('candidates')
    .insert({ ...baseRow, follow_up_at: followUpAt, do_not_call: Boolean(body?.do_not_call) })
    .select('*')
    .single();

  if (error?.code === 'PGRST204') {
    ({ data, error } = await auth.supabase.from('candidates').insert(baseRow).select('*').single());
  }

  if (error) {
    if (error.code === '23505') return jsonError('A lead with this phone number already exists', 409);
    return jsonError(error.message, 400);
  }
  return NextResponse.json({ candidate: data }, { status: 201 });
}

function parseIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 5000) return null;
  return value.every(isUuid) ? (value as string[]) : null;
}

/**
 * PATCH /api/admin/candidates
 * { ids: string[], assignment?: { mode, rep_id? }, status?: CandidateStatus }
 * Bulk re-assign (specific rep / round-robin / unassign) and/or bulk status change.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;
  const db = auth.supabase;

  const body = await req.json().catch(() => null);
  const ids = parseIds(body?.ids);
  if (!ids) return jsonError('ids must be a non-empty array of UUIDs');

  let updated = 0;

  if (body?.status !== undefined) {
    if (!(CANDIDATE_STATUSES as readonly string[]).includes(body.status)) return jsonError('Invalid status');
    for (const part of chunk(ids, 500)) {
      const { error, count } = await db
        .from('candidates')
        .update({ status: body.status }, { count: 'exact' })
        .in('id', part);
      if (error) return jsonError(error.message, 500);
      updated = Math.max(updated, count ?? 0);
    }
  }

  if (body?.assignment) {
    const mode = body.assignment.mode as AssignmentMode;
    if (!['round_robin', 'rep', 'none'].includes(mode)) return jsonError('Invalid assignment mode');
    const { assignees, error } = await planAssignments(db, ids.length, mode, body.assignment.rep_id);
    if (error) return jsonError(error);

    // Group ids by assignee to minimise round trips.
    const groups = new Map<string | null, string[]>();
    ids.forEach((id, i) => {
      const k = assignees[i] ?? null;
      groups.set(k, [...(groups.get(k) ?? []), id]);
    });
    let total = 0;
    for (const [assignee, groupIds] of groups) {
      for (const part of chunk(groupIds, 500)) {
        const { error: upErr, count } = await db
          .from('candidates')
          .update({ assigned_to: assignee }, { count: 'exact' })
          .in('id', part);
        if (upErr) return jsonError(upErr.message, 500);
        total += count ?? 0;
      }
    }
    updated = Math.max(updated, total);
  }

  return NextResponse.json({ updated });
}

/** DELETE /api/admin/candidates  { ids: string[] } */
export async function DELETE(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const ids = parseIds(body?.ids);
  if (!ids) return jsonError('ids must be a non-empty array of UUIDs');

  let deleted = 0;
  for (const part of chunk(ids, 500)) {
    const { error, count } = await auth.supabase.from('candidates').delete({ count: 'exact' }).in('id', part);
    if (error) return jsonError(error.message, 500);
    deleted += count ?? 0;
  }
  return NextResponse.json({ deleted });
}
