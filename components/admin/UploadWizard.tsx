'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  FileSpreadsheet,
  UploadCloud,
  Download,
  CheckCircle2,
  AlertTriangle,
  Shuffle,
  UserRound,
  Inbox,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { mapRow, validateLeads, type ValidatedLead } from '@/lib/leads';
import { formatUSPhone } from '@/lib/phone';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';

interface Rep {
  id: string;
  full_name: string | null;
  email: string;
}
type Mode = 'round_robin' | 'rep' | 'none';
type Filter = 'all' | 'valid' | 'invalid';

interface Result {
  inserted: number;
  duplicates: number;
  invalid: number;
  perRep: Record<string, number>;
}

const MAX_FILE_MB = 15;
const PREVIEW_LIMIT = 200;

export function UploadWizard({ reps }: { reps: Rep[] }) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ValidatedLead[]>([]);
  const [parsing, setParsing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [mode, setMode] = useState<Mode>(reps.length ? 'round_robin' : 'none');
  const [repId, setRepId] = useState<string>(reps[0]?.id ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const valid = useMemo(() => rows.filter((r) => r.errors.length === 0), [rows]);
  const invalid = rows.length - valid.length;
  const shown = useMemo(
    () =>
      rows
        .filter((r) => (filter === 'all' ? true : filter === 'valid' ? !r.errors.length : r.errors.length))
        .slice(0, PREVIEW_LIMIT),
    [rows, filter],
  );

  const parseFile = useCallback(
    async (file: File) => {
      if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
        toast('Please upload a .xlsx, .xls or .csv file', 'error');
        return;
      }
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        toast(`File exceeds ${MAX_FILE_MB} MB`, 'error');
        return;
      }
      setParsing(true);
      setResult(null);
      try {
        const XLSX = await import('xlsx');
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', raw: false, cellDates: false });
        const sheet = wb.Sheets[wb.SheetNames[0]!];
        if (!sheet) throw new Error('Workbook has no sheets');
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true });
        if (json.length === 0) throw new Error('No data rows found');
        if (json.length > 10_000) throw new Error('Maximum 10,000 rows per upload');
        const validated = validateLeads(json.map(mapRow));
        if (validated.every((v) => !v.raw.phone_number)) {
          throw new Error('Could not find a phone column. Expected a header like "Phone" or "Mobile".');
        }
        setRows(validated);
        setFileName(file.name);
        setFilter(validated.some((v) => v.errors.length) ? 'invalid' : 'all');
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Could not parse file', 'error');
      } finally {
        setParsing(false);
      }
    },
    [toast],
  );

  async function downloadTemplate() {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet([
      { 'Full Name': 'Jane Doe', Phone: '(415) 555-0134', Email: 'jane@example.com', 'Visa Status': 'STEM OPT', Notes: '' },
      { 'Full Name': 'Raj Patel', Phone: '646-555-0199', Email: 'raj@example.com', 'Visa Status': 'H-1B', Notes: 'Referred' },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Candidates');
    XLSX.writeFile(wb, 'syncra-crm-candidates-template.xlsx');
  }

  async function submit() {
    if (!valid.length) return;
    if (mode === 'rep' && !repId) {
      toast('Choose a sales rep', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/candidates/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: valid.map((v) => v.raw),
          assignment: { mode, rep_id: mode === 'rep' ? repId : undefined },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Upload failed');
      setResult(data);
      toast(`Imported ${data.inserted} candidates`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setRows([]);
    setFileName(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  const repName = (id: string) =>
    id === 'unassigned' ? 'Unassigned' : (reps.find((r) => r.id === id)?.full_name ?? 'Rep');

  // ── Result screen ──────────────────────────────────────────────────────
  if (result) {
    return (
      <Card className="mx-auto max-w-2xl p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-neon-emerald/10 ring-1 ring-neon-emerald/30">
          <CheckCircle2 className="h-7 w-7 text-neon-emerald" />
        </div>
        <h2 className="text-lg font-semibold text-white">Import complete</h2>
        <div className="mt-6 grid grid-cols-3 gap-3">
          {[
            ['Imported', result.inserted, 'text-neon-emerald'],
            ['Duplicates skipped', result.duplicates, 'text-neon-amber'],
            ['Invalid rows', result.invalid + invalid, 'text-neon-rose'],
          ].map(([label, value, color]) => (
            <div key={label as string} className="rounded-xl border hairline bg-white/[0.02] p-4">
              <p className={cn('font-mono text-2xl font-semibold', color as string)}>{value as number}</p>
              <p className="mt-1 text-xs text-slate-500">{label}</p>
            </div>
          ))}
        </div>
        {Object.keys(result.perRep).length > 0 && (
          <div className="mt-6 text-left">
            <p className="label">Distribution</p>
            <ul className="divide-y divide-white/[0.04] rounded-xl border hairline">
              {Object.entries(result.perRep).map(([id, n]) => (
                <li key={id} className="flex justify-between px-4 py-2.5 text-sm">
                  <span className="text-slate-300">{repName(id)}</span>
                  <span className="font-mono text-slate-100">{n}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-8 flex justify-center gap-3">
          <Button onClick={reset}>
            <RotateCcw className="h-4 w-4" /> Upload another
          </Button>
          <Link href="/admin/leads">
            <Button variant="primary">
              View leads <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </Card>
    );
  }

  // ── Dropzone ───────────────────────────────────────────────────────────
  if (!rows.length) {
    return (
      <div className="space-y-4">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) parseFile(f);
          }}
          className={cn(
            'glass flex cursor-pointer flex-col items-center justify-center border-dashed px-6 py-20 text-center transition',
            dragOver ? 'border-neon-cyan/60 bg-neon-cyan/[0.04] shadow-glow' : 'hover:border-white/20',
          )}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && parseFile(e.target.files[0])}
          />
          <div className="mb-4 rounded-2xl bg-neon-cyan/10 p-4 ring-1 ring-neon-cyan/20">
            <UploadCloud className={cn('h-8 w-8 text-neon-cyan', parsing && 'animate-pulse')} />
          </div>
          <p className="text-sm font-medium text-slate-100">{parsing ? 'Parsing…' : 'Drop your spreadsheet here'}</p>
          <p className="mt-1 text-xs text-slate-500">.xlsx, .xls, or .csv up to {MAX_FILE_MB} MB</p>
          <span className="mt-4 inline-flex items-center gap-2 rounded-xl bg-neon-cyan px-4 py-2 text-xs font-medium text-ink-950 shadow-glow transition hover:brightness-110">
            <FileSpreadsheet className="h-4 w-4" /> Upload Excel / CSV file
          </span>
        </label>
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border hairline bg-white/[0.015] px-4 py-3 text-xs text-slate-500 sm:flex-row sm:items-center">
          <span>
            Recognized columns: <span className="text-slate-300">Full Name</span> (or First/Last),{' '}
            <span className="text-slate-300">Phone</span>, <span className="text-slate-300">Email</span>,{' '}
            <span className="text-slate-300">Visa Status</span>, <span className="text-slate-300">Notes</span>
          </span>
          <Button size="sm" variant="ghost" onClick={downloadTemplate}>
            <Download className="h-3.5 w-3.5" /> Template
          </Button>
        </div>
      </div>
    );
  }

  // ── Preview + assignment ───────────────────────────────────────────────
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <Card className="min-w-0 overflow-hidden">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-neon-cyan" /> {fileName}
            </span>
          }
          subtitle={`${rows.length.toLocaleString()} rows parsed`}
          action={
            <Button size="sm" variant="ghost" onClick={reset}>
              <RotateCcw className="h-3.5 w-3.5" /> Change file
            </Button>
          }
        />
        <div className="flex gap-1 border-b hairline px-4 py-2">
          {(
            [
              ['all', `All ${rows.length}`],
              ['valid', `Valid ${valid.length}`],
              ['invalid', `Issues ${invalid}`],
            ] as [Filter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs transition',
                filter === key ? 'bg-white/[0.07] text-white' : 'text-slate-500 hover:text-slate-200',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full min-w-[760px]">
            <thead className="sticky top-0 z-10 bg-ink-900/95 backdrop-blur">
              <tr className="border-b hairline">
                <th className="table-head w-14">Row</th>
                <th className="table-head">Name</th>
                <th className="table-head">Phone</th>
                <th className="table-head">Email</th>
                <th className="table-head">Visa</th>
                <th className="table-head">Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {shown.map((r) => (
                <tr key={r.rowNumber} className={r.errors.length ? 'bg-neon-rose/[0.03]' : undefined}>
                  <td className="table-cell font-mono text-xs text-slate-500">{r.rowNumber}</td>
                  <td className="table-cell text-slate-100">{r.full_name || <span className="text-slate-600">—</span>}</td>
                  <td className="table-cell">
                    {r.phone_number ? (
                      <div>
                        <p className="font-mono text-xs text-slate-200">{r.phone_number}</p>
                        <p className="text-[11px] text-slate-500">{formatUSPhone(r.phone_number)}</p>
                      </div>
                    ) : (
                      <span className="font-mono text-xs text-neon-rose/80">{r.raw.phone_number || '—'}</span>
                    )}
                  </td>
                  <td className="table-cell text-xs">{r.email ?? <span className="text-slate-600">—</span>}</td>
                  <td className="table-cell">{r.visa_status ? <Badge>{r.visa_status}</Badge> : <span className="text-slate-600">—</span>}</td>
                  <td className="table-cell">
                    {r.errors.length ? (
                      <span className="flex items-center gap-1.5 text-xs text-neon-rose">
                        <AlertTriangle className="h-3.5 w-3.5" /> {r.errors.join(', ')}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 text-xs text-neon-emerald">
                        <CheckCircle2 className="h-3.5 w-3.5" /> {r.warnings.length ? r.warnings.join(', ') : 'Ready'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === PREVIEW_LIMIT && (
            <p className="px-4 py-3 text-center text-xs text-slate-500">Showing first {PREVIEW_LIMIT} rows</p>
          )}
        </div>
      </Card>

      <div className="space-y-4">
        <Card className="p-5">
          <p className="label">Summary</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border hairline bg-white/[0.02] p-3">
              <p className="font-mono text-xl text-neon-emerald">{valid.length}</p>
              <p className="text-[11px] text-slate-500">ready to import</p>
            </div>
            <div className="rounded-xl border hairline bg-white/[0.02] p-3">
              <p className="font-mono text-xl text-neon-rose">{invalid}</p>
              <p className="text-[11px] text-slate-500">will be skipped</p>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            Numbers already in the CRM are detected and skipped on import.
          </p>
        </Card>

        <Card className="p-5">
          <p className="label">Assignment</p>
          <div className="space-y-2">
            {(
              [
                ['round_robin', Shuffle, 'Round-robin', `Balance across ${reps.length} active rep${reps.length === 1 ? '' : 's'}`],
                ['rep', UserRound, 'Specific rep', 'Assign all to one rep'],
                ['none', Inbox, 'Leave unassigned', 'Assign later from Leads'],
              ] as [Mode, typeof Shuffle, string, string][]
            ).map(([key, Icon, title, desc]) => {
              const disabled = key !== 'none' && reps.length === 0;
              return (
                <button
                  key={key}
                  disabled={disabled}
                  onClick={() => setMode(key)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition disabled:opacity-40',
                    mode === key
                      ? 'border-neon-cyan/40 bg-neon-cyan/[0.05] shadow-glow'
                      : 'hairline bg-white/[0.015] hover:border-white/15',
                  )}
                >
                  <Icon className={cn('mt-0.5 h-4 w-4', mode === key ? 'text-neon-cyan' : 'text-slate-500')} />
                  <span>
                    <span className="block text-sm text-slate-100">{title}</span>
                    <span className="block text-xs text-slate-500">{desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {mode === 'rep' && (
            <select value={repId} onChange={(e) => setRepId(e.target.value)} className="field mt-3">
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.full_name ?? r.email}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="primary"
            size="lg"
            className="mt-5 w-full"
            disabled={!valid.length}
            loading={submitting}
            onClick={submit}
          >
            Import {valid.length.toLocaleString()} candidates
          </Button>
        </Card>
      </div>
    </div>
  );
}
