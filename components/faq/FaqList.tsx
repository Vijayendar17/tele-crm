'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MessageCircleQuestion, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import type { Faq } from '@/lib/faqs';

/** Common lead questions. Admins can add, edit and delete; reps can only read and search. */
export function FaqList({ faqs, loadFailed, canEdit }: { faqs: Faq[]; loadFailed: boolean; canEdit?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<{ id: string | null; question: string; answer: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const q = query.trim().toLowerCase();
  const shown = faqs.filter((f) => !q || `${f.question} ${f.answer}`.toLowerCase().includes(q));

  async function call(url: string, method: string, body?: unknown) {
    setSaving(true);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong');
      setForm(null);
      router.refresh();
      toast(method === 'DELETE' ? 'Question deleted' : 'Question saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Something went wrong', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loadFailed) {
    return <p className="text-sm text-rose-300">Could not load questions. Make sure supabase/lead_faqs.sql has been run.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            className="field !pl-9"
            placeholder="Search questions and answers…"
            aria-label="Search questions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {canEdit && (
          <Button variant="primary" onClick={() => setForm({ id: null, question: '', answer: '' })}>
            <Plus className="h-4 w-4" /> Add question
          </Button>
        )}
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={<MessageCircleQuestion className="h-5 w-5" />}
          title={faqs.length ? 'No matching questions' : 'No questions yet'}
          description={
            faqs.length
              ? 'Try a different word.'
              : canEdit
                ? 'Add the questions leads ask most, with the answer reps should give.'
                : 'Your admin has not added any questions yet.'
          }
        />
      ) : (
        <Card className="divide-y divide-white/[0.05]">
          {shown.map((f) => (
            <div key={f.id} className="flex items-start gap-3 px-4 py-4">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium text-slate-100">{f.question}</p>
                {f.answer && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-400">{f.answer}</p>}
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" variant="ghost" aria-label="Edit question" onClick={() => setForm(f)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Delete question"
                    disabled={saving}
                    onClick={() => window.confirm('Delete this question?') && call(`/api/admin/faqs/${f.id}`, 'DELETE')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      <Modal open={Boolean(form)} onClose={() => setForm(null)} title={form?.id ? 'Edit question' : 'Add question'} className="max-w-xl">
        {form && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              call(form.id ? `/api/admin/faqs/${form.id}` : '/api/admin/faqs', form.id ? 'PATCH' : 'POST', form);
            }}
          >
            <div>
              <label className="label">Question</label>
              <input className="field" value={form.question} maxLength={500} autoFocus onChange={(e) => setForm({ ...form, question: e.target.value })} />
            </div>
            <div>
              <label className="label">Answer (optional)</label>
              <textarea className="field min-h-[160px]" value={form.answer} maxLength={5000} onChange={(e) => setForm({ ...form, answer: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setForm(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving} disabled={!form.question.trim()}>
                Save
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
