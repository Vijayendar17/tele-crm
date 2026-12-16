'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

export function NotifyRepButton({ incomingId, notified }: { incomingId: string; notified: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/incoming/${incomingId}/notify-rep`, { method: 'POST' });
      if (res.status === 401) {
        router.push('/login?next=/admin/incoming');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not email the rep');
      toast(`Rep emailed at ${data.to}`, 'success');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not email the rep', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button size="sm" variant="ghost" loading={busy} onClick={send} title="Email the lead's rep about this call">
      <Mail className="h-3.5 w-3.5" /> {notified ? 'Email again' : 'Email rep'}
    </Button>
  );
}
