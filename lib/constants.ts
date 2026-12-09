export const CANDIDATE_STATUSES = [
  'New',
  'Contacted',
  'Follow-up',
  'Interested',
  'Closed',
  'Not Interested',
] as const;

export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

export const VISA_OPTIONS = [
  'OPT',
  'STEM OPT',
  'CPT',
  'H-1B',
  'H4 EAD',
  'L2 EAD',
  'Green Card',
  'GC EAD',
  'US Citizen',
  'Other',
] as const;

export const CALL_STATUSES = [
  'initiated',
  'ringing',
  'answered',
  'completed',
  'no-answer',
  'busy',
  'rejected',
  'canceled',
  'failed',
] as const;

export type CallStatus = (typeof CALL_STATUSES)[number];

export const CALL_DISPOSITIONS = [
  'Connected',
  'Voicemail',
  'No Answer',
  'Callback Requested',
  'Interested',
  'Not Interested',
  'Wrong Number',
] as const;

export type CallDisposition = (typeof CALL_DISPOSITIONS)[number];

export const TERMINAL_CALL_STATUSES: CallStatus[] = [
  'completed',
  'no-answer',
  'busy',
  'rejected',
  'canceled',
  'failed',
];

export const RECORDINGS_BUCKET = 'call-recordings';
export const SIGNED_URL_TTL_SECONDS = 60;

export const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || 'America/New_York';

/** Ordering used by the dialer queue: what a rep should work on first. */
export const STATUS_PRIORITY: Record<CandidateStatus, number> = {
  'Follow-up': 0,
  New: 1,
  Interested: 2,
  Contacted: 3,
  Closed: 4,
  'Not Interested': 5,
};
