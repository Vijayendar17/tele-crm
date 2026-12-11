'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Call, CredentialProvider, SignalWire } from '@signalwire/js';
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

  const clientRef = useRef<SignalWire | null>(null);
  const swmlAddressRef = useRef<string | null>(null);
  const audioCodecsRef = useRef<string[] | null>(null);
  const activeSwCallRef = useRef<Call | null>(null);
  const callSubsRef = useRef<Array<{ unsubscribe: () => void }>>([]);
  const clientSubsRef = useRef<Array<{ unsubscribe: () => void }>>([]);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const connectSeqRef = useRef(0);

  const callRef = useRef<ActiveCall | null>(null);
  const finalizedRef = useRef(false);
  const localHangupRef = useRef(false);
  const listeners = useRef(new Set<(e: CallEndedEvent) => void>());
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attempts = useRef(0);
  const unmounted = useRef(false);

  const updateCall = useCallback((patch: Partial<ActiveCall> | null) => {
    callRef.current = patch === null ? null : ({ ...(callRef.current as ActiveCall), ...patch } as ActiveCall);
    setCall(callRef.current);
  }, []);

  const clearCallSubscriptions = useCallback(() => {
    for (const sub of callSubsRef.current) {
      try {
        sub.unsubscribe();
      } catch {
        /* ignore */
      }
    }
    callSubsRef.current = [];
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
  }, []);

  const clearClientSubscriptions = useCallback(() => {
    for (const sub of clientSubsRef.current) {
      try {
        sub.unsubscribe();
      } catch {
        /* ignore */
      }
    }
    clientSubsRef.current = [];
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
      activeSwCallRef.current = null;
      localHangupRef.current = false;
      clearCallSubscriptions();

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
    [clearCallSubscriptions, updateCall],
  );

  const fetchToken = useCallback(async () => {
    const res = await fetch('/api/signalwire/token', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Could not get SignalWire calling session');
    swmlAddressRef.current = data.swmlAddress;
    audioCodecsRef.current = Array.isArray(data.preferredAudioCodecs) ? data.preferredAudioCodecs : null;
    return {
      token: data.token as string,
      ...(data.refreshToken ? { refresh_token: data.refreshToken as string } : {}),
    };
  }, []);

  const connect = useCallback(async () => {
    if (unmounted.current) return;
    const seq = ++connectSeqRef.current;
    setStatus((s) => (s === 'ready' || s === 'reconnecting' ? 'reconnecting' : 'connecting'));
    setError(null);

    try {
      const { SignalWire: SignalWireClient } = await import('@signalwire/js');
      if (unmounted.current || seq !== connectSeqRef.current) return;

      clearClientSubscriptions();
      const prevClient = clientRef.current;
      clientRef.current = null;
      if (prevClient) {
        try {
          await prevClient.disconnect();
          prevClient.destroy();
        } catch {
          /* ignore stale client */
        }
      }
      if (unmounted.current || seq !== connectSeqRef.current) return;

      const initialCreds = await fetchToken();
      if (unmounted.current || seq !== connectSeqRef.current) return;

      let usedInitial = false;
      const credentialProvider: CredentialProvider = {
        authenticate: async () => {
          if (!usedInitial) {
            usedInitial = true;
            return initialCreds;
          }
          return fetchToken();
        },
        refresh: fetchToken,
      };

      // `new SignalWireClient(...)` automatically runs `init()` -> `connect()`.
      // Passing `skipRegister: true` avoids inbound subscriber registration (outbound-only dialer).
      const client = new SignalWireClient(credentialProvider, { skipRegister: true });
      clientRef.current = client;

      let wasReady = false;

      clientSubsRef.current.push(
        client.ready$.subscribe((isReady) => {
          if (unmounted.current || seq !== connectSeqRef.current) return;
          if (isReady) {
            wasReady = true;
            attempts.current = 0;
            setError(null);
            setStatus('ready');
          }
        }),
        client.isConnected$.subscribe((connected) => {
          if (unmounted.current || seq !== connectSeqRef.current) return;
          if (!connected && wasReady && !activeSwCallRef.current) {
            setStatus('reconnecting');
          }
        }),
        client.errors$.subscribe((err) => {
          if (unmounted.current || seq !== connectSeqRef.current) return;
          console.error('[softphone] SignalWire error:', err);
          setError(err?.message || 'SignalWire session disconnected');
          setStatus('error');
          scheduleReconnect();
        }),
      );
    } catch (e) {
      if (unmounted.current || seq !== connectSeqRef.current) return;
      setError(e instanceof Error ? e.message : 'Connection failed');
      setStatus('error');
      scheduleReconnect();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearClientSubscriptions, fetchToken]);

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimer.current || unmounted.current) return;
    const delay = Math.min(30000, 2000 * 2 ** attempts.current);
    attempts.current += 1;
    reconnectTimer.current = setTimeout(() => {
      reconnectTimer.current = null;
      if (!activeSwCallRef.current) connect();
    }, delay);
  }, [connect]);

  useEffect(() => {
    unmounted.current = false;
    // Defer initial connect by a tick so React Strict Mode mount->unmount->remount
    // doesn't open and immediately abort a SignalWire WebSocket mid-auth.
    const initTimer = setTimeout(() => {
      if (!unmounted.current) connect();
    }, 0);
    return () => {
      unmounted.current = true;
      connectSeqRef.current += 1;
      clearTimeout(initTimer);
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      clearCallSubscriptions();
      clearClientSubscriptions();
      const client = clientRef.current;
      clientRef.current = null;
      try {
        activeSwCallRef.current?.hangup().catch(() => undefined);
        client?.disconnect().catch(() => undefined);
        client?.destroy();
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
      const client = clientRef.current;
      const swmlAddress = swmlAddressRef.current;
      if (!client || status !== 'ready' || !swmlAddress) {
        toast(error ?? 'Softphone is not connected yet', 'error');
        return;
      }
      if (callRef.current && callRef.current.phase !== 'ended') {
        toast('Finish the current call first', 'error');
        return;
      }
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
        activeSwCallRef.current = null;
        clearCallSubscriptions();

        updateCall({
          logId,
          candidate,
          phase: 'dialing',
          startedAt: Date.now(),
          answeredAt: null,
          muted: false,
          endedReason: undefined,
        });

        const swCall = await client.dial(swmlAddress, {
          audio: true,
          video: false,
          ...(audioCodecsRef.current ? { preferredAudioCodecs: audioCodecsRef.current } : {}),
          userVariables: {
            call_log_id: logId,
            candidate_id: candidate.id,
            sales_rep_id: userId,
          },
        });
        activeSwCallRef.current = swCall;

        callSubsRef.current.push(
          swCall.remoteStream$.subscribe((stream) => {
            if (stream && remoteAudioRef.current) {
              remoteAudioRef.current.srcObject = stream;
              remoteAudioRef.current.play().catch(() => undefined);
            }
          }),
          swCall.status$.subscribe((swStatus) => {
            const current = callRef.current;
            if (!current || current.phase === 'ended') return;

            switch (swStatus) {
              case 'new':
              case 'trying':
              case 'connecting':
                updateCall({ phase: 'dialing' });
                break;
              case 'ringing':
                if (current.phase !== 'ringing') patchLog(current.logId, { call_status: 'ringing' });
                updateCall({ phase: 'ringing' });
                break;
              case 'connected':
                if (current.answeredAt === null) {
                  patchLog(current.logId, {
                    call_status: 'answered',
                    answered: true,
                    ...(swCall.id ? { telnyx_call_control_id: swCall.id } : {}),
                  });
                  updateCall({ phase: 'active', answeredAt: Date.now() });
                } else if (current.phase !== 'held') {
                  updateCall({ phase: 'active' });
                }
                break;
              case 'failed':
                finalize('FAILED');
                break;
              case 'disconnected':
              case 'destroyed':
                finalize('COMPLETED');
                break;
            }
          }),
        );
      } catch (e) {
        updateCall(null);
        activeSwCallRef.current = null;
        clearCallSubscriptions();
        toast(e instanceof Error ? e.message : 'Call failed', 'error');
      }
    },
    [clearCallSubscriptions, error, finalize, status, toast, updateCall, userId],
  );

  const hangup = useCallback(() => {
    const swCall = activeSwCallRef.current;
    localHangupRef.current = true;
    if (swCall) {
      swCall.hangup().catch(() => finalize('LOCAL_HANGUP'));
    } else if (callRef.current) {
      finalize('LOCAL_HANGUP');
    }
  }, [finalize]);

  const toggleMute = useCallback(() => {
    const swCall = activeSwCallRef.current;
    const current = callRef.current;
    if (!swCall || !current) return;
    const nextMuted = !current.muted;

    const applyMute = async () => {
      if (swCall.self) {
        if (nextMuted) await swCall.self.mute();
        else await swCall.self.unmute();
      } else if (swCall.localStream) {
        swCall.localStream.getAudioTracks().forEach((track) => {
          track.enabled = !nextMuted;
        });
      }
    };

    applyMute()
      .then(() => updateCall({ muted: nextMuted }))
      .catch(() => toast('Mute failed', 'error'));
  }, [toast, updateCall]);

  const toggleHold = useCallback(async () => {
    const swCall = activeSwCallRef.current;
    const current = callRef.current;
    if (!swCall || !current) return;
    try {
      await swCall.toggleHold();
      updateCall({ phase: current.phase === 'held' ? 'active' : 'held' });
    } catch {
      toast('Hold failed', 'error');
    }
  }, [toast, updateCall]);

  const sendDigit = useCallback((d: string) => {
    const swCall = activeSwCallRef.current;
    if (swCall) {
      swCall.sendDigits(d).catch(() => undefined);
    }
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
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      {children}
    </SoftphoneContext.Provider>
  );
}

export function useSoftphone() {
  const ctx = useContext(SoftphoneContext);
  if (!ctx) throw new Error('useSoftphone must be used inside <SoftphoneProvider>');
  return ctx;
}
