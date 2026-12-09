'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, Shuffle, Trash2, UserMinus, ListChecks, UserPlus, Plus, Pencil, FileSpreadsheet } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { APP_TIMEZONE, CANDIDATE_STATUSES, VISA_OPTIONS, type CandidateStatus } from '@/lib/constants';
import type { Candidate } from '@/lib/types';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, relativeTime, sanitizeSearch } from '@/lib/utils';
import { Card, EmptyState } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Pagination } from '@/components/ui/Pagination';
import { useToast } from '@/components/ui/Toast';

interface Rep {
  id: string;
  full_name: string | null;
  email: string;
  is_active: boolean;
}

const PAGE_SIZE = 50;

export function LeadsManager({
  reps,
  initialStatus,
  initialRep,
}: {
  reps: Rep[];
  initialStatus: string;
  initialRep: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [rows, setRows] = useState<Candidate[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState(initialStatus);
  const [rep, setRep] = useState(initialRep);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [targetRep, setTargetRep] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalLead, setModalLead] = useState<Candidate | 'new' | null>(null);

  const repName = useCallback(
    (id: string | null) => (id ? (reps.find((r) => r.id === id)?.full_name ?? 'Unknown') : null),
    [reps],
  );

  useEffect(() => {
    const t = setTimeout(() => setDebounced(sanitizeSearch(search)), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => setPage(0), [debounced, status, rep]);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from('candidates')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (status) q = q.eq('status', status);
    if (rep === 'unassigned') q = q.is('assigned_to', null);
    else if (rep) q = q.eq('assigned_to', rep);
    if (debounced) {
      const digits = debounced.replace(/\D/g, '');
      const ors = [`full_name.ilike.%${debounced}%`, `email.ilike.%${debounced}%`];
      if (digits.length >= 3) ors.push(`phone_number.ilike.%${digits}%`);
      q = q.or(ors.join(','));
    }
    const { data, count, error } = await q;
    if (error) toast(error.message, 'error');
    setRows((data ?? []) as Candidate[]);
    setTotal(count ?? 0);
    setSelected(new Set());
    setLoading(false);
  }, [supabase, page, status, rep, debounced, toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function bulk(method: 'PATCH' | 'DELETE', body: Record<string, unknown>, success: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/candidates', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selected], ...body }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Action failed');
      toast(success, 'success');
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(rows.map((r) => r.id)));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b hairline p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email or phone…"
            className="field pl-9"
          />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="field lg:w-44">
          <option value="">All statuses</option>
          {CANDIDATE_STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select value={rep} onChange={(e) => setRep(e.target.value)} className="field lg:w-52">
          <option value="">All reps</option>
          <option value="unassigned">Unassigned</option>
          {reps.map((r) => (
            <option key={r.id} value={r.id}>
              {r.full_name ?? r.email}
              {r.is_active ? '' : ' (inactive)'}
            </option>
          ))}
        </select>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/admin/upload">
            <Button type="button" variant="secondary">
              <FileSpreadsheet className="h-4 w-4" /> Upload Excel
            </Button>
          </Link>
          <Button variant="primary" onClick={() => setModalLead('new')}>
            <Plus className="h-4 w-4" /> Add lead
          </Button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-neon-cyan/20 bg-neon-cyan/[0.04] px-4 py-2.5 animate-fade-in">
          <span className="mr-2 text-xs text-neon-cyan">{selected.size} selected</span>
          <select value={targetRep} onChange={(e) => setTargetRep(e.target.value)} className="field h-8 w-48 py-1 text-xs">
            <option value="">Assign to…</option>
            {reps
              .filter((r) => r.is_active)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.full_name ?? r.email}
                </option>
              ))}
          </select>
          <Button
            size="sm"
            variant="primary"
            disabled={!targetRep}
            loading={busy}
            onClick={() => bulk('PATCH', { assignment: { mode: 'rep', rep_id: targetRep } }, 'Leads assigned')}
          >
            <UserPlus className="h-3.5 w-3.5" /> Assign
          </Button>
          <Button size="sm" disabled={busy} onClick={() => bulk('PATCH', { assignment: { mode: 'round_robin' } }, 'Distributed round-robin')}>
            <Shuffle className="h-3.5 w-3.5" /> Round-robin
          </Button>
          <Button size="sm" disabled={busy} onClick={() => bulk('PATCH', { assignment: { mode: 'none' } }, 'Leads unassigned')}>
            <UserMinus className="h-3.5 w-3.5" /> Unassign
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-neon-rose hover:text-neon-rose"
            disabled={busy}
            onClick={() =>
              confirm(`Delete ${selected.size} candidate(s)? Call history is kept but unlinked.`) &&
              bulk('DELETE', {}, 'Leads deleted')
            }
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </Button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px]">
          <thead>
            <tr className="border-b hairline">
              <th className="table-head w-10">
                <input type="checkbox" checked={allChecked} onChange={toggleAll} className="accent-cyan-400" />
              </th>
              <th className="table-head">Candidate</th>
              <th className="table-head">Phone</th>
              <th className="table-head">Visa</th>
              <th className="table-head">Status</th>
              <th className="table-head">Assigned to</th>
              <th className="table-head">Follow-up</th>
              <th className="table-head">Last call</th>
              <th className="table-head w-16 text-right">Edit</th>
            </tr>
          </thead>
          <tbody className={cn('divide-y divide-white/[0.04]', loading && 'opacity-50')}>
            {rows.map((c) => (
              <tr key={c.id} className={cn('hover:bg-white/[0.02]', selected.has(c.id) && 'bg-neon-cyan/[0.03]')}>
                <td className="table-cell">
                  <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} className="accent-cyan-400" />
                </td>
                <td className="table-cell">
                  <div className="flex items-center gap-2">
                    <p className="text-slate-100">{c.full_name}</p>
                    {c.do_not_call && <Badge className="bg-rose-400/10 text-rose-300 ring-rose-400/20">DNC</Badge>}
                  </div>
                  <p className="text-xs text-slate-500">{c.email ?? '—'}</p>
                </td>
                <td className="table-cell font-mono text-xs">{formatUSPhone(c.phone_number)}</td>
                <td className="table-cell">{c.visa_status ? <Badge>{c.visa_status}</Badge> : '—'}</td>
                <td className="table-cell">
                  <StatusBadge status={c.status} />
                </td>
                <td className="table-cell text-xs">
                  {repName(c.assigned_to) ?? <span className="text-neon-amber/80">Unassigned</span>}
                </td>
                <td className="table-cell text-xs text-slate-400">
                  {c.follow_up_at ? formatDateTime(c.follow_up_at, APP_TIMEZONE) : '—'}
                </td>
                <td className="table-cell text-xs text-slate-500">{relativeTime(c.last_called_at)}</td>
                <td className="table-cell text-right">
                  <Button size="sm" variant="ghost" onClick={() => setModalLead(c)} aria-label={`Edit ${c.full_name}`}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && (
          <EmptyState
            icon={<ListChecks className="h-5 w-5" />}
            title="No candidates match"
            description="Adjust filters, add a lead manually, or upload an Excel spreadsheet."
            action={
              <Link href="/admin/upload">
                <Button size="sm" variant="secondary">
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Upload Excel file
                </Button>
              </Link>
            }
          />
        )}
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />

      {modalLead && (
        <LeadFormModal
          lead={modalLead === 'new' ? null : modalLead}
          reps={reps}
          onClose={() => setModalLead(null)}
          onSaved={async () => {
            setModalLead(null);
            await load();
          }}
        />
      )}
    </Card>
  );
}

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function LeadFormModal({
  lead,
  reps,
  onClose,
  onSaved,
}: {
  lead: Candidate | null;
  reps: Rep[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [fullName, setFullName] = useState(lead?.full_name ?? '');
  const [phone, setPhone] = useState(lead ? formatUSPhone(lead.phone_number) : '');
  const [email, setEmail] = useState(lead?.email ?? '');
  const [visaStatus, setVisaStatus] = useState(lead?.visa_status ?? '');
  const [status, setStatus] = useState<CandidateStatus>(lead?.status ?? 'New');
  const [assignedTo, setAssignedTo] = useState(lead?.assigned_to ?? '');
  const [followUp, setFollowUp] = useState(toLocalInput(lead?.follow_up_at ?? null));
  const [notes, setNotes] = useState(lead?.notes ?? '');
  const [dnc, setDnc] = useState(lead?.do_not_call ?? false);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        full_name: fullName,
        phone_number: phone,
        email: email || null,
        visa_status: visaStatus || null,
        status,
        assigned_to: assignedTo || null,
        follow_up_at: followUp ? new Date(followUp).toISOString() : null,
        notes: notes || null,
        do_not_call: dnc,
      };
      const res = await fetch(lead ? `/api/admin/candidates/${lead.id}` : '/api/admin/candidates', {
        method: lead ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Save failed');
      toast(lead ? 'Lead updated' : 'Lead added', 'success');
      await onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={lead ? `Edit · ${lead.full_name}` : 'Add lead'} className="max-w-lg">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Full name</label>
            <input required className="field" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <label className="label">Phone (US)</label>
            <input required className="field font-mono" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Email</label>
            <input type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="label">Visa status</label>
            <select className="field" value={visaStatus} onChange={(e) => setVisaStatus(e.target.value)}>
              <option value="">Unknown</option>
              {VISA_OPTIONS.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Status</label>
            <select className="field" value={status} onChange={(e) => setStatus(e.target.value as CandidateStatus)}>
              {CANDIDATE_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Assigned rep</label>
            <select className="field" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
              <option value="">Unassigned</option>
              {reps.filter((r) => r.is_active || r.id === assignedTo).map((r) => (
                <option key={r.id} value={r.id}>{r.full_name ?? r.email}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label">Follow-up callback</label>
          <input type="datetime-local" className="field [color-scheme:dark]" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
        </div>
        <div>
          <label className="label">Notes</label>
          <textarea rows={3} className="field resize-y" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-xs text-rose-300">
          <input type="checkbox" checked={dnc} onChange={(e) => setDnc(e.target.checked)} className="accent-rose-400" />
          Do Not Call (blocks dialing)
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={saving}>{lead ? 'Save changes' : 'Create lead'}</Button>
        </div>
      </form>
    </Modal>
  );
}
