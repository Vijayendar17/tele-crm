/**
 * US phone helpers. All numbers are stored in E.164: +1XXXXXXXXXX
 * Validates NANP rules: area code and exchange must start with 2-9.
 */

const NANP_TEN_DIGIT = /^[2-9]\d{2}[2-9]\d{6}$/;
export const E164_US = /^\+1[2-9]\d{2}[2-9]\d{6}$/;

export function normalizeUSPhone(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  let s = String(input).trim();
  if (!s) return null;

  // Excel sometimes yields numeric cells as "5551234567.0"
  if (/^\d+\.0+$/.test(s)) s = s.split('.')[0];
  // Excel scientific notation, e.g. 5.55123E+9 → attempt exact conversion
  if (/^\d(\.\d+)?e\+\d+$/i.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) s = n.toFixed(0);
  }
  // Drop extensions: "555-123-4567 ext 22", "x22", "#22"
  s = s.replace(/\s*(?:ext\.?|extension|x|#)\s*\d+\s*$/i, '');

  const digits = s.replace(/\D/g, '');
  let ten: string;
  if (digits.length === 10) ten = digits;
  else if (digits.length === 11 && digits.startsWith('1')) ten = digits.slice(1);
  else return null;

  if (!NANP_TEN_DIGIT.test(ten)) return null;
  return `+1${ten}`;
}

export function isE164US(value: string | null | undefined): value is string {
  return !!value && E164_US.test(value);
}

/** +15551234567 → (555) 123-4567 */
export function formatUSPhone(e164: string | null | undefined): string {
  if (!e164) return '—';
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}
