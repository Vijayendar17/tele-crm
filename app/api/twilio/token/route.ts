import { NextResponse } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createTwilioVoiceToken, isTwilioConfigured } from '@/lib/twilio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/twilio/token
 * Mints a short-lived Twilio Voice access token for the signed-in sales rep.
 * The API key secret never leaves the server.
 */
export async function POST() {
  const auth = await requireApiRole('sales');
  if (!auth.ok) return auth.response;

  if (!isTwilioConfigured()) {
    return jsonError('Twilio is not configured yet — set TWILIO_* env vars and run `npm run setup-twilio`', 503);
  }

  try {
    const result = createTwilioVoiceToken({ id: auth.user.id });
    // Phone-quality audio (PCMU) for reps listed in TWILIO_PCMU_REPS
    // (comma-separated rep IDs, or "all"). Everyone else prefers OPUS.
    const pcmuList = (process.env.TWILIO_PCMU_REPS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const usePcmu = pcmuList.includes('all') || pcmuList.includes(auth.user.id.toLowerCase());
    return NextResponse.json(
      {
        token: result.token,
        identity: result.identity,
        ttl: result.ttl,
        userId: auth.user.id,
        codecPreferences: usePcmu ? ['pcmu', 'opus'] : ['opus', 'pcmu'],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[twilio/token]', err);
    return jsonError('Unable to create Twilio calling session', 502);
  }
}
