import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { deleteFinanceEntry, updateFinanceEntry, validateFinanceInput } from '@/lib/money-tracker';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** PATCH /api/admin/money-tracker/:id — update a finance entry (Admin only) */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid transaction id');

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError('Invalid request body');

  const parsed = validateFinanceInput(body, true);
  if (!parsed.ok) return jsonError(parsed.error, 400);
  if (Object.keys(parsed.value).length === 0) return jsonError('Nothing to update');

  try {
    const entry = await updateFinanceEntry(id, parsed.value);
    if (!entry) return jsonError('Transaction not found', 404);
    return NextResponse.json({ entry });
  } catch (err) {
    console.error('[money-tracker:update]', err);
    return jsonError(err instanceof Error ? err.message : 'Failed to update entry', 500);
  }
}

/** DELETE /api/admin/money-tracker/:id — delete a finance entry (Admin only) */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid transaction id');

  try {
    const ok = await deleteFinanceEntry(id);
    if (!ok) return jsonError('Transaction not found', 404);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error('[money-tracker:delete]', err);
    return jsonError(err instanceof Error ? err.message : 'Failed to delete entry', 500);
  }
}
