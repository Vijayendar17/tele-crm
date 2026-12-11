import { NextResponse } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createSignalWireSubscriberToken, isSignalWireConfigured } from '@/lib/signalwire';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/signalwire/token
 * Mints a SignalWire Call Fabric Subscriber Access Token (SAT) for the
 * signed-in sales rep. Project API tokens never leave the server.
 */
export async function POST() {
  const auth = await requireApiRole('sales');
  if (!auth.ok) return auth.response;

  if (!isSignalWireConfigured()) {
    return jsonError(
      'SignalWire is not configured yet — set SIGNALWIRE_* env vars and run `npm run setup-signalwire`',
      503,
    );
  }

  try {
    const result = await createSignalWireSubscriberToken({ id: auth.user.id });
    // Phone-quality audio (PCMU) for reps listed in SIGNALWIRE_PCMU_REPS
    // (comma-separated rep IDs, or "all"). Everyone else keeps the default (OPUS).
    const pcmuList = (process.env.SIGNALWIRE_PCMU_REPS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const usePcmu = pcmuList.includes('all') || pcmuList.includes(auth.user.id.toLowerCase());
    return NextResponse.json(
      {
        token: result.token,
        refreshToken: result.refreshToken,
        swmlAddress: result.swmlAddress,
        fromNumber: result.fromNumber,
        subscriberId: result.subscriberId,
        userId: auth.user.id,
        preferredAudioCodecs: usePcmu ? ['PCMU', 'PCMA'] : null,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[signalwire/token]', err);
    return jsonError('Unable to create SignalWire calling session', 502);
  }
}
