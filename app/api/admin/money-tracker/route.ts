import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createFinanceEntry, listFinanceEntries, validateFinanceInput } from '@/lib/money-tracker';
import type { FinanceEntry } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/money-tracker — list all finance entries (Admin only) */
export async function GET() {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  try {
    const entries = await listFinanceEntries();
    return NextResponse.json({ entries }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[money-tracker:list]', err);
    return jsonError('Failed to load transactions', 500);
  }
}

/** POST /api/admin/money-tracker — create a revenue or expense entry (Admin only) */
export async function POST(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError('Invalid request body');

  const parsed = validateFinanceInput(body, false);
  if (!parsed.ok) return jsonError(parsed.error, 400);

  try {
    const entry = await createFinanceEntry(parsed.value as Omit<FinanceEntry, 'id' | 'created_at'>);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    console.error('[money-tracker:create]', err);
    return jsonError(err instanceof Error ? err.message : 'Failed to create entry', 500);
  }
}
