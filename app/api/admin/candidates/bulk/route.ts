import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { planAssignments, type AssignmentMode } from '@/lib/assignment';
import { validateLeads, toCleanLead, type RawLead } from '@/lib/leads';
import { chunk, isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_ROWS = 10_000;

/**
 * POST /api/admin/candidates/bulk
 * { rows: RawLead[], assignment: { mode: 'round_robin' | 'rep' | 'none', rep_id?: string } }
 *
 * Re-validates every row server-side (E.164 normalization, dedupe within file and
 * against existing candidates), assigns, then inserts in chunks under the admin's RLS.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;
  const db = auth.supabase;

  const body = await req.json().catch(() => null);
  const rows = body?.rows as RawLead[] | undefined;
  const mode = (body?.assignment?.mode ?? 'none') as AssignmentMode;
  const repId = body?.assignment?.rep_id as string | undefined;

  if (!Array.isArray(rows) || rows.length === 0) return jsonError('No rows provided');
  if (rows.length > MAX_ROWS) return jsonError(`Maximum ${MAX_ROWS.toLocaleString()} rows per upload`);
  if (!['round_robin', 'rep', 'none'].includes(mode)) return jsonError('Invalid assignment mode');
  if (mode === 'rep' && !isUuid(repId)) return jsonError('rep_id is required');

  const sanitized: RawLead[] = rows.map((r) => ({
    full_name: String(r?.full_name ?? ''),
    phone_number: String(r?.phone_number ?? ''),
    email: String(r?.email ?? ''),
    visa_status: String(r?.visa_status ?? ''),
    notes: String(r?.notes ?? ''),
  }));

  const validated = validateLeads(sanitized);
  const valid = validated.filter((v) => v.errors.length === 0);
  const invalid = validated.length - valid.length;

  // Dedupe against existing candidates
  const existing = new Set<string>();
  for (const part of chunk(
    valid.map((v) => v.phone_number!),
    300,
  )) {
    const { data, error } = await db.from('candidates').select('phone_number').in('phone_number', part);
    if (error) return jsonError('Duplicate check failed', 500);
    data?.forEach((d) => existing.add(d.phone_number));
  }
  const fresh = valid.filter((v) => !existing.has(v.phone_number!));
  const duplicates = valid.length - fresh.length;

  if (fresh.length === 0) {
    return NextResponse.json({ inserted: 0, duplicates, invalid, perRep: {} });
  }

  const { assignees, error: planError } = await planAssignments(db, fresh.length, mode, repId);
  if (planError) return jsonError(planError);

  // Stagger created_at by +1ms per spreadsheet row so row 1 → row N ordering is deterministic in the rep's one-by-one queue.
  const baseMs = Date.now();
  const records = fresh.map((v, i) => ({
    ...toCleanLead(v),
    status: 'New',
    assigned_to: assignees[i],
    created_at: new Date(baseMs + i).toISOString(),
  }));

  let inserted = 0;
  const perRep: Record<string, number> = {};
  for (const part of chunk(records, 500)) {
    const { data, error } = await db
      .from('candidates')
      .upsert(part, { onConflict: 'phone_number', ignoreDuplicates: true })
      .select('assigned_to');
    if (error) {
      console.error('[candidates/bulk]', error);
      return jsonError(`Insert failed after ${inserted} rows: ${error.message}`, 500, { inserted });
    }
    inserted += data?.length ?? 0;
    data?.forEach((d) => {
      const k = d.assigned_to ?? 'unassigned';
      perRep[k] = (perRep[k] ?? 0) + 1;
    });
  }

  return NextResponse.json({
    inserted,
    duplicates: duplicates + (fresh.length - inserted),
    invalid,
    perRep,
  });
}
