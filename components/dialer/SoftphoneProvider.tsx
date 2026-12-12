'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Call, Device } from '@twilio/voice-sdk';
import { useToast } from '@/components/ui/Toast';

export interface DialTarget {
  id: string;
  full_name: string;
  phone_number: string;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'error';
export type CallPhase = 'dialing' | 'ringing' | 'active' | 'held' | 'ended';

export interface ActiveCall {
  logId: string;
  candidate: DialTarget;
  phase: CallPhase;
  startedAt: number;
  answeredAt: number | null;
  muted: boolean;
  endedReason?: string;
}

export interface CallEndedEvent {
  candidateId: string;
  logId: string;
  answered: boolean;
  durationSeconds: number;
  status: string;
}

interface SoftphoneContextValue {
  status: ConnectionStatus;
  error: string | null;
  call: ActiveCall | null;
  dial: (candidate: DialTarget) => Promise<void>;
  hangup: () => void;
  toggleMute: () => void;
  toggleHold: () => Promise<void>;
  sendDigit: (d: string) => void;
  reconnect: () => void;
  onCallEnded: (cb: (e: CallEndedEvent) => void) => () => void;
}

const SoftphoneContext = createContext<SoftphoneContextValue | null>(null);

function mapEndReason(reason: string | undefined, answered: boolean): string {
  if (answered) return 'completed';
  switch ((reason ?? '').toUpperCase()) {
    case 'BUSY':
      return 'busy';
    case 'REJECTED':
      return 'rejected';
    case 'CANCELLED':
    case 'CANCELED':
    case 'LOCAL_HANGUP':
      return 'canceled';
    case 'FAILED':
    case 'MEDIA_TIMEOUT':
      return 'failed';
    default:
      return 'no-answer';
  }
}

function patchLog(id: string, body: Record<string, unknown>) {
  return fetch(`/api/call-logs/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true, // survives tab close during hangup
  }).catch(() => undefined);
}

export function SoftphoneProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const toast = useToast();
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [call, setCall] = useState<ActiveCall | null>(null);

  const deviceRef = useRef<Device | null>(null);
  const activeTwCallRef = useRef<Call | null>(null);
  const connectSeqRef = useRef(0);

  const callRef = useRef<ActiveCall | null>(null);
  const finalizedRef = useRef(false);
  // Set while a dial is being started, so a double-click can't create two call logs.
  const dialingRef = useRef(false);
  const localHangupRef = useRef(false);
  const listeners = useRef(new Set<(e: CallEndedEvent) => void>());
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attempts = useRef(0);
  const unmounted = useRef(false);

  const updateCall = useCallback((patch: Partial<ActiveCall> | null) => {
    callRef.current = patch === null ? null : ({ ...(callRef.current as ActiveCall), ...patch } as ActiveCall);
    setCall(callRef.current);
  }, []);

  const finalize = useCallback(
    (rawReason?: string) => {
      const current = callRef.current;
      if (!current || finalizedRef.current) return;
      finalizedRef.current = true;
      const answered = current.answeredAt !== null;
      const durationSeconds = answered ? Math.round((Date.now() - current.answeredAt!) / 1000) : 0;
      const effectiveReason = !answered && localHangupRef.current ? 'LOCAL_HANGUP' : rawReason;
      const finalStatus = mapEndReason(effectiveReason, answered);

      patchLog(current.logId, { call_status: finalStatus, duration_seconds: durationSeconds });
      updateCall({ phase: 'ended', endedReason: finalStatus });
      activeTwCallRef.current = null;
      localHangupRef.current = false;

      const evt: CallEndedEvent = {
        candidateId: current.candidate.id,
        logId: current.logId,
        answered,
        durationSeconds,
        status: finalStatus,
      };
      listeners.current.forEach((cb) => cb(evt));
      setTimeout(() => {
        if (callRef.current?.logId === current.logId) updateCall(null);
      }, 2500);
    },
    [updateCall],
  );

  const fetchToken = useCallback(async () => {
    const res = await fetch('/api/twilio/token', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Could not get Twilio calling session');
    return { token: data.token as string, codecPreferences: (data.codecPreferences ?? ['opus', 'pcmu']) as string[] };
  }, []);

  const connect = useCallback(async () => {
    if (unmounted.current) return;
    const seq = ++connectSeqRef.current;
    setStatus((s) => (s === 'ready' || s === 'reconnecting' ? 'reconnecting' : 'connecting'));
    setError(null);

    try {
      const { Device: TwilioDevice } = await import('@twilio/voice-sdk');
      if (unmounted.current || seq !== connectSeqRef.current) return;

      const prev = deviceRef.current;
      deviceRef.current = null;
      try {
        prev?.destroy();
      } catch {
        /* ignore stale device */
      }

      const { token, codecPreferences } = await fetchToken();
      if (unmounted.current || seq !== connectSeqRef.current) return;

      // Outbound-only dialer: the device is never registered for incoming calls.
      const device = new TwilioDevice(token, {
        codecPreferences: codecPreferences as Call.Codec[],
        closeProtection: true,
        logLevel: 'warn',
      });
      deviceRef.current = device;

      device.on('tokenWillExpire', () => {
        fetchToken()
          .then(({ token: next }) => device.updateToken(next))
          .catch((e) => console.error('[softphone] token refresh failed', e));
      });
      device.on('error', (err: { message?: string }) => {
        if (unmounted.current || seq !== connectSeqRef.current) return;
        console.error('[softphone] Twilio error:', err);
        // A device error during a live call is surfaced on the call itself; keep the session.
        if (activeTwCallRef.current) return;
        setError(err?.message || 'Twilio session error');
        setStatus('error');
        scheduleReconnect();
      });

      attempts.current = 0;
      setStatus('ready');
    } catch (e) {
      if (unmounted.current || seq !== connectSeqRef.current) return;
      setError(e instanceof Error ? e.message : 'Connection failed');
      setStatus('error');
      scheduleReconnect();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchToken]);

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimer.current || unmounted.current) return;
    const delay = Math.min(30000, 2000 * 2 ** attempts.current);
    attempts.current += 1;
    reconnectTimer.current = setTimeout(() => {
      reconnectTimer.current = null;
      if (!activeTwCallRef.current) connect();
    }, delay);
  }, [connect]);

  useEffect(() => {
    unmounted.current = false;
    // Defer initial connect by a tick so React Strict Mode mount->unmount->remount
    // doesn't open and immediately abort a Twilio connection mid-auth.
    const initTimer = setTimeout(() => {
      if (!unmounted.current) connect();
    }, 0);
    return () => {
      unmounted.current = true;
      connectSeqRef.current += 1;
      clearTimeout(initTimer);
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      const device = deviceRef.current;
      deviceRef.current = null;
      try {
        activeTwCallRef.current?.disconnect();
        device?.destroy();
      } catch {
        /* ignore */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warn before closing the tab during a live call.
  useEffect(() => {
    if (!call || call.phase === 'ended') return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [call]);

  const dial = useCallback(
    async (candidate: DialTarget) => {
      const device = deviceRef.current;
      if (!device || status !== 'ready') {
        toast(error ?? 'Softphone is not connected yet', 'error');
        return;
      }
      if (dialingRef.current) return;
      if (callRef.current && callRef.current.phase !== 'ended') {
        toast('Finish the current call first', 'error');
        return;
      }
      dialingRef.current = true;
      try {
        const res = await fetch('/api/call-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ candidate_id: candidate.id }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'Could not start call');
        const logId: string = data.id;

        finalizedRef.current = false;
        localHangupRef.current = false;
        activeTwCallRef.current = null;

        updateCall({
          logId,
          candidate,
          phase: 'dialing',
          startedAt: Date.now(),
          answeredAt: null,
          muted: false,
          endedReason: undefined,
        });

        const twCall = await device.connect({
          params: { call_log_id: logId, candidate_id: candidate.id, sales_rep_id: userId },
        });
        activeTwCallRef.current = twCall;

        // With answerOnBridge, 'ringing' = candidate's phone ringing, 'accept' = candidate answered.
        twCall.on('ringing', () => {
          const current = callRef.current;
          if (!current || current.phase === 'ended') return;
          if (current.phase !== 'ringing') patchLog(current.logId, { call_status: 'ringing' });
          updateCall({ phase: 'ringing' });
        });
        twCall.on('accept', () => {
          const current = callRef.current;
          if (!current || current.phase === 'ended' || current.answeredAt !== null) return;
          // Call SIDs are linked server-side by the voice and status webhooks.
          patchLog(current.logId, { call_status: 'answered', answered: true });
          updateCall({ phase: 'active', answeredAt: Date.now() });
        });
        twCall.on('disconnect', () => finalize('COMPLETED'));
        twCall.on('cancel', () => finalize('CANCELED'));
        twCall.on('reject', () => finalize('REJECTED'));
        twCall.on('error', (err: { message?: string }) => {
          console.error('[softphone] call error:', err);
          if (callRef.current?.answeredAt === null) finalize('FAILED');
        });
      } catch (e) {
        updateCall(null);
        activeTwCallRef.current = null;
        toast(e instanceof Error ? e.message : 'Call failed', 'error');
      } finally {
        dialingRef.current = false;
      }
    },
    [error, finalize, status, toast, updateCall, userId],
  );

  const hangup = useCallback(() => {
    const twCall = activeTwCallRef.current;
    localHangupRef.current = true;
    if (twCall) {
      twCall.disconnect();
      // 'disconnect' normally fires; make sure the UI never gets stuck.
      setTimeout(() => finalize('LOCAL_HANGUP'), 1500);
    } else if (callRef.current) {
      finalize('LOCAL_HANGUP');
    }
  }, [finalize]);

  const toggleMute = useCallback(() => {
    const twCall = activeTwCallRef.current;
    const current = callRef.current;
    if (!twCall || !current) return;
    const nextMuted = !current.muted;
    // While held the mic stays muted; the mute flag applies again on resume.
    if (current.phase !== 'held') twCall.mute(nextMuted);
    updateCall({ muted: nextMuted });
  }, [updateCall]);

  // Twilio's browser SDK has no native hold: hold mutes the rep's microphone.
  const toggleHold = useCallback(async () => {
    const twCall = activeTwCallRef.current;
    const current = callRef.current;
    if (!twCall || !current) return;
    const holding = current.phase !== 'held';
    twCall.mute(holding || current.muted);
    updateCall({ phase: holding ? 'held' : 'active' });
  }, [updateCall]);

  const sendDigit = useCallback((d: string) => {
    activeTwCallRef.current?.sendDigits(d);
  }, []);

  const onCallEnded = useCallback((cb: (e: CallEndedEvent) => void) => {
    listeners.current.add(cb);
    return () => {
      listeners.current.delete(cb);
    };
  }, []);

  const reconnect = useCallback(() => {
    attempts.current = 0;
    connect();
  }, [connect]);

  const value = useMemo(
    () => ({ status, error, call, dial, hangup, toggleMute, toggleHold, sendDigit, reconnect, onCallEnded }),
    [status, error, call, dial, hangup, toggleMute, toggleHold, sendDigit, reconnect, onCallEnded],
  );

  return (
    <SoftphoneContext.Provider value={value}>
      {children}
    </SoftphoneContext.Provider>
  );
}

export function useSoftphone() {
  const ctx = useContext(SoftphoneContext);
  if (!ctx) throw new Error('useSoftphone must be used inside <SoftphoneProvider>');
  return ctx;
}
