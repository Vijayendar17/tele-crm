'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UserPlus, KeyRound, Power, Users, Pencil } from 'lucide-react';
import type { RepPerformance } from '@/lib/types';
import { formatTalkTime, initials } from '@/lib/utils';
import { Card, CardHeader, EmptyState } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

function genPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const arr = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

export function RepsManager({ initialReps, currentUserId }: { initialReps: RepPerformance[]; currentUserId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState({ full_name: '', email: '', password: genPassword() });
  const [creating, setCreating] = useState(false);
  const [resetFor, setResetFor] = useState<RepPerformance | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editFor, setEditFor] = useState<RepPerformance | null>(null);
  const [editForm, setEditForm] = useState({ full_name: '', email: '' });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, role: 'sales' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await navigator.clipboard?.writeText(`${form.email} / ${form.password}`).catch(() => undefined);
      toast(`Created ${form.full_name}. Credentials copied to clipboard.`, 'success');
      setForm({ full_name: '', email: '', password: genPassword() });
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function patch(id: string, body: Record<string, unknown>, msg: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        toast('Your session has ended. Please sign in again.', 'error');
        router.push('/login?next=/admin/reps');
        return false;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast(msg, 'success');
      router.refresh();
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed', 'error');
      return false;
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
      <Card className="h-fit">
        <CardHeader title="New sales rep" subtitle="Account is created confirmed and ready to sign in." />
        <form onSubmit={create} className="space-y-4 p-5">
          <div>
            <label className="label">Full name</label>
            <input required className="field" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </div>
          <div>
            <label className="label">Email</label>
            <input required type="email" className="field" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <label className="label">Temporary password</label>
            <div className="flex gap-2">
              <input required minLength={8} className="field font-mono" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <Button type="button" size="icon" onClick={() => setForm({ ...form, password: genPassword() })} title="Generate">
                <KeyRound className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <Button type="submit" variant="primary" className="w-full" loading={creating}>
            <UserPlus className="h-4 w-4" /> Create account
          </Button>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Team" subtitle={`${initialReps.length} sales rep${initialReps.length === 1 ? '' : 's'} · stats from last 30 days`} />
        {initialReps.length === 0 ? (
          <EmptyState icon={<Users className="h-5 w-5" />} title="No sales reps yet" description="Create your first rep to start assigning leads." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr className="border-b hairline">
                  <th className="table-head">Rep</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Leads</th>
                  <th className="table-head text-right">Calls</th>
                  <th className="table-head text-right">Talk</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {initialReps.map((r) => (
                  <tr key={r.rep_id} className="hover:bg-white/[0.02]">
                    <td className="table-cell">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.05] text-xs text-slate-300 ring-1 ring-white/10">
                          {initials(r.full_name ?? r.email)}
                        </div>
                        <div>
                          <Link href={`/admin/reps/${r.rep_id}`} className="text-slate-100 hover:text-neon-cyan hover:underline">
                            {r.full_name}
                          </Link>
                          <p className="text-xs text-slate-500">{r.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="table-cell">
                      {r.is_active ? (
                        <Badge className="bg-emerald-400/10 text-emerald-300 ring-emerald-400/20">Active</Badge>
                      ) : (
                        <Badge className="bg-slate-400/10 text-slate-400 ring-slate-400/20">Inactive</Badge>
                      )}
                    </td>
                    <td className="table-cell text-right font-mono">{r.leads_assigned}</td>
                    <td className="table-cell text-right font-mono">{r.calls}</td>
                    <td className="table-cell text-right font-mono">{formatTalkTime(r.talk_seconds)}</td>
                    <td className="table-cell">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => { setEditFor(r); setEditForm({ full_name: r.full_name ?? '', email: r.email ?? '' }); }}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => { setResetFor(r); setNewPassword(genPassword()); }}>
                          <KeyRound className="h-3.5 w-3.5" /> Reset
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={r.rep_id === currentUserId}
                          loading={busyId === r.rep_id}
                          className={r.is_active ? 'hover:text-neon-rose' : 'hover:text-neon-emerald'}
                          onClick={() =>
                            patch(r.rep_id, { is_active: !r.is_active }, r.is_active ? 'Rep deactivated' : 'Rep reactivated')
                          }
                        >
                          <Power className="h-3.5 w-3.5" /> {r.is_active ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={!!editFor} onClose={() => setEditFor(null)} title={`Edit profile · ${editFor?.full_name ?? ''}`}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editFor) return;
            const body: Record<string, string> = {};
            if (editForm.full_name.trim() !== (editFor.full_name ?? '')) body.full_name = editForm.full_name;
            if (editForm.email.trim().toLowerCase() !== (editFor.email ?? '').toLowerCase()) body.email = editForm.email;
            if (!Object.keys(body).length) return setEditFor(null);
            if (await patch(editFor.rep_id, body, 'Profile updated')) setEditFor(null);
          }}
        >
          <div>
            <label className="label">Full name</label>
            <input required maxLength={120} className="field" value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} />
          </div>
          <div>
            <label className="label">Email (used to sign in)</label>
            <input required type="email" className="field" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditFor(null)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busyId === editFor?.rep_id}>Save changes</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!resetFor} onClose={() => setResetFor(null)} title={`Reset password · ${resetFor?.full_name ?? ''}`}>
        <label className="label">New password</label>
        <input className="field font-mono" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} />
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setResetFor(null)}>Cancel</Button>
          <Button
            variant="primary"
            loading={busyId === resetFor?.rep_id}
            onClick={async () => {
              if (!resetFor) return;
              const ok = await patch(resetFor.rep_id, { password: newPassword }, 'Password updated');
              if (ok) {
                await navigator.clipboard?.writeText(newPassword).catch(() => undefined);
                setResetFor(null);
              }
            }}
          >
            Update password
          </Button>
        </div>
      </Modal>
    </div>
  );
}
