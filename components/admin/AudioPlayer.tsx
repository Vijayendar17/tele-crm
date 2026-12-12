'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, RotateCw, Download, X, Loader2 } from 'lucide-react';
import { formatDuration } from '@/lib/utils';
import { useToast } from '@/components/ui/Toast';

const SPEEDS = [1, 1.25, 1.5, 2];

async function fetchSignedUrl(callLogId: string, download = false): Promise<string> {
  const res = await fetch(`/api/recordings/signed-url?id=${callLogId}${download ? '&download=1' : ''}`, {
    cache: 'no-store',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? 'Could not load recording');
  return data.url as string;
}

export async function downloadRecording(callLogId: string) {
  const url = await fetchSignedUrl(callLogId, true);
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Custom audio player for private recordings. Fetches a fresh 60s signed URL on
 * mount and transparently re-signs if the URL expires mid-playback (e.g. seeking).
 */
export function AudioPlayer({
  callLogId,
  title,
  subtitle,
  onClose,
  allowDownload = true,
}: {
  callLogId: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Sales reps can only listen; the API refuses downloads for them. */
  allowDownload?: boolean;
}) {
  const toast = useToast();
  const audioRef = useRef<HTMLAudioElement>(null);
  const resumeAt = useRef<number | null>(null);
  const retried = useRef(0);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);

  const sign = useCallback(async () => {
    setLoading(true);
    try {
      setSrc(await fetchSignedUrl(callLogId));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Playback failed', 'error');
      setLoading(false);
    }
  }, [callLogId, toast]);

  useEffect(() => {
    retried.current = 0;
    resumeAt.current = null;
    setTime(0);
    setDuration(0);
    sign();
  }, [sign]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, src]);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    a.paused ? a.play().catch(() => undefined) : a.pause();
  };
  const seek = (t: number) => {
    const a = audioRef.current;
    if (a) a.currentTime = Math.min(Math.max(0, t), duration || a.duration || 0);
  };

  const progress = duration ? (time / duration) * 100 : 0;

  return (
    <div className="glass-strong animate-fade-in p-4">
      <audio
        ref={audioRef}
        src={src ?? undefined}
        preload="metadata"
        autoPlay
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration);
          setLoading(false);
          if (resumeAt.current !== null) {
            e.currentTarget.currentTime = resumeAt.current;
            resumeAt.current = null;
          }
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onWaiting={() => setLoading(true)}
        onPlaying={() => setLoading(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          // Signed URL most likely expired — re-sign once and resume.
          if (retried.current < 2) {
            retried.current += 1;
            resumeAt.current = audioRef.current?.currentTime ?? time;
            sign();
          } else {
            setLoading(false);
            toast('Recording could not be played', 'error');
          }
        }}
      />
      <div className="flex items-center gap-4">
        <button
          onClick={toggle}
          disabled={!src}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neon-cyan text-ink-950 shadow-glow transition hover:scale-105 disabled:opacity-50"
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {loading && !playing ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : playing ? (
            <Pause className="h-5 w-5" />
          ) : (
            <Play className="ml-0.5 h-5 w-5" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <p className="truncate text-sm text-slate-100">
              {title}
              {subtitle && <span className="ml-2 text-xs text-slate-500">{subtitle}</span>}
            </p>
            <span className="shrink-0 font-mono text-[11px] text-slate-400">
              {formatDuration(time)} / {formatDuration(duration)}
            </span>
          </div>
          <input
            type="range"
            className="seek w-full"
            min={0}
            max={duration || 0}
            step={0.1}
            value={time}
            onChange={(e) => seek(Number(e.target.value))}
            style={{ ['--progress' as string]: `${progress}%` }}
            aria-label="Seek"
          />
        </div>

        <div className="hidden items-center gap-1 sm:flex">
          <button onClick={() => seek(time - 10)} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Back 10 seconds">
            <RotateCcw className="h-4 w-4" />
          </button>
          <button onClick={() => seek(time + 10)} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Forward 10 seconds">
            <RotateCw className="h-4 w-4" />
          </button>
          <button
            onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)}
            className="w-12 rounded-lg py-1.5 font-mono text-xs text-slate-300 hover:bg-white/5"
          >
            {speed}×
          </button>
          {allowDownload && (
            <button
              onClick={() => downloadRecording(callLogId).catch((e) => toast(e.message, 'error'))}
              className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
              aria-label="Download"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
        </div>
        <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-white/5 hover:text-white" aria-label="Close player">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
