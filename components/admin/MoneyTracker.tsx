'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Pencil,
  Percent,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { FinanceEntry, FinanceEntryStatus, FinanceEntryType } from '@/lib/types';
import { cn, formatDate } from '@/lib/utils';
import { Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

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

export interface LitePerson {
  id: string;
  label: string;
}

type PeriodKey = 'month' | '30d' | '90d' | 'ytd' | 'all';

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'month', label: 'This Month' },
  { key: '30d', label: '30 Days' },
  { key: '90d', label: '90 Days' },
  { key: 'ytd', label: 'Year to Date' },
  { key: 'all', label: 'All Time' },
];

const usdFmt = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatUSD(amount: number): string {
  return usdFmt.format(amount);
}

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startYmdForPeriod(period: PeriodKey): string | null {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  if (period === 'all') return null;
  if (period === 'month') return `${y}-${m}-01`;
  if (period === 'ytd') return `${y}-01-01`;
  const days = period === '30d' ? 30 : 90;
  const since = new Date(now.getTime() - (days - 1) * 86400 * 1000);
  return `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`;
}

export function MoneyTracker({
  initialEntries,
  reps,
  candidates,
}: {
  initialEntries: FinanceEntry[];
  reps: LitePerson[];
  candidates: LitePerson[];
}) {
  const toast = useToast();
  const [entries, setEntries] = useState<FinanceEntry[]>(initialEntries);
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [breakdownTab, setBreakdownTab] = useState<FinanceEntryType>('expense');

  // Table filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | FinanceEntryType>('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | FinanceEntryStatus>('all');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FinanceEntry | null>(null);
  const [defaultType, setDefaultType] = useState<FinanceEntryType>('revenue');
  const [busyId, setBusyId] = useState<string | null>(null);

  const repMap = useMemo(() => new Map(reps.map((r) => [r.id, r.label])), [reps]);
  const candMap = useMemo(() => new Map(candidates.map((c) => [c.id, c.label])), [candidates]);

  const periodEntries = useMemo(() => {
    const start = startYmdForPeriod(period);
    if (!start) return entries;
    return entries.filter((e) => e.entry_date >= start);
  }, [entries, period]);

  // Summary metrics (real numbers only — cleared entries form actual cashflow; pending surfaced transparently)
  const summary = useMemo(() => {
    let revenue = 0;
    let expenses = 0;
    let revenueCount = 0;
    let expenseCount = 0;
    let pendingRevenue = 0;
    let pendingExpenses = 0;

    for (const e of periodEntries) {
      if (e.type === 'revenue') {
        if (e.status === 'cleared') {
          revenue += e.amount;
          revenueCount += 1;
        } else {
          pendingRevenue += e.amount;
        }
      } else {
        if (e.status === 'cleared') {
          expenses += e.amount;
          expenseCount += 1;
        } else {
          pendingExpenses += e.amount;
        }
      }
    }

    const net = revenue - expenses;
    const margin = revenue > 0 ? (net / revenue) * 100 : null;
    const expenseRatio = revenue > 0 ? (expenses / revenue) * 100 : null;

    return {
      revenue,
      expenses,
      net,
      margin,
      expenseRatio,
      revenueCount,
      expenseCount,
      pendingRevenue,
      pendingExpenses,
    };
  }, [periodEntries]);

  // Category breakdown for the active tab (cleared entries in period)
  const categoryBreakdown = useMemo(() => {
    const baseList = breakdownTab === 'expense' ? EXPENSE_CATEGORIES : REVENUE_CATEGORIES;
    const map = new Map<string, number>();
    baseList.forEach((c) => map.set(c, 0));

    let total = 0;
    for (const e of periodEntries) {
      if (e.type !== breakdownTab || e.status !== 'cleared') continue;
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
      total += e.amount;
    }

    const items = Array.from(map.entries())
      .map(([category, amount]) => ({
        category,
        amount,
        pct: total > 0 ? (amount / total) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return { items, total, max: Math.max(1, ...items.map((x) => x.amount)) };
  }, [periodEntries, breakdownTab]);

  // Filtered ledger rows
  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodEntries.filter((e) => {
      if (typeFilter !== 'all' && e.type !== typeFilter) return false;
      if (categoryFilter && e.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      const repName = e.rep_id ? repMap.get(e.rep_id)?.toLowerCase() ?? '' : '';
      const candName = e.candidate_id ? candMap.get(e.candidate_id)?.toLowerCase() ?? '' : '';
      return (
        e.title.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.payment_method.toLowerCase().includes(q) ||
        (e.notes ?? '').toLowerCase().includes(q) ||
        repName.includes(q) ||
        candName.includes(q)
      );
    });
  }, [periodEntries, typeFilter, categoryFilter, statusFilter, search, repMap, candMap]);

  const allCategories = useMemo(() => {
    const set = new Set<string>([...REVENUE_CATEGORIES, ...EXPENSE_CATEGORIES]);
    entries.forEach((e) => set.add(e.category));
    return Array.from(set);
  }, [entries]);

  const openCreate = (type: FinanceEntryType) => {
    setEditing(null);
    setDefaultType(type);
    setModalOpen(true);
  };

  const openEdit = (entry: FinanceEntry) => {
    setEditing(entry);
    setDefaultType(entry.type);
    setModalOpen(true);
  };

  const handleSaved = (saved: FinanceEntry, isNew: boolean) => {
    setEntries((prev) => {
      const next = isNew ? [saved, ...prev] : prev.map((x) => (x.id === saved.id ? saved : x));
      return next.sort(
        (a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at),
      );
    });
    setModalOpen(false);
    setEditing(null);
  };

  const toggleStatus = async (entry: FinanceEntry) => {
    const nextStatus: FinanceEntryStatus = entry.status === 'cleared' ? 'pending' : 'cleared';
    setBusyId(entry.id);
    try {
      const res = await fetch(`/api/admin/money-tracker/${entry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Update failed');
      setEntries((prev) => prev.map((x) => (x.id === entry.id ? data.entry : x)));
      toast(`Marked as ${nextStatus}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update status', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (entry: FinanceEntry) => {
    if (!confirm(`Delete "${entry.title}" (${formatUSD(entry.amount)})?`)) return;
    setBusyId(entry.id);
    try {
      const res = await fetch(`/api/admin/money-tracker/${entry.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Delete failed');
      setEntries((prev) => prev.filter((x) => x.id !== entry.id));
      toast('Transaction deleted', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const exportCsv = () => {
    const headers = ['Date', 'Type', 'Title', 'Category', 'Amount (USD)', 'Status', 'Payment Method', 'Sales Rep', 'Candidate', 'Notes'];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...filteredEntries.map((e) =>
        [
          e.entry_date,
          e.type,
          esc(e.title),
          esc(e.category),
          (e.type === 'expense' ? -e.amount : e.amount).toFixed(2),
          e.status,
          esc(e.payment_method),
          esc(e.rep_id ? repMap.get(e.rep_id) ?? '' : ''),
          esc(e.candidate_id ? candMap.get(e.candidate_id) ?? '' : ''),
          esc(e.notes ?? ''),
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `syncra-crm-money-tracker-${todayYmd()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHeader
        title="Money Tracker"
        description="Monitor company revenue, operating expenses, and net profit."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl border hairline bg-white/[0.02] p-1">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPeriod(p.key)}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition',
                    period === p.key ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {filteredEntries.length > 0 && (
              <Button size="sm" variant="secondary" onClick={exportCsv} title="Export filtered entries as CSV">
                <Download className="h-3.5 w-3.5" /> Export
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => openCreate('expense')}>
              <Plus className="h-3.5 w-3.5 text-rose-400" /> Log Expense
            </Button>
            <Button size="sm" variant="primary" onClick={() => openCreate('revenue')}>
              <Plus className="h-3.5 w-3.5" /> Add Revenue
            </Button>
          </div>
        }
      />

      {/* Executive KPI Cards */}
      <section aria-label="Financial summary" className="grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 xl:grid-cols-4">
        <div className="glass flex min-h-[132px] flex-col p-5 transition-colors hover:border-white/[0.12]">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-slate-400">Total Revenue</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-300 ring-1 ring-inset ring-emerald-400/20">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </div>
          <p className="num mt-3 text-[28px] font-semibold leading-none tracking-tight text-white">
            {formatUSD(summary.revenue)}
          </p>
          <p className="mt-3 text-xs text-slate-500">
            {summary.revenueCount} cleared {summary.revenueCount === 1 ? 'entry' : 'entries'}
            {summary.pendingRevenue > 0 && (
              <span className="ml-1.5 text-amber-300">· +{formatUSD(summary.pendingRevenue)} pending</span>
            )}
          </p>
        </div>

        <div className="glass flex min-h-[132px] flex-col p-5 transition-colors hover:border-white/[0.12]">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-slate-400">Company Expenses</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-400/10 text-rose-300 ring-1 ring-inset ring-rose-400/20">
              <ArrowDownRight className="h-4 w-4" />
            </span>
          </div>
          <p className="num mt-3 text-[28px] font-semibold leading-none tracking-tight text-white">
            {formatUSD(summary.expenses)}
          </p>
          <p className="mt-3 text-xs text-slate-500">
            {summary.expenseCount} cleared {summary.expenseCount === 1 ? 'expense' : 'expenses'}
            {summary.pendingExpenses > 0 && (
              <span className="ml-1.5 text-amber-300">· +{formatUSD(summary.pendingExpenses)} pending</span>
            )}
          </p>
        </div>

        <div className="glass flex min-h-[132px] flex-col p-5 transition-colors hover:border-white/[0.12]">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-slate-400">Net Profit</p>
            <span
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-lg ring-1 ring-inset',
                summary.net >= 0
                  ? 'bg-neon-cyan/10 text-neon-cyan ring-neon-cyan/20'
                  : 'bg-rose-400/10 text-rose-300 ring-rose-400/20',
              )}
            >
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p
            className={cn(
              'num mt-3 text-[28px] font-semibold leading-none tracking-tight',
              summary.net > 0 ? 'text-emerald-300' : summary.net < 0 ? 'text-rose-300' : 'text-white',
            )}
          >
            {summary.net > 0 ? `+${formatUSD(summary.net)}` : formatUSD(summary.net)}
          </p>
          <p className="mt-3 text-xs text-slate-500">Cleared revenue minus expenses</p>
        </div>

        <div className="glass flex min-h-[132px] flex-col p-5 transition-colors hover:border-white/[0.12]">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-slate-400">Net Margin</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.04] text-slate-400 ring-1 ring-inset ring-white/[0.06]">
              <Percent className="h-4 w-4" />
            </span>
          </div>
          <p className="num mt-3 text-[28px] font-semibold leading-none tracking-tight text-white">
            {summary.margin !== null ? `${summary.margin.toFixed(1)}%` : '—'}
          </p>
          <p className="mt-3 text-xs text-slate-500">
            {summary.expenseRatio !== null
              ? `Expense ratio: ${summary.expenseRatio.toFixed(1)}% of revenue`
              : 'Add revenue to calculate margin'}
          </p>
        </div>
      </section>

      {/* Cashflow Chart + Category Breakdown */}
      <section className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Revenue vs. Expenses"
            subtitle={`Cleared cashflow · ${PERIODS.find((p) => p.key === period)?.label ?? ''}`}
          />
          <div className="p-5">
            <CashflowChart entries={periodEntries} period={period} />
          </div>
        </Card>

        <Card className="flex flex-col">
          <CardHeader
            title="Category breakdown"
            subtitle={`${formatUSD(categoryBreakdown.total)} total`}
            action={
              <div className="flex items-center gap-1 rounded-lg border hairline bg-white/[0.02] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setBreakdownTab('expense')}
                  className={cn(
                    'rounded-md px-2 py-1 font-medium transition',
                    breakdownTab === 'expense' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200',
                  )}
                >
                  Expenses
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('revenue')}
                  className={cn(
                    'rounded-md px-2 py-1 font-medium transition',
                    breakdownTab === 'revenue' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200',
                  )}
                >
                  Revenue
                </button>
              </div>
            }
          />
          <ul className="flex-1 space-y-2.5 p-4">
            {categoryBreakdown.items.map((item) => (
              <li key={item.category} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className={cn('truncate', item.amount > 0 ? 'text-slate-200' : 'text-slate-500')}>
                    {item.category}
                  </span>
                  <span className="flex shrink-0 items-baseline gap-2">
                    <span className={cn('num font-medium', item.amount > 0 ? 'text-slate-100' : 'text-slate-600')}>
                      {formatUSD(item.amount)}
                    </span>
                    <span className="num w-10 text-right text-xs text-slate-500">
                      {item.pct.toFixed(item.pct > 0 && item.pct < 10 ? 1 : 0)}%
                    </span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width] duration-300',
                      breakdownTab === 'expense' ? 'bg-rose-400/80' : 'bg-neon-cyan/80',
                    )}
                    style={{ width: item.amount > 0 ? `${Math.max(3, (item.amount / categoryBreakdown.max) * 100)}%` : '0%' }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      {/* Transactions Ledger */}
      <Card className="mt-6 overflow-hidden">
        <CardHeader
          title="Transactions"
          subtitle={`${filteredEntries.length} ${filteredEntries.length === 1 ? 'record' : 'records'} shown`}
        />

        <div className="grid gap-3 border-b hairline p-4 sm:grid-cols-2 lg:grid-cols-[1fr_150px_210px_140px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              className="field pl-9"
              placeholder="Search description, category, rep, or lead…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="field"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | FinanceEntryType)}
            aria-label="Filter by type"
          >
            <option value="all">All types</option>
            <option value="revenue">Revenue only</option>
            <option value="expense">Expenses only</option>
          </select>
          <select
            className="field"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {allCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            className="field"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | FinanceEntryStatus)}
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            <option value="cleared">Cleared</option>
            <option value="pending">Pending</option>
          </select>
        </div>

        {filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-5 w-5" />}
            title={entries.length === 0 ? 'No transactions logged yet' : 'No matching transactions'}
            description={
              entries.length === 0
                ? 'Start recording revenue from placements/enrollments and operating expenses like payroll, commissions, and SignalWire telephony.'
                : 'Try adjusting the date period or clearing your search filters.'
            }
            action={
              entries.length === 0 ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => openCreate('expense')}>
                    <Plus className="h-3.5 w-3.5 text-rose-400" /> Log Expense
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => openCreate('revenue')}>
                    <Plus className="h-3.5 w-3.5" /> Add Revenue
                  </Button>
                </div>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead>
                <tr className="border-b hairline">
                  <th className="table-head">Date</th>
                  <th className="table-head">Description</th>
                  <th className="table-head">Category</th>
                  <th className="table-head">Method</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Amount</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filteredEntries.map((e) => {
                  const repLabel = e.rep_id ? repMap.get(e.rep_id) : null;
                  const candLabel = e.candidate_id ? candMap.get(e.candidate_id) : null;
                  return (
                    <tr key={e.id} className="transition-colors hover:bg-white/[0.02]">
                      <td className="table-cell whitespace-nowrap text-xs text-slate-400">
                        {formatDate(`${e.entry_date}T12:00:00Z`)}
                      </td>
                      <td className="table-cell max-w-[300px]">
                        <p className="truncate font-medium text-slate-100">{e.title}</p>
                        {(repLabel || candLabel || e.notes) && (
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {[
                              candLabel ? `Lead: ${candLabel}` : null,
                              repLabel ? `Rep: ${repLabel}` : null,
                              e.notes,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </td>
                      <td className="table-cell whitespace-nowrap text-xs text-slate-300">{e.category}</td>
                      <td className="table-cell whitespace-nowrap text-xs text-slate-400">{e.payment_method}</td>
                      <td className="table-cell">
                        <button
                          type="button"
                          disabled={busyId === e.id}
                          onClick={() => toggleStatus(e)}
                          title="Click to toggle Cleared / Pending"
                          className="disabled:opacity-50"
                        >
                          {e.status === 'cleared' ? (
                            <Badge className="cursor-pointer bg-emerald-400/10 text-emerald-300 ring-emerald-400/20 hover:bg-emerald-400/20">
                              Cleared
                            </Badge>
                          ) : (
                            <Badge className="cursor-pointer bg-amber-400/10 text-amber-300 ring-amber-400/20 hover:bg-amber-400/20">
                              Pending
                            </Badge>
                          )}
                        </button>
                      </td>
                      <td
                        className={cn(
                          'table-cell num whitespace-nowrap text-right text-sm font-semibold',
                          e.type === 'revenue' ? 'text-emerald-300' : 'text-rose-300',
                        )}
                      >
                        {e.type === 'revenue' ? '+' : '−'}
                        {formatUSD(e.amount)}
                      </td>
                      <td className="table-cell">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => openEdit(e)} aria-label="Edit transaction">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === e.id}
                            onClick={() => handleDelete(e)}
                            className="hover:text-neon-rose"
                            aria-label="Delete transaction"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <TransactionModal
        open={modalOpen}
        editing={editing}
        defaultType={defaultType}
        reps={reps}
        candidates={candidates}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSaved={handleSaved}
      />
    </>
  );
}

// ─── Cashflow Chart (Revenue vs Expenses) ────────────────────────────────────

interface Bucket {
  key: string;
  label: string;
  revenue: number;
  expense: number;
}

function CashflowChart({ entries, period }: { entries: FinanceEntry[]; period: PeriodKey }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.floor(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const buckets = useMemo<Bucket[]>(() => {
    const cleared = entries.filter((e) => e.status === 'cleared');
    const byMonth = period === '90d' || period === 'ytd' || period === 'all';

    if (!byMonth) {
      // Daily buckets (up to 31 days)
      const now = new Date();
      const startStr = startYmdForPeriod(period) ?? todayYmd();
      const startDate = new Date(`${startStr}T12:00:00Z`);
      const endDate = new Date(`${todayYmd()}T12:00:00Z`);
      const map = new Map<string, Bucket>();

      for (let d = new Date(startDate); d <= endDate; d = new Date(d.getTime() + 86400 * 1000)) {
        const key = d.toISOString().slice(0, 10);
        map.set(key, {
          key,
          label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
          revenue: 0,
          expense: 0,
        });
      }
      if (map.size === 0) {
        const key = now.toISOString().slice(0, 10);
        map.set(key, { key, label: 'Today', revenue: 0, expense: 0 });
      }
      for (const e of cleared) {
        const b = map.get(e.entry_date);
        if (!b) continue;
        if (e.type === 'revenue') b.revenue += e.amount;
        else b.expense += e.amount;
      }
      return Array.from(map.values());
    }

    // Monthly buckets
    const now = new Date();
    const monthsCount = period === '90d' ? 4 : period === 'ytd' ? now.getMonth() + 1 : 6;
    const map = new Map<string, Bucket>();
    for (let i = monthsCount - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1));
      const key = d.toISOString().slice(0, 7);
      map.set(key, {
        key,
        label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
        revenue: 0,
        expense: 0,
      });
    }
    for (const e of cleared) {
      const key = e.entry_date.slice(0, 7);
      if (!map.has(key) && period === 'all') {
        const d = new Date(`${key}-01T12:00:00Z`);
        map.set(key, {
          key,
          label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
          revenue: 0,
          expense: 0,
        });
      }
      const b = map.get(key);
      if (!b) continue;
      if (e.type === 'revenue') b.revenue += e.amount;
      else b.expense += e.amount;
    }
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [entries, period]);

  const hasData = buckets.some((b) => b.revenue > 0 || b.expense > 0);
  const height = 240;
  const pad = { top: 14, right: 12, bottom: 28, left: 54 };
  const innerW = Math.max(100, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;

  const maxVal = Math.max(100, ...buckets.map((b) => Math.max(b.revenue, b.expense)));
  const step = Math.pow(10, Math.floor(Math.log10(maxVal))) / 2 || 50;
  const niceStep = [1, 2, 5, 10, 20, 50].map((m) => m * step).find((s) => maxVal / s <= 4) ?? maxVal / 4;
  const yMax = Math.ceil(maxVal / niceStep) * niceStep;
  const yTicks = Array.from({ length: Math.round(yMax / niceStep) + 1 }, (_, i) => i * niceStep);

  const slotW = innerW / Math.max(1, buckets.length);
  const barW = Math.max(3, Math.min(18, (slotW - 6) / 2));
  const y = (v: number) => pad.top + innerH - (v / yMax) * innerH;

  const labelEvery = Math.max(1, Math.ceil(buckets.length / Math.max(2, Math.floor(innerW / 72))));
  const active = hoverIdx !== null ? buckets[hoverIdx] : null;

  return (
    <div>
      <div className="mb-4 flex items-center justify-end gap-4 text-xs text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-neon-cyan" /> Revenue
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> Expenses
        </span>
      </div>

      <div ref={wrapRef} className="relative w-full" style={{ height }}>
        {!hasData ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-white/[0.08]">
            <EmptyState
              icon={<TrendingUp className="h-5 w-5" />}
              title="No cleared cashflow in this period"
              description="Add revenue or expense records to visualize cashflow and net profit over time."
            />
          </div>
        ) : (
          <>
            <svg
              width={width}
              height={height}
              role="img"
              aria-label="Revenue versus expenses chart"
              className="select-none overflow-visible"
              onPointerLeave={() => setHoverIdx(null)}
            >
              {yTicks.map((t) => (
                <g key={t}>
                  <line
                    x1={pad.left}
                    x2={width - pad.right}
                    y1={y(t)}
                    y2={y(t)}
                    stroke="rgba(255,255,255,0.05)"
                    strokeDasharray={t === 0 ? undefined : '3 4'}
                  />
                  <text
                    x={pad.left - 8}
                    y={y(t)}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-slate-600 text-[10px]"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {t >= 1000 ? `$${(t / 1000).toFixed(t % 1000 === 0 ? 0 : 1)}k` : `$${Math.round(t)}`}
                  </text>
                </g>
              ))}

              {buckets.map((b, i) => {
                const cx = pad.left + i * slotW + slotW / 2;
                const revH = (b.revenue / yMax) * innerH;
                const expH = (b.expense / yMax) * innerH;
                return (
                  <g
                    key={b.key}
                    onPointerEnter={() => setHoverIdx(i)}
                    onPointerMove={() => setHoverIdx(i)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={pad.left + i * slotW}
                      y={pad.top}
                      width={slotW}
                      height={innerH}
                      fill={hoverIdx === i ? 'rgba(255,255,255,0.03)' : 'transparent'}
                      rx={4}
                    />
                    {b.revenue > 0 && (
                      <rect
                        x={cx - barW - 1}
                        y={y(b.revenue)}
                        width={barW}
                        height={Math.max(2, revH)}
                        rx={3}
                        fill="#22d3ee"
                        opacity={0.9}
                      />
                    )}
                    {b.expense > 0 && (
                      <rect
                        x={cx + 1}
                        y={y(b.expense)}
                        width={barW}
                        height={Math.max(2, expH)}
                        rx={3}
                        fill="#fb7185"
                        opacity={0.85}
                      />
                    )}
                    {i % labelEvery === (buckets.length - 1) % labelEvery && (
                      <text x={cx} y={height - 8} textAnchor="middle" className="fill-slate-600 text-[10px]">
                        {b.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {hoverIdx !== null && active && (
              <div
                className="pointer-events-none absolute top-2 z-10 w-48 rounded-xl border border-white/[0.08] bg-[#11151c] p-3 text-xs shadow-popover"
                style={{
                  left: Math.min(width - 200, Math.max(pad.left, pad.left + hoverIdx * slotW)),
                }}
              >
                <p className="mb-2 font-medium text-white">{active.label}</p>
                <p className="flex items-center justify-between text-slate-400">
                  <span>Revenue</span>
                  <span className="num font-medium text-emerald-300">{formatUSD(active.revenue)}</span>
                </p>
                <p className="mt-1 flex items-center justify-between text-slate-400">
                  <span>Expenses</span>
                  <span className="num font-medium text-rose-300">{formatUSD(active.expense)}</span>
                </p>
                <p className="mt-1.5 flex items-center justify-between border-t hairline pt-1.5 text-slate-300">
                  <span>Net</span>
                  <span
                    className={cn(
                      'num font-semibold',
                      active.revenue - active.expense >= 0 ? 'text-neon-cyan' : 'text-rose-300',
                    )}
                  >
                    {active.revenue - active.expense > 0 ? '+' : ''}
                    {formatUSD(active.revenue - active.expense)}
                  </span>
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─── Create / Edit Transaction Modal ─────────────────────────────────────────

function TransactionModal({
  open,
  editing,
  defaultType,
  reps,
  candidates,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: FinanceEntry | null;
  defaultType: FinanceEntryType;
  reps: LitePerson[];
  candidates: LitePerson[];
  onClose: () => void;
  onSaved: (entry: FinanceEntry, isNew: boolean) => void;
}) {
  const toast = useToast();
  const [type, setType] = useState<FinanceEntryType>(defaultType);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [entryDate, setEntryDate] = useState(todayYmd());
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [status, setStatus] = useState<FinanceEntryStatus>('cleared');
  const [repId, setRepId] = useState('');
  const [candidateId, setCandidateId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setType(editing.type);
      setTitle(editing.title);
      setCategory(editing.category);
      setAmount(String(editing.amount));
      setEntryDate(editing.entry_date);
      setPaymentMethod(editing.payment_method);
      setStatus(editing.status);
      setRepId(editing.rep_id ?? '');
      setCandidateId(editing.candidate_id ?? '');
      setNotes(editing.notes ?? '');
    } else {
      setType(defaultType);
      setTitle('');
      setCategory(defaultType === 'revenue' ? REVENUE_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
      setAmount('');
      setEntryDate(todayYmd());
      setPaymentMethod(PAYMENT_METHODS[0]);
      setStatus('cleared');
      setRepId('');
      setCandidateId('');
      setNotes('');
    }
  }, [open, editing, defaultType]);

  const switchType = (next: FinanceEntryType) => {
    setType(next);
    const list = next === 'revenue' ? REVENUE_CATEGORIES : EXPENSE_CATEGORIES;
    if (!(list as readonly string[]).includes(category)) {
      setCategory(list[0]);
    }
  };

  const categories = type === 'revenue' ? REVENUE_CATEGORIES : EXPENSE_CATEGORIES;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        type,
        title,
        category,
        amount: Number(amount),
        entry_date: entryDate,
        payment_method: paymentMethod,
        status,
        rep_id: repId || null,
        candidate_id: candidateId || null,
        notes: notes || null,
      };
      const url = editing ? `/api/admin/money-tracker/${editing.id}` : '/api/admin/money-tracker';
      const res = await fetch(url, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Save failed');
      toast(
        editing ? 'Transaction updated' : type === 'revenue' ? 'Revenue recorded' : 'Expense recorded',
        'success',
      );
      onSaved(data.entry, !editing);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save transaction', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit transaction' : type === 'revenue' ? 'Add revenue' : 'Log company expense'}
      className="max-w-lg"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-xl border hairline bg-white/[0.02] p-1">
          <button
            type="button"
            onClick={() => switchType('revenue')}
            className={cn(
              'rounded-lg py-2 text-xs font-semibold transition',
              type === 'revenue'
                ? 'bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/30'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            + Revenue
          </button>
          <button
            type="button"
            onClick={() => switchType('expense')}
            className={cn(
              'rounded-lg py-2 text-xs font-semibold transition',
              type === 'expense'
                ? 'bg-rose-400/15 text-rose-300 ring-1 ring-rose-400/30'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            − Expense
          </button>
        </div>

        <div>
          <label className="label">Description</label>
          <input
            required
            className="field"
            placeholder={
              type === 'revenue'
                ? 'e.g. Enrollment fee — OPT candidate placement'
                : 'e.g. SignalWire telephony credit / Monthly payroll'
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Amount (USD)</label>
            <input
              required
              type="number"
              step="0.01"
              min="0.01"
              className="field num"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Date</label>
            <input
              required
              type="date"
              className="field [color-scheme:dark]"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Category</label>
            <select className="field" value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              {!(categories as readonly string[]).includes(category) && category && (
                <option value={category}>{category}</option>
              )}
            </select>
          </div>
          <div>
            <label className="label">Payment method</label>
            <select className="field" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="label">Status</label>
            <select
              className="field"
              value={status}
              onChange={(e) => setStatus(e.target.value as FinanceEntryStatus)}
            >
              <option value="cleared">Cleared</option>
              <option value="pending">Pending</option>
            </select>
          </div>
          <div>
            <label className="label">Sales rep (optional)</label>
            <select className="field" value={repId} onChange={(e) => setRepId(e.target.value)}>
              <option value="">None</option>
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Lead (optional)</label>
            <select className="field" value={candidateId} onChange={(e) => setCandidateId(e.target.value)}>
              <option value="">None</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label">Notes (optional)</label>
          <textarea
            rows={2}
            className="field resize-none"
            placeholder="Invoice #, reference ID, or breakdown details…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {editing ? 'Save changes' : type === 'revenue' ? 'Record revenue' : 'Record expense'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
