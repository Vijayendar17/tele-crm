import 'server-only';
import { createAdminClient } from './supabase/admin';

export interface Faq {
  id: string;
  question: string;
  answer: string;
}

/** Call only after checking the signed-in user's role. */
export async function listFaqs(): Promise<{ faqs: Faq[]; loadFailed: boolean }> {
  const { data, error } = await createAdminClient()
    .from('lead_faqs')
    .select('id, question, answer')
    .order('created_at', { ascending: true });
  if (error) console.error('[faqs] load failed', error.message);
  return { faqs: (data ?? []) as Faq[], loadFailed: Boolean(error) };
}

export function parseFaq(body: unknown): { question: string; answer: string } | null {
  const b = body as { question?: unknown; answer?: unknown } | null;
  const question = typeof b?.question === 'string' ? b.question.trim().slice(0, 500) : '';
  const answer = typeof b?.answer === 'string' ? b.answer.trim().slice(0, 5000) : '';
  return question ? { question, answer } : null;
}
