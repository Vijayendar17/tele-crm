/**
 * Lead import helpers shared by the browser (preview) and the server (authoritative
 * re-validation). Never trust the client: the bulk API re-runs `validateLead`.
 */
import { normalizeUSPhone } from './phone';

export interface RawLead {
  full_name: string;
  phone_number: string;
  email: string;
  visa_status: string;
  notes: string;
}

export interface ValidatedLead {
  rowNumber: number;
  raw: RawLead;
  full_name: string;
  phone_number: string | null; // E.164 when valid
  email: string | null;
  visa_status: string | null;
  notes: string | null;
  errors: string[];
  warnings: string[];
  duplicateInFile?: boolean;
}

export interface CleanLead {
  full_name: string;
  phone_number: string;
  email: string | null;
  visa_status: string | null;
  notes: string | null;
}

const ALIASES: Record<keyof RawLead | 'first_name' | 'last_name', string[]> = {
  full_name: ['full name', 'name', 'candidate name', 'candidate', 'fullname', 'contact name', 'lead name'],
  first_name: ['first name', 'firstname', 'first', 'given name'],
  last_name: ['last name', 'lastname', 'last', 'surname', 'family name'],
  phone_number: [
    'phone',
    'phone number',
    'phone no',
    'mobile',
    'mobile number',
    'cell',
    'cell phone',
    'contact',
    'contact number',
    'telephone',
    'tel',
    'number',
  ],
  email: ['email', 'e mail', 'email address', 'mail', 'email id'],
  visa_status: ['visa', 'visa status', 'visa type', 'work authorization', 'work auth', 'immigration status'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks'],
};

function normHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pick(row: Record<string, unknown>, keys: string[]): string {
  for (const [k, v] of Object.entries(row)) {
    if (keys.includes(normHeader(k)) && v !== null && v !== undefined && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  return '';
}

export function mapRow(row: Record<string, unknown>): RawLead {
  let full_name = pick(row, ALIASES.full_name);
  if (!full_name) {
    full_name = [pick(row, ALIASES.first_name), pick(row, ALIASES.last_name)].filter(Boolean).join(' ');
  }
  return {
    full_name,
    phone_number: pick(row, ALIASES.phone_number),
    email: pick(row, ALIASES.email),
    visa_status: pick(row, ALIASES.visa_status),
    notes: pick(row, ALIASES.notes),
  };
}

/** Canonicalize common visa spellings: "h1b" → "H-1B", "stem-opt" → "STEM OPT" … */
export function normalizeVisa(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  const k = v.toLowerCase().replace(/[^a-z0-9]/g, '');
  const map: Record<string, string> = {
    opt: 'OPT',
    f1opt: 'OPT',
    stemopt: 'STEM OPT',
    stem: 'STEM OPT',
    stemext: 'STEM OPT',
    cpt: 'CPT',
    h1b: 'H-1B',
    h1: 'H-1B',
    h4ead: 'H4 EAD',
    h4: 'H4 EAD',
    l2ead: 'L2 EAD',
    l2: 'L2 EAD',
    gc: 'Green Card',
    greencard: 'Green Card',
    lpr: 'Green Card',
    permanentresident: 'Green Card',
    gcead: 'GC EAD',
    usc: 'US Citizen',
    citizen: 'US Citizen',
    uscitizen: 'US Citizen',
  };
  return map[k] ?? v.slice(0, 50);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateLead(raw: RawLead, rowNumber: number): ValidatedLead {
  const errors: string[] = [];
  const warnings: string[] = [];

  const full_name = raw.full_name.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!full_name) errors.push('Missing name');

  const phone = normalizeUSPhone(raw.phone_number);
  if (!raw.phone_number) errors.push('Missing phone');
  else if (!phone) errors.push('Invalid US phone');

  let email: string | null = raw.email.trim().toLowerCase() || null;
  if (email && !EMAIL_RE.test(email)) {
    warnings.push('Invalid email dropped');
    email = null;
  }

  return {
    rowNumber,
    raw,
    full_name,
    phone_number: phone,
    email,
    visa_status: normalizeVisa(raw.visa_status),
    notes: raw.notes.trim().slice(0, 2000) || null,
    errors,
    warnings,
  };
}

/** Validate many rows and flag duplicate phone numbers inside the same file. */
export function validateLeads(rows: RawLead[], firstRowNumber = 2): ValidatedLead[] {
  const seen = new Set<string>();
  return rows.map((r, i) => {
    const v = validateLead(r, i + firstRowNumber);
    if (v.phone_number) {
      if (seen.has(v.phone_number)) {
        v.duplicateInFile = true;
        v.errors.push('Duplicate in file');
      } else seen.add(v.phone_number);
    }
    return v;
  });
}

export function toCleanLead(v: ValidatedLead): CleanLead {
  return {
    full_name: v.full_name,
    phone_number: v.phone_number!,
    email: v.email,
    visa_status: v.visa_status,
    notes: v.notes,
  };
}
