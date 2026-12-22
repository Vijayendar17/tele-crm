import type { CandidateStatus } from './constants';

export type Role = 'admin' | 'sales';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export interface Candidate {
  id: string;
  full_name: string;
  phone_number: string;
  /** Not loaded for sales reps: they never see lead email addresses. */
  email?: string | null;
  visa_status: string | null;
  status: CandidateStatus;
  notes: string | null;
  assigned_to: string | null;
  follow_up_at: string | null;
  do_not_call: boolean;
  last_called_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallLog {
  id: string;
  candidate_id: string | null;
  sales_rep_id: string | null;
  /** Provider outbound call leg ID (Twilio child-leg `CallSid`) */
  telnyx_call_control_id: string | null;
  /** Provider conversation/session ID (Twilio browser-leg `CallSid`) */
  telnyx_call_session_id: string | null;
  duration_seconds: number | null;
  call_status: string;
  hangup_cause: string | null;
  disposition: string | null;
  notes: string | null;
  recording_storage_path: string | null;
  /** Provider recording ID (Twilio `RecordingSid`) */
  telnyx_recording_id: string | null;
  recording_requested_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  created_at: string;
}

/** Shape returned by the sales-safe `get_my_call_logs` RPC (no recording columns). */
export interface SafeCallLog {
  id: string;
  candidate_id: string | null;
  duration_seconds: number | null;
  call_status: string;
  disposition: string | null;
  notes: string | null;
  created_at: string;
  has_recording: boolean;
}

export interface RepPerformance {
  rep_id: string;
  full_name: string | null;
  email: string;
  is_active: boolean;
  leads_assigned: number;
  calls: number;
  connected: number;
  talk_seconds: number;
}

export interface DailyCallStat {
  day: string;
  calls: number;
  connected: number;
  talk_seconds: number;
}

export type FinanceEntryType = 'revenue' | 'expense';
export type FinanceEntryStatus = 'cleared' | 'pending';

export interface FinanceEntry {
  id: string;
  type: FinanceEntryType;
  title: string;
  category: string;
  amount: number;
  entry_date: string; // YYYY-MM-DD
  payment_method: string;
  status: FinanceEntryStatus;
  candidate_id: string | null;
  rep_id: string | null;
  notes: string | null;
  created_at: string;
}
