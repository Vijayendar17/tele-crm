'use client';

import { useState } from 'react';
import { Mail, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

/**
 * Send the branded company email (default) or edit the wording first.
 * The lead's address stays on the server; it is never loaded here.
 */
export function IntroEmailActions({ leadId, disabled }: { leadId: string; disabled?: boolean }) {
  const toast = useToast();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [editing, setEditing] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  async function send(custom?: { subject: string; body: string }) {
    setState('sending');
    try {
      const res = await fetch(`/api/leads/${leadId}/send-intro`, {
        method: 'POST',
        headers: custom ? { 'Content-Type': 'application/json' } : undefined,
        body: custom ? JSON.stringify(custom) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not send the email');
      setState('sent');
      setEditing(false);
      toast('Email sent', 'success');
    } catch (err) {
      setState('idle');
      toast(err instanceof Error ? err.message : 'Could not send the email', 'error');
    }
  }

  async function openEditor() {
    setLoadingDraft(true);
    try {
      const res = await fetch(`/api/leads/${leadId}/send-intro`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not load the draft');
      setSubject(data.subject);
      setBody(data.body);
      setEditing(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load the draft', 'error');
    } finally {
      setLoadingDraft(false);
    }
  }

  const off = disabled || state === 'sending' || state === 'sent';
  return (
    <>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => send()} loading={state === 'sending'} disabled={off}>
          <Mail className="h-3.5 w-3.5" /> {state === 'sent' ? 'Sent' : 'Send email'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={openEditor} loading={loadingDraft} disabled={off}>
          <Pencil className="h-3.5 w-3.5" /> Edit
        </Button>
      </div>
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit email before sending">
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            This sends your wording as a simple personal email instead of the designed company email. The lead&apos;s
            address is added automatically.
          </p>
          <div>
            <label className="label">Subject</label>
            <input className="field" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div>
            <label className="label">Message</label>
            <textarea className="field min-h-[220px]" value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={state === 'sending'}
              disabled={!subject.trim() || !body.trim()}
              onClick={() => send({ subject, body })}
            >
              Send edited email
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
