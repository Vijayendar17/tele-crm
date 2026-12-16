'use client';

import { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

interface Field {
  id: string;
  name: string;
}
interface Row {
  id: string;
  data: Record<string, string>;
}

async function call<T = unknown>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/admin/pipeline-sheet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Could not save the change');
  return json.result as T;
}

/** Admin-only spreadsheet under the Pipeline board: add any number of columns and rows, edit cells inline. */
export function PipelineSheet() {
  const toast = useToast();
  const [fields, setFields] = useState<Field[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newField, setNewField] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/admin/pipeline-sheet', { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'Could not load the sheet');
        setFields(j.fields);
        setRows(j.rows);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const fail = (e: unknown) => toast(e instanceof Error ? e.message : 'Something went wrong', 'error');

  const addField = async () => {
    const name = newField.trim();
    if (!name) return;
    setBusy(true);
    try {
      const f = await call<Field>({ action: 'add_field', name });
      setFields((fs) => [...fs, f]);
      setNewField('');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const renameField = (f: Field, name: string) => {
    name = name.trim();
    if (!name || name === f.name) return;
    setFields((fs) => fs.map((x) => (x.id === f.id ? { ...x, name } : x)));
    call({ action: 'rename_field', id: f.id, name }).catch(fail);
  };

  const deleteField = (f: Field) => {
    if (!confirm(`Delete the column "${f.name}" and everything in it?`)) return;
    setFields((fs) => fs.filter((x) => x.id !== f.id));
    call({ action: 'delete_field', id: f.id }).catch(fail);
  };

  const addRow = async () => {
    setBusy(true);
    try {
      const r = await call<Row>({ action: 'add_row' });
      setRows((rs) => [...rs, r]);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const deleteRow = (r: Row) => {
    if (Object.values(r.data).some(Boolean) && !confirm('Delete this row?')) return;
    setRows((rs) => rs.filter((x) => x.id !== r.id));
    call({ action: 'delete_row', id: r.id }).catch(fail);
  };

  const setCell = (r: Row, f: Field, value: string) => {
    if ((r.data[f.id] ?? '') === value) return;
    setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, data: { ...x.data, [f.id]: value } } : x)));
    call({ action: 'set_cell', row: r.id, field: f.id, value }).catch(fail);
  };

  return (
    <section className="mt-8 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-base font-medium text-slate-100">Custom pipeline</h2>
          <p className="text-xs text-slate-500">Add your own columns and rows. Click any cell to edit it; changes save on their own.</p>
        </div>
        <form
          className="flex gap-2 sm:ml-auto"
          onSubmit={(e) => {
            e.preventDefault();
            addField();
          }}
        >
          <input
            className="field w-48"
            placeholder="New column name"
            value={newField}
            maxLength={60}
            onChange={(e) => setNewField(e.target.value)}
          />
          <button
            type="submit"
            disabled={busy || !newField.trim()}
            className="flex items-center gap-1 rounded-xl bg-neon-cyan px-3 text-sm font-medium text-ink-950 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Column
          </button>
        </form>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 py-6 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </p>
      ) : error ? (
        <p className="py-6 text-xs text-rose-400">{error}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border hairline">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-white/[0.03]">
                <th className="w-10 border-b hairline px-2 py-2 text-left text-xs font-normal text-slate-500">#</th>
                {fields.map((f) => (
                  <th key={f.id} className="group min-w-[11rem] border-b border-l hairline p-0 text-left">
                    <div className="flex items-center">
                      <input
                        defaultValue={f.name}
                        maxLength={60}
                        onBlur={(e) => renameField(f, e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        className="w-full bg-transparent px-3 py-2 text-xs font-medium uppercase tracking-wide text-slate-300 outline-none focus:bg-white/5"
                        aria-label="Column name"
                      />
                      <button
                        onClick={() => deleteField(f)}
                        className="mr-1 rounded p-1 text-slate-600 opacity-0 hover:text-rose-400 group-hover:opacity-100"
                        aria-label={`Delete column ${f.name}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </th>
                ))}
                <th className="w-10 border-b hairline" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="group hover:bg-white/[0.02]">
                  <td className="border-b hairline px-2 py-1.5 text-xs text-slate-600">{i + 1}</td>
                  {fields.map((f) => (
                    <td key={f.id} className="border-b border-l hairline p-0">
                      <input
                        defaultValue={r.data[f.id] ?? ''}
                        onBlur={(e) => setCell(r, f, e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        className="w-full bg-transparent px-3 py-2 text-slate-200 outline-none focus:bg-white/5 focus:ring-1 focus:ring-inset focus:ring-neon-cyan/50"
                      />
                    </td>
                  ))}
                  <td className="border-b hairline px-1 text-center">
                    <button
                      onClick={() => deleteRow(r)}
                      className="rounded p-1 text-slate-600 opacity-0 hover:text-rose-400 group-hover:opacity-100"
                      aria-label="Delete row"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {fields.length === 0 && (
                <tr>
                  <td colSpan={2} className="px-3 py-6 text-center text-xs text-slate-600">
                    Add a column to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <button
            onClick={addRow}
            disabled={busy || fields.length === 0}
            className="flex w-full items-center gap-1 px-3 py-2 text-xs text-slate-400 hover:bg-white/5 hover:text-white disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Add row
          </button>
        </div>
      )}
    </section>
  );
}
