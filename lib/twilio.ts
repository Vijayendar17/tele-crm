import 'server-only';
import twilio from 'twilio';
import type { CallStatus } from './constants';

export interface TwilioConfig {
  accountSid: string;
  apiKeySid: string;
  apiKeySecret: string;
  fromNumber: string;
  twimlAppSid: string;
  authToken: string | null;
}

export function getTwilioConfig(): TwilioConfig {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const apiKeySid = process.env.TWILIO_API_KEY_SID?.trim();
  const apiKeySecret = process.env.TWILIO_API_KEY_SECRET?.trim();
  const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim();
  const twimlAppSid = process.env.TWILIO_TWIML_APP_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() || null;

  if (!accountSid || !apiKeySid || !apiKeySecret || !fromNumber || !twimlAppSid) {
    throw new Error(
      'Twilio is not fully configured. Set TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_FROM_NUMBER and run `npm run setup-twilio`.',
    );
  }
  return { accountSid, apiKeySid, apiKeySecret, fromNumber, twimlAppSid, authToken };
}

export function isTwilioConfigured(): boolean {
  try {
    getTwilioConfig();
    return true;
  } catch {
    return false;
  }
}

/** REST auth: Account SID + Auth Token when set (works with any key restrictions), else the API key. */
function basicAuthHeader(cfg: TwilioConfig): string {
  const creds = cfg.authToken ? `${cfg.accountSid}:${cfg.authToken}` : `${cfg.apiKeySid}:${cfg.apiKeySecret}`;
  return `Basic ${Buffer.from(creds).toString('base64')}`;
}

// ─── Voice SDK access tokens ───────────────────────────────────────────────

export function twilioIdentity(userId: string): string {
  return `telecrm_${userId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`;
}

const TOKEN_TTL_SECONDS = 3600;

/** Mints a Twilio Voice access token (outgoing calls only) for the signed-in rep. */
export function createTwilioVoiceToken(user: { id: string }): { token: string; identity: string; ttl: number } {
  const cfg = getTwilioConfig();
  const identity = twilioIdentity(user.id);
  const { AccessToken } = twilio.jwt;
  const token = new AccessToken(cfg.accountSid, cfg.apiKeySid, cfg.apiKeySecret, {
    identity,
    ttl: TOKEN_TTL_SECONDS,
  });
  token.addGrant(new AccessToken.VoiceGrant({ outgoingApplicationSid: cfg.twimlAppSid, incomingAllow: false }));
  return { token: token.toJwt(), identity, ttl: TOKEN_TTL_SECONDS };
}

// ─── Recordings ────────────────────────────────────────────────────────────

export async function downloadTwilioRecording(recordingUrl: string): Promise<Buffer> {
  const cfg = getTwilioConfig();
  let parsed: URL;
  try {
    parsed = new URL(recordingUrl);
  } catch {
    throw new Error(`Invalid recording URL: ${recordingUrl}`);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'api.twilio.com') {
    throw new Error(`Refusing to download recording from untrusted host: ${recordingUrl}`);
  }
  if (!parsed.pathname.endsWith('.mp3')) parsed.pathname += '.mp3';

  const res = await fetch(parsed.toString(), {
    headers: { Authorization: basicAuthHeader(cfg) },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Twilio recording download failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength === 0) throw new Error('Downloaded Twilio recording is empty');
  return buf;
}

// ─── Webhooks ──────────────────────────────────────────────────────────────

/** Parses a Twilio form-encoded webhook body into a flat object. */
export function parseTwilioParams(rawBody: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(rawBody));
}

/**
 * Verifies `X-Twilio-Signature` with TWILIO_AUTH_TOKEN. Twilio signs webhooks with the
 * account Auth Token (API keys cannot be used), so verification is skipped when it is unset.
 */
export function isTwilioWebhookAuthorized(
  headers: Headers,
  nextUrl: { pathname: string; search: string; href: string },
  params: Record<string, string>,
): boolean {
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  if (!authToken) return true;
  const signature = headers.get('x-twilio-signature');
  if (!signature) return false;

  const urls = new Set<string>();
  const configured = process.env.TWILIO_WEBHOOK_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) urls.add(`${configured}${nextUrl.pathname}${nextUrl.search}`);
  const proto = headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  const host = headers.get('x-forwarded-host')?.split(',')[0]?.trim() || headers.get('host')?.trim();
  if (host) urls.add(`${proto}://${host}${nextUrl.pathname}${nextUrl.search}`);
  urls.add(nextUrl.href);

  const ok = Array.from(urls).some((url) => twilio.validateRequest(authToken, signature, url, params));
  if (!ok) console.warn('[twilio-webhook] signature verification failed', { candidateUrls: Array.from(urls) });
  return ok;
}

// ─── Phone & status helpers ────────────────────────────────────────────────

/** Normalizes a US or international phone number into strict E.164 (`+12019089614`). */
export function toE164(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (!/^[1-9]\d{6,14}$/.test(digits)) {
    throw new Error(`Invalid E.164 phone number: ${phone}`);
  }
  return `+${digits}`;
}

export function resolveWebhookBaseUrl(headers: Headers, fallbackOrigin: string): string {
  const proto = headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  const host = headers.get('x-forwarded-host')?.split(',')[0]?.trim() || headers.get('host')?.trim();
  if (host && /\.(trycloudflare\.com|ngrok(-free)?\.(app|io|dev))$/i.test(host)) {
    return `${proto}://${host}`;
  }
  const configured = process.env.TWILIO_WEBHOOK_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
    return `${proto}://${host}`;
  }
  return fallbackOrigin.replace(/\/+$/, '');
}

/** Maps a terminal Twilio `CallStatus` to our call status. */
export function mapTwilioCallStatus(raw: string | undefined, answered: boolean): CallStatus {
  if (answered) return 'completed';
  switch ((raw ?? '').toLowerCase()) {
    case 'busy':
      return 'busy';
    case 'canceled':
      return 'canceled';
    case 'failed':
      return 'failed';
    default:
      return 'no-answer';
  }
}

// ─── Account health (admin banner) ─────────────────────────────────────────

export type TwilioHealth = { ok: true } | { ok: false; code: string; message: string };

let healthCache: { at: number; value: TwilioHealth } | null = null;
const HEALTH_TTL_MS = 60_000;

/** Checks the Twilio account is active and has a positive balance. Cached 60s. */
export async function getTwilioHealth(): Promise<TwilioHealth> {
  if (healthCache && Date.now() - healthCache.at < HEALTH_TTL_MS) return healthCache.value;

  let value: TwilioHealth;
  try {
    const cfg = getTwilioConfig();
    const base = `https://api.twilio.com/2010-04-01/Accounts/${cfg.accountSid}`;
    const opts = { headers: { Authorization: basicAuthHeader(cfg) }, cache: 'no-store' as const, signal: AbortSignal.timeout(4000) };
    const res = await fetch(`${base}.json`, opts);
    if (res.status === 401) {
      value = { ok: false, code: 'http_401', message: 'Twilio rejected the API key (401). Check TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID and TWILIO_API_KEY_SECRET.' };
    } else if (!res.ok) {
      value = { ok: false, code: `http_${res.status}`, message: `Twilio account check failed (${res.status}). Reps may not be able to make calls.` };
    } else {
      const acct = (await res.json()) as { status?: string };
      if (acct.status && acct.status !== 'active') {
        value = { ok: false, code: `account_${acct.status}`, message: `Twilio account is ${acct.status}. Reps cannot make calls.` };
      } else {
        const bal = await fetch(`${base}/Balance.json`, opts).then((r) => (r.ok ? r.json() : null)).catch(() => null) as
          | { balance?: string }
          | null;
        value =
          bal?.balance !== undefined && Number(bal.balance) <= 0
            ? { ok: false, code: 'insufficient_balance', message: 'Twilio account balance is empty. Reps cannot make calls until funds are added in the Twilio Console (Billing).' }
            : { ok: true };
      }
    }
  } catch (e) {
    value = {
      ok: false,
      code: 'unreachable',
      message:
        e instanceof Error && e.message.includes('not fully configured')
          ? 'Twilio is not configured. Reps cannot make calls.'
          : 'Could not reach Twilio to check calling status.',
    };
  }
  healthCache = { at: Date.now(), value };
  return value;
}
