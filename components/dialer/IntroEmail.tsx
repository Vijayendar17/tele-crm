'use client';

import { useRef, useState } from 'react';
import { Bold, Italic, LayoutTemplate, Link2, List, Mail, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

type Kind = 'plain' | 'design';
type Draft = Record<string, string>;
type Editor = {
  plain: Draft;
  design: Draft;
  saved: Record<Kind, boolean>;
  canSave: boolean;
};

const FIELDS: Record<Kind, { key: string; label: string }[]> = {
  plain: [
    { key: 'subject', label: 'Subject' },
    { key: 'body', label: 'Message' },
  ],
  design: [
    { key: 'subject', label: 'Subject' },
    { key: 'headline', label: 'Headline' },
    { key: 'highlight', label: 'Highlighted line' },
    { key: 'intro', label: 'Intro message' },
    { key: 'button', label: 'Button text' },
  ],
};

async function request(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong');
  return data;
}

/**
 * Send the intro email (plain or designed), or edit the wording first.
 * The lead's address stays on the server; it is never loaded here.
 */
export function IntroEmailActions({ leadId, disabled }: { leadId: string; disabled?: boolean }) {
  const toast = useToast();
  const url = `/api/leads/${leadId}/send-intro`;
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [busy, setBusy] = useState<'open' | 'save' | 'preview' | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [kind, setKind] = useState<Kind>('plain');
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  const fail = (err: unknown) => toast(err instanceof Error ? err.message : 'Something went wrong', 'error');

  async function send(payload: { kind: Kind; draft?: Draft }) {
    setState('sending');
    try {
      await request(url, 'POST', payload);
      setState('sent');
      setEditor(null);
      toast('Email sent', 'success');
    } catch (err) {
      setState('idle');
      fail(err);
    }
  }

  async function run(task: NonNullable<typeof busy>, work: () => Promise<void>) {
    setBusy(task);
    try {
      await work();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  const openEditor = () =>
    run('open', async () => {
      setPreview(null);
      setEditor(await request(url, 'GET'));
    });

  const showPreview = () =>
    run('preview', async () => setPreview(await request(url, 'POST', { kind, draft: editor![kind], preview: true })));

  const saveTemplate = (draft: Draft | null) =>
    run('save', async () => {
      await request('/api/email-template', 'PUT', { kind, draft });
      const fresh: Editor = await request(url, 'GET');
      // Keep any unsent edits on the other tab.
      setEditor((e) => e && { ...e, [kind]: fresh[kind], saved: fresh.saved });
      setPreview(null);
      toast(draft ? 'Saved. Your send button now uses this wording.' : 'Standard wording restored', 'success');
    });

  const setField = (key: string, value: string) => {
    setEditor((e) => e && { ...e, [kind]: { ...e[kind], [key]: value } });
  };

  /** Wraps the selected text of the message in formatting marks. */
  function format(before: string, after: string, placeholder: string) {
    const el = messageRef.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end, value } = el;
    const picked = value.slice(start, end) || placeholder;
    const lineBreak = before === '- ' && start > 0 && value[start - 1] !== '\n' ? '\n' : '';
    const text = before === '- ' ? picked.split('\n').join('\n- ') : picked;
    setField(el.name, value.slice(0, start) + lineBreak + before + text + after + value.slice(end));
    const from = start + lineBreak.length + before.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(from, from + text.length);
    });
  }

  const off = disabled || state === 'sending' || state === 'sent';
  const draft = editor?.[kind];
  const complete = Boolean(draft && FIELDS[kind].every((f) => draft[f.key]?.trim()));

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => send({ kind: 'plain' })} loading={state === 'sending'} disabled={off}>
          <Mail className="h-3.5 w-3.5" /> {state === 'sent' ? 'Sent' : 'Send email'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={openEditor} loading={busy === 'open'} disabled={off}>
          <Pencil className="h-3.5 w-3.5" /> Edit
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => send({ kind: 'design' })} disabled={off}>
          <LayoutTemplate className="h-3.5 w-3.5" /> Send designed
        </Button>
      </div>
      <Modal open={Boolean(editor)} onClose={() => setEditor(null)} title="Edit email" className="max-w-2xl">
        {editor && draft && (
          <div className="space-y-3">
            <div className="flex gap-2">
              {(['plain', 'design'] as const).map((k) => (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant={kind === k ? 'secondary' : 'ghost'}
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(k);
                    setPreview(null);
                  }}
                >
                  {k === 'plain' ? 'Plain email' : 'Designed email'}
                </Button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {'{{lead}}'} becomes the lead&apos;s first name, {'{{rep}}'} your name and {'{{company}}'} the company name.
              The lead&apos;s address is added automatically.
            </p>

            {preview ? (
              <div>
                <p className="mb-2 text-sm text-slate-200">Subject: {preview.subject}</p>
                <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[50vh] w-full rounded-lg bg-white" />
              </div>
            ) : (
              FIELDS[kind].map((f) => (
                <div key={`${kind}-${f.key}`}>
                  <label className="label">{f.label}</label>
                  {f.key === 'body' || f.key === 'intro' ? (
                    <>
                      <div className="mb-1 flex gap-1">
                        <Button type="button" size="sm" variant="ghost" title="Bold" aria-label="Bold" onClick={() => format('**', '**', 'bold text')}>
                          <Bold className="h-3.5 w-3.5" />
                        </Button>
                        <Button type="button" size="sm" variant="ghost" title="Italic" aria-label="Italic" onClick={() => format('*', '*', 'italic text')}>
                          <Italic className="h-3.5 w-3.5" />
                        </Button>
                        {kind === 'plain' && (
                          <Button type="button" size="sm" variant="ghost" title="Bullet list" aria-label="Bullet list" onClick={() => format('- ', '', 'list item')}>
                            <List className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button type="button" size="sm" variant="ghost" title="Link" aria-label="Link" onClick={() => format('[', '](https://)', 'link text')}>
                          <Link2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <textarea
                        ref={messageRef}
                        name={f.key}
                        className={`field ${kind === 'plain' ? 'min-h-[220px]' : 'min-h-[90px]'}`}
                        value={draft[f.key]}
                        onChange={(e) => setField(f.key, e.target.value)}
                      />
                    </>
                  ) : (
                    <input className="field" value={draft[f.key]} maxLength={200} onChange={(e) => setField(f.key, e.target.value)} />
                  )}
                </div>
              ))
            )}

            {!editor.canSave && (
              <p className="text-xs text-slate-500">Saving is not set up yet. You can still edit and send.</p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {editor.saved[kind] && (
                <Button type="button" variant="ghost" className="mr-auto" onClick={() => saveTemplate(null)} disabled={busy !== null}>
                  Reset to standard
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={preview ? () => setPreview(null) : showPreview} loading={busy === 'preview'} disabled={!complete}>
                {preview ? 'Back to editing' : 'Preview'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => saveTemplate(draft)} loading={busy === 'save'} disabled={!complete || !editor.canSave}>
                Save as my template
              </Button>
              <Button type="button" variant="primary" onClick={() => send({ kind, draft })} loading={state === 'sending'} disabled={!complete}>
                Send this email
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
