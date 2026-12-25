import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanDesign, cleanPlain } from './email-templates';

/**
 * A rep's saved wording (table from supabase/email_templates.sql).
 * If the table is missing, sending still works with the standard wording.
 */
export async function loadRepTemplates(db: SupabaseClient, repId: string) {
  const { data, error } = await db.from('email_templates').select('plain, design').eq('rep_id', repId).maybeSingle();
  if (error) console.error('[email-template] load failed', error.message);
  return { available: !error, plain: cleanPlain(data?.plain), design: cleanDesign(data?.design) };
}
