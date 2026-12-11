import 'server-only';
import crypto from 'node:crypto';
import type { CallStatus } from './constants';

export interface SignalWireConfig {
  space: string;
  projectId: string;
  apiToken: string;
  fromNumber: string;
  swmlAddress: string;
  signingKey: string | null;
}

export function getSignalWireConfig(): SignalWireConfig {
  const space = process.env.SIGNALWIRE_SPACE?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const projectId = process.env.SIGNALWIRE_PROJECT_ID?.trim();
  const apiToken = process.env.SIGNALWIRE_API_TOKEN?.trim();
  const fromNumber = process.env.SIGNALWIRE_FROM_NUMBER?.trim();
  const swmlAddress = process.env.SIGNALWIRE_SWML_ADDRESS?.trim();
  const signingKey = process.env.SIGNALWIRE_SIGNING_KEY?.trim() || null;

  if (!space || !projectId || !apiToken || !fromNumber || !swmlAddress) {
    throw new Error(
      'SignalWire is not fully configured. Set SIGNALWIRE_SPACE, SIGNALWIRE_PROJECT_ID, SIGNALWIRE_API_TOKEN, SIGNALWIRE_FROM_NUMBER and run `npm run setup-signalwire`.',
    );
  }

  return { space, projectId, apiToken, fromNumber, swmlAddress, signingKey };
}

export function isSignalWireConfigured(): boolean {
  try {
    getSignalWireConfig();
    return true;
  } catch {
    return false;
  }
}

function basicAuthHeader(projectId: string, apiToken: string): string {
  return `Basic ${Buffer.from(`${projectId}:${apiToken}`).toString('base64')}`;
}

// ─── Call Fabric Subscriber Access Tokens (SAT) ────────────────────────────

export function signalwireSubscriberRef(userId: string): string {
  return `telecrm_${userId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`;
}

export interface SignalWireTokenResult {
  token: string;
  refreshToken: string | null;
  subscriberId: string;
  reference: string;
  swmlAddress: string;
  fromNumber: string;
}

/**
 * Mints a SignalWire Call Fabric Subscriber Access Token (SAT) for the signed-in rep.
 * SignalWire idempotently creates the subscriber on first token request for `reference`.
 */
export async function createSignalWireSubscriberToken(user: {
  id: string;
}): Promise<SignalWireTokenResult> {
  const cfg = getSignalWireConfig();
  const reference = signalwireSubscriberRef(user.id);

  const res = await fetch(`https://${cfg.space}/api/fabric/subscribers/tokens`, {
    method: 'POST',
    headers: {
      Authorization: basicAuthHeader(cfg.projectId, cfg.apiToken),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ reference }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`SignalWire subscriber token request failed (${res.status}): ${bodyText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    subscriber_id?: string;
    token?: string;
    refresh_token?: string;
  };
  if (!data.token || !data.subscriber_id) {
    throw new Error('SignalWire subscriber token response missing token or subscriber_id');
  }

  return {
    token: data.token,
    refreshToken: data.refresh_token ?? null,
    subscriberId: data.subscriber_id,
    reference,
    swmlAddress: cfg.swmlAddress,
    fromNumber: cfg.fromNumber,
  };
}

// ─── Recordings ────────────────────────────────────────────────────────────

function isAllowedSignalWireMediaHost(rawUrl: string, space: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    return h === space.toLowerCase() || h.endsWith('.signalwire.com');
  } catch {
    return false;
  }
}

export async function downloadSignalWireRecording(recordingUrl: string): Promise<Buffer> {
  const cfg = getSignalWireConfig();
  if (!isAllowedSignalWireMediaHost(recordingUrl, cfg.space)) {
    throw new Error(`Refusing to download recording from untrusted host: ${recordingUrl}`);
  }

  const res = await fetch(recordingUrl, {
    headers: { Authorization: basicAuthHeader(cfg.projectId, cfg.apiToken) },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`SignalWire recording download failed (${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength === 0) throw new Error('Downloaded SignalWire recording is empty');
  return buf;
}

// ─── Webhook signature verification (HMAC-SHA256 / HMAC-SHA1) ─────────────

function timingSafeStrEqual(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr.trim(), 'utf8');
  const b = Buffer.from(bStr.trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Verifies SignalWire webhook signatures (`X-Signalwire-SHA256-Signature` or
 * `X-Signalwire-Signature`) computed over `fullUrl + rawBody` using `SIGNALWIRE_SIGNING_KEY`.
 */
export function verifySignalWireWebhookSignature(
  headers: Headers,
  requestUrls: string[],
  rawBody: string,
  signingKey: string,
): boolean {
  const sha256Sig = headers.get('x-signalwire-sha256-signature');
  const sha1Sig = headers.get('x-signalwire-signature');

  if (sha256Sig) {
    const actual = sha256Sig.trim().toLowerCase();
    return requestUrls.some((url) => {
      const digest = crypto.createHmac('sha256', signingKey).update(`${url}${rawBody}`, 'utf8').digest();
      return (
        timingSafeStrEqual(digest.toString('hex').toLowerCase(), actual) ||
        timingSafeStrEqual(digest.toString('base64'), sha256Sig.trim())
      );
    });
  }

  if (sha1Sig) {
    const actualHex = sha1Sig.trim().toLowerCase();
    return requestUrls.some((url) => {
      const digest = crypto.createHmac('sha1', signingKey).update(`${url}${rawBody}`, 'utf8').digest();
      return (
        timingSafeStrEqual(digest.toString('hex').toLowerCase(), actualHex) ||
        timingSafeStrEqual(digest.toString('base64'), sha1Sig.trim())
      );
    });
  }

  return false;
}

export function isSignalWireWebhookAuthorized(
  headers: Headers,
  nextUrl: { origin: string; pathname: string; search: string; href: string },
  rawBody: string,
): boolean {
  const signingKey = process.env.SIGNALWIRE_SIGNING_KEY?.trim();
  if (!signingKey) return true;

  const urls = new Set<string>();
  const configured = process.env.SIGNALWIRE_WEBHOOK_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) urls.add(`${configured}${nextUrl.pathname}${nextUrl.search}`);

  const proto = headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  const fwdHost = headers.get('x-forwarded-host')?.split(',')[0]?.trim() || headers.get('host')?.trim();
  if (fwdHost) urls.add(`${proto}://${fwdHost}${nextUrl.pathname}${nextUrl.search}`);

  urls.add(nextUrl.href);

  const ok = verifySignalWireWebhookSignature(headers, Array.from(urls), rawBody, signingKey);
  if (!ok) {
    console.warn('[signalwire-webhook] signature verification failed', {
      candidateUrls: Array.from(urls),
      hasSha256: Boolean(headers.get('x-signalwire-sha256-signature')),
      hasSha1: Boolean(headers.get('x-signalwire-signature')),
    });
  }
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

  const configured = process.env.SIGNALWIRE_WEBHOOK_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
    return `${proto}://${host}`;
  }
  return fallbackOrigin.replace(/\/+$/, '');
}

export function mapSignalWireCallStatus(rawState: string | undefined, answered: boolean, rawCause?: string): CallStatus {
  const state = (rawState ?? '').toLowerCase();
  const cause = (rawCause ?? '').toLowerCase();

  if (state === 'created') return 'initiated';
  if (state === 'ringing') return 'ringing';
  if (state === 'answered') return 'answered';

  if (answered) return 'completed';

  if (cause.includes('busy')) return 'busy';
  if (cause.includes('reject') || cause.includes('decline')) return 'rejected';
  if (cause.includes('cancel')) return 'canceled';
  if (cause.includes('no_answer') || cause.includes('no-answer') || cause.includes('timeout')) return 'no-answer';
  if (cause.includes('fail') || cause.includes('error') || cause.includes('unallocated')) return 'failed';

  switch (state) {
    case 'busy':
      return 'busy';
    case 'rejected':
    case 'declined':
      return 'rejected';
    case 'canceled':
    case 'cancelled':
      return 'canceled';
    case 'no-answer':
    case 'timeout':
      return 'no-answer';
    case 'failed':
      return 'failed';
    case 'ended':
    case 'completed':
      return 'no-answer';
    default:
      return 'no-answer';
  }
}

// ─── Account health (admin banner) ─────────────────────────────────────────

export type SignalWireHealth =
  | { ok: true }
  | { ok: false; code: string; message: string };

let healthCache: { at: number; value: SignalWireHealth } | null = null;
const HEALTH_TTL_MS = 60_000;

/**
 * Checks whether SignalWire will issue calling tokens (e.g. not out of balance).
 * SignalWire exposes no balance endpoint to project credentials, so this makes the
 * same token request reps make, for a fixed health-check subscriber. Cached 60s.
 */
export async function getSignalWireHealth(): Promise<SignalWireHealth> {
  if (healthCache && Date.now() - healthCache.at < HEALTH_TTL_MS) return healthCache.value;

  let value: SignalWireHealth;
  try {
    const cfg = getSignalWireConfig();
    const res = await fetch(`https://${cfg.space}/api/fabric/subscribers/tokens`, {
      method: 'POST',
      headers: {
        Authorization: basicAuthHeader(cfg.projectId, cfg.apiToken),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ reference: 'telecrm_healthcheck' }),
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      value = { ok: true };
    } else {
      const body = (await res.json().catch(() => null)) as
        | { errors?: Array<{ code?: string; message?: string }> }
        | null;
      const err = body?.errors?.[0];
      const code = err?.code ?? `http_${res.status}`;
      value = {
        ok: false,
        code,
        message:
          code === 'insufficient_balance'
            ? 'SignalWire account has insufficient balance. Reps cannot make calls until funds are added in the SignalWire dashboard (Billing).'
            : res.status === 401
              ? 'SignalWire rejected the project credentials (401). Check SIGNALWIRE_PROJECT_ID and SIGNALWIRE_API_TOKEN.'
              : `SignalWire is refusing calling sessions (${res.status}${err?.message ? `: ${err.message}` : ''}). Reps cannot make calls.`,
      };
    }
  } catch (e) {
    value = {
      ok: false,
      code: 'unreachable',
      message:
        e instanceof Error && e.message.includes('not fully configured')
          ? 'SignalWire is not configured. Reps cannot make calls.'
          : 'Could not reach SignalWire to check calling status.',
    };
  }
  healthCache = { at: Date.now(), value };
  return value;
}
