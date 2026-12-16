import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f-]{36}$/i;
const id = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null);

/** GET /api/admin/pipeline-sheet — custom columns and rows (Admin only) */
export async function GET() {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;
  const { supabase } = auth;
  const [f, r] = await Promise.all([
    supabase.from('pipeline_fields').select('id, name, position').order('position').order('created_at'),
    supabase.from('pipeline_rows').select('id, data, position').order('position').order('created_at'),
  ]);
  if (f.error || r.error) {
    console.error('[pipeline-sheet:list]', f.error ?? r.error);
    return jsonError('Could not load the sheet. Has supabase/pipeline_sheet.sql been run?', 500);
  }
  return NextResponse.json({ fields: f.data, rows: r.data }, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * POST /api/admin/pipeline-sheet — one action per call:
 *   { action: 'add_field', name } | { action: 'rename_field', id, name } | { action: 'delete_field', id }
 *   { action: 'add_row' } | { action: 'delete_row', id } | { action: 'set_cell', row, field, value }
 */
export async function POST(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;
  const { supabase } = auth;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError('Invalid request body');
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';

  let error: { message: string } | null = null;
  let result: unknown = null;

  switch (body.action) {
    case 'add_field': {
      if (!name) return jsonError('Column name is required');
      const { count } = await supabase.from('pipeline_fields').select('id', { count: 'exact', head: true });
      ({ data: result, error } = await supabase
        .from('pipeline_fields')
        .insert({ name, position: count ?? 0 })
        .select('id, name, position')
        .single());
      break;
    }
    case 'rename_field': {
      if (!id(body.id) || !name) return jsonError('Invalid column');
      ({ error } = await supabase.from('pipeline_fields').update({ name }).eq('id', body.id));
      break;
    }
    case 'delete_field': {
      if (!id(body.id)) return jsonError('Invalid column');
      ({ error } = await supabase.rpc('delete_pipeline_field', { p_field: body.id }));
      break;
    }
    case 'add_row': {
      const { count } = await supabase.from('pipeline_rows').select('id', { count: 'exact', head: true });
      ({ data: result, error } = await supabase
        .from('pipeline_rows')
        .insert({ position: count ?? 0 })
        .select('id, data, position')
        .single());
      break;
    }
    case 'delete_row': {
      if (!id(body.id)) return jsonError('Invalid row');
      ({ error } = await supabase.from('pipeline_rows').delete().eq('id', body.id));
      break;
    }
    case 'set_cell': {
      if (!id(body.row) || !id(body.field)) return jsonError('Invalid cell');
      const value = typeof body.value === 'string' ? body.value.slice(0, 2000) : '';
      ({ error } = await supabase.rpc('set_pipeline_cell', { p_row: body.row, p_field: body.field, p_value: value }));
      break;
    }
    default:
      return jsonError('Unknown action');
  }

  if (error) {
    console.error('[pipeline-sheet]', body.action, error);
    return jsonError('Could not save the change', 500);
  }
  return NextResponse.json({ ok: true, result });
}
