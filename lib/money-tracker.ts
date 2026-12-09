import 'server-only';
import crypto from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import type { FinanceEntry, FinanceEntryStatus, FinanceEntryType } from './types';
import { isUuid } from './utils';

const BUCKET = 'money-tracker';
const LEDGER_OBJECT = 'ledger.json';

export const REVENUE_CATEGORIES = [
  'Candidate Placement',
  'Training / Enrollment Fee',
  'Installment Payment',
  'Consulting / Retainer',
  'Other Revenue',
] as const;

export const EXPENSE_CATEGORIES = [
  'Salaries & Commissions',
  'Telephony & Dialer (SignalWire)',
  'Lead Generation & Ads',
  'Software & Tools',
  'Office & Operations',
  'Taxes & Legal',
  'Other Expense',
] as const;

export const PAYMENT_METHODS = [
  'Bank Wire / ACH',
  'Zelle',
  'Stripe / Card',
  'PayPal',
  'Auto-Debit',
  'Cash / Check',
  'Other',
] as const;

// Serialize storage writes within the server process to prevent concurrent overwrite races.
let writeChain: Promise<unknown> = Promise.resolve();
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function ensureBucket() {
  const db = createAdminClient();
  const { data: buckets } = await db.storage.listBuckets();
  if (!buckets?.some((b) => b.name === BUCKET)) {
    await db.storage.createBucket(BUCKET, { public: false });
  }
}

async function hasSqlTable(): Promise<boolean> {
  const db = createAdminClient();
  const { error } = await db.from('finance_transactions').select('id').limit(1);
  return !error;
}

async function readStorageLedger(): Promise<FinanceEntry[]> {
  const db = createAdminClient();
  await ensureBucket();
  const { data, error } = await db.storage.from(BUCKET).download(LEDGER_OBJECT);
  if (error || !data) return [];
  try {
    const text = await data.text();
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as FinanceEntry[]) : [];
  } catch {
    return [];
  }
}

async function writeStorageLedger(entries: FinanceEntry[]): Promise<void> {
  const db = createAdminClient();
  await ensureBucket();
  const payload = Buffer.from(JSON.stringify(entries, null, 2), 'utf8');
  const { error } = await db.storage.from(BUCKET).upload(LEDGER_OBJECT, payload, {
    contentType: 'application/json',
    upsert: true,
    cacheControl: '0',
  });
  if (error) throw new Error(`Money Tracker storage write failed: ${error.message}`);
}

function sortEntries(entries: FinanceEntry[]): FinanceEntry[] {
  return [...entries].sort(
    (a, b) =>
      b.entry_date.localeCompare(a.entry_date) ||
      b.created_at.localeCompare(a.created_at),
  );
}

export async function listFinanceEntries(): Promise<FinanceEntry[]> {
  if (await hasSqlTable()) {
    const db = createAdminClient();
    const { data, error } = await db
      .from('finance_transactions')
      .select('*')
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    return ((data ?? []) as FinanceEntry[]).map((r) => ({ ...r, amount: Number(r.amount) }));
  }
  const entries = await readStorageLedger();
  return sortEntries(entries);
}

export interface FinanceInput {
  type?: unknown;
  title?: unknown;
  category?: unknown;
  amount?: unknown;
  entry_date?: unknown;
  payment_method?: unknown;
  status?: unknown;
  candidate_id?: unknown;
  rep_id?: unknown;
  notes?: unknown;
}

export function validateFinanceInput(
  input: FinanceInput,
  partial = false,
): { ok: true; value: Partial<Omit<FinanceEntry, 'id' | 'created_at'>> } | { ok: false; error: string } {
  const out: Partial<Omit<FinanceEntry, 'id' | 'created_at'>> = {};

  if (!partial || input.type !== undefined) {
    if (input.type !== 'revenue' && input.type !== 'expense') {
      return { ok: false, error: 'Type must be revenue or expense' };
    }
    out.type = input.type as FinanceEntryType;
  }

  if (!partial || input.title !== undefined) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) return { ok: false, error: 'Description / title is required' };
    out.title = title.slice(0, 180);
  }

  if (!partial || input.category !== undefined) {
    const cat = typeof input.category === 'string' ? input.category.trim() : '';
    if (!cat) return { ok: false, error: 'Category is required' };
    out.category = cat.slice(0, 80);
  }

  if (!partial || input.amount !== undefined) {
    const num = typeof input.amount === 'number' ? input.amount : Number(input.amount);
    if (!Number.isFinite(num) || num <= 0 || num > 100_000_000) {
      return { ok: false, error: 'Amount must be a positive number' };
    }
    out.amount = Math.round(num * 100) / 100;
  }

  if (!partial || input.entry_date !== undefined) {
    const d = typeof input.entry_date === 'string' ? input.entry_date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(new Date(`${d}T00:00:00Z`).getTime())) {
      return { ok: false, error: 'Valid date (YYYY-MM-DD) is required' };
    }
    out.entry_date = d;
  }

  if (!partial || input.payment_method !== undefined) {
    const pm = typeof input.payment_method === 'string' && input.payment_method.trim()
      ? input.payment_method.trim().slice(0, 60)
      : 'Bank Wire / ACH';
    out.payment_method = pm;
  }

  if (!partial || input.status !== undefined) {
    const st = input.status ?? 'cleared';
    if (st !== 'cleared' && st !== 'pending') {
      return { ok: false, error: 'Status must be cleared or pending' };
    }
    out.status = st as FinanceEntryStatus;
  }

  if (input.candidate_id !== undefined) {
    if (input.candidate_id === null || input.candidate_id === '') out.candidate_id = null;
    else if (isUuid(input.candidate_id)) out.candidate_id = input.candidate_id;
    else return { ok: false, error: 'Invalid candidate_id' };
  } else if (!partial) {
    out.candidate_id = null;
  }

  if (input.rep_id !== undefined) {
    if (input.rep_id === null || input.rep_id === '') out.rep_id = null;
    else if (isUuid(input.rep_id)) out.rep_id = input.rep_id;
    else return { ok: false, error: 'Invalid rep_id' };
  } else if (!partial) {
    out.rep_id = null;
  }

  if (input.notes !== undefined) {
    out.notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim().slice(0, 2000) : null;
  } else if (!partial) {
    out.notes = null;
  }

  return { ok: true, value: out };
}

export async function createFinanceEntry(
  data: Omit<FinanceEntry, 'id' | 'created_at'>,
): Promise<FinanceEntry> {
  if (await hasSqlTable()) {
    const db = createAdminClient();
    const { data: row, error } = await db
      .from('finance_transactions')
      .insert(data)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return { ...(row as FinanceEntry), amount: Number(row.amount) };
  }

  return serialized(async () => {
    const entries = await readStorageLedger();
    const entry: FinanceEntry = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      ...data,
    };
    entries.push(entry);
    await writeStorageLedger(sortEntries(entries));
    return entry;
  });
}

export async function updateFinanceEntry(
  id: string,
  patch: Partial<Omit<FinanceEntry, 'id' | 'created_at'>>,
): Promise<FinanceEntry | null> {
  if (await hasSqlTable()) {
    const db = createAdminClient();
    const { data: row, error } = await db
      .from('finance_transactions')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row ? { ...(row as FinanceEntry), amount: Number(row.amount) } : null;
  }

  return serialized(async () => {
    const entries = await readStorageLedger();
    const idx = entries.findIndex((e) => e.id === id);
    if (idx === -1) return null;
    const updated: FinanceEntry = { ...entries[idx]!, ...patch };
    entries[idx] = updated;
    await writeStorageLedger(sortEntries(entries));
    return updated;
  });
}

export async function deleteFinanceEntry(id: string): Promise<boolean> {
  if (await hasSqlTable()) {
    const db = createAdminClient();
    const { error, count } = await db
      .from('finance_transactions')
      .delete({ count: 'exact' })
      .eq('id', id);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  return serialized(async () => {
    const entries = await readStorageLedger();
    const filtered = entries.filter((e) => e.id !== id);
    if (filtered.length === entries.length) return false;
    await writeStorageLedger(filtered);
    return true;
  });
}
