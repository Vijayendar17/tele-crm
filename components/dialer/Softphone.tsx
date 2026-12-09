'use client';

import { useEffect, useState } from 'react';
import { Mic, MicOff, Pause, Play, PhoneOff, Grid3x3, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { cn, formatDuration } from '@/lib/utils';
import { useSoftphone } from './SoftphoneProvider';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

export function ConnectionPill() {
  const { status, error, reconnect } = useSoftphone();
  const map = {
    idle: ['bg-slate-500', 'Offline'],
    connecting: ['bg-neon-amber animate-pulse', 'Connecting'],
    reconnecting: ['bg-neon-amber animate-pulse', 'Reconnecting'],
    ready: ['bg-neon-emerald shadow-[0_0_8px_rgba(52,211,153,0.9)]', 'Ready to dial'],
    error: ['bg-neon-rose', 'Disconnected'],
  } as const;
  const [dot, label] = map[status];
  return (
    <div className="flex items-center gap-2 rounded-full border hairline bg-white/[0.03] px-3 py-1.5 text-xs text-slate-300" title={error ?? undefined}>
      <span className={cn('h-2 w-2 rounded-full', dot)} />
      {label}
      {status === 'error' && (
        <button onClick={reconnect} className="ml-1 text-slate-400 hover:text-white" aria-label="Reconnect">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function useTimer(since: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [since]);
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
}

/** Persistent floating softphone shown while a call is in progress. */
export function Softphone() {
  const { call, hangup, toggleMute, toggleHold, sendDigit } = useSoftphone();
  const [collapsed, setCollapsed] = useState(false);
  const [keypad, setKeypad] = useState(false);
  const [digits, setDigits] = useState('');
  const elapsed = useTimer(call?.answeredAt ?? null);

  useEffect(() => {
    if (!call) {
      setKeypad(false);
      setDigits('');
      setCollapsed(false);
    }
  }, [call]);

  if (!call) return null;

  const live = call.phase === 'active' || call.phase === 'held';
  const phaseLabel: Record<string, string> = {
    dialing: 'Dialing…',
    ringing: 'Ringing…',
    active: 'Connected',
    held: 'On hold',
    ended: `Call ended · ${call.endedReason?.replace('-', ' ') ?? ''}`,
  };

  return (
    <div className="fixed inset-x-3 bottom-3 z-50 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[340px]">
      <div
        className={cn(
          'glass-strong animate-fade-in overflow-hidden',
          live && 'shadow-[0_0_0_1px_rgba(34,211,238,0.3),0_0_48px_-8px_rgba(34,211,238,0.45)]',
        )}
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
            {(call.phase === 'ringing' || call.phase === 'dialing') && (
              <span className="absolute inset-0 animate-pulse-ring rounded-full bg-neon-cyan/30" />
            )}
            <span
              className={cn(
                'relative h-3 w-3 rounded-full',
                call.phase === 'ended' ? 'bg-slate-500' : call.phase === 'held' ? 'bg-neon-amber' : 'bg-neon-cyan shadow-glow',
              )}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{call.candidate.full_name}</p>
            <p className="truncate text-xs text-slate-400">{phaseLabel[call.phase]}</p>
          </div>
          <span className="font-mono text-lg tabular-nums text-white glow-text">{formatDuration(elapsed)}</span>
          <button onClick={() => setCollapsed((c) => !c)} className="text-slate-500 hover:text-white" aria-label="Toggle softphone">
            {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>

        {!collapsed && call.phase !== 'ended' && (
          <div className="border-t hairline px-4 pb-4 pt-3">
            {keypad && (
              <div className="mb-3">
                <p className="mb-2 h-5 text-center font-mono text-sm tracking-[0.3em] text-neon-cyan">{digits}</p>
                <div className="grid grid-cols-3 gap-2">
                  {KEYS.map((k) => (
                    <button
                      key={k}
                      disabled={!live}
                      onClick={() => {
                        sendDigit(k);
                        setDigits((d) => (d + k).slice(-16));
                      }}
                      className="rounded-xl bg-white/[0.04] py-2.5 font-mono text-base text-slate-100 transition hover:bg-white/[0.09] disabled:opacity-40"
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <ControlButton active={call.muted} disabled={!live} onClick={toggleMute} label={call.muted ? 'Unmute' : 'Mute'}>
                {call.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </ControlButton>
              <ControlButton active={call.phase === 'held'} disabled={!live} onClick={toggleHold} label={call.phase === 'held' ? 'Resume' : 'Hold'}>
                {call.phase === 'held' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </ControlButton>
              <ControlButton active={keypad} onClick={() => setKeypad((k) => !k)} label="Keypad">
                <Grid3x3 className="h-4 w-4" />
              </ControlButton>
              <button
                onClick={hangup}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-neon-rose text-sm font-semibold text-white shadow-glow-rose transition hover:brightness-110 active:scale-[0.98]"
              >
                <PhoneOff className="h-4 w-4" /> End
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ControlButton({
  children,
  label,
  active,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'flex h-12 w-12 flex-col items-center justify-center rounded-2xl border transition disabled:opacity-40',
        active ? 'border-neon-cyan/40 bg-neon-cyan/15 text-neon-cyan' : 'hairline bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]',
      )}
    >
      {children}
    </button>
  );
}
