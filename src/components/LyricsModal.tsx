import React, { useEffect, useRef } from 'react';
import { X, Mic2, Loader2, RefreshCw } from 'lucide-react';
import { Track } from '../types/spotify';
import { findActiveLyricIndex } from '../services/musicApi';
import { formatTime } from '../utils/audioUtils';
import { CoverArt } from './CoverArt';

interface LyricsModalProps {
  currentTrack: Track | null;
  currentTime: number;
  onSeek: (time: number) => void;
  isLoading?: boolean;
  isInstrumental?: boolean;
  onRetry?: () => void;
  onClose: () => void;
}

export const LyricsModal: React.FC<LyricsModalProps> = ({
  currentTrack,
  currentTime,
  onSeek,
  isLoading = false,
  isInstrumental = false,
  onRetry,
  onClose,
}) => {
  const activeLineRef = useRef<HTMLElement | null>(null);

  const syncedLines = currentTrack?.syncedLyrics;
  const plainLines = currentTrack?.lyrics;
  const hasSyncedLyrics = Boolean(syncedLines && syncedLines.length > 0);
  const hasPlainLyrics = Boolean(plainLines && plainLines.length > 0);
  const hasLyrics = hasSyncedLyrics || hasPlainLyrics;
  const activeLineIndex = currentTrack ? findActiveLyricIndex(currentTrack, currentTime) : -1;

  useEffect(() => {
    if (activeLineIndex < 0) return;
    activeLineRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeLineIndex, currentTrack?.id]);

  if (!currentTrack) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Lyrics for ${currentTrack.title}`}
      className="animate-modal-pop fixed inset-0 md:absolute bg-[#0B0E11]/98 backdrop-blur-xl z-[65] md:z-40 flex flex-col overflow-hidden select-none"
    >
      {/* Subtle Ambient Cover Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <CoverArt
          src={currentTrack.coverUrl}
          fallbackSrc={currentTrack.fallbackCoverUrl}
          alt=""
          className="w-full h-full object-cover scale-125 blur-3xl opacity-20 saturate-150"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0E11]/85 via-[#0B0E11]/92 to-[#090C0F]/98" />
      </div>

      {/* Top Header */}
      <div className="relative z-10 flex items-center justify-between max-w-4xl w-full mx-auto px-4 sm:px-8 pt-4 sm:pt-6 pb-4 border-b border-white/[0.08] shrink-0 gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#181E21] ring-1 ring-white/[0.1] shrink-0">
            <CoverArt
              src={currentTrack.coverUrl}
              fallbackSrc={currentTrack.fallbackCoverUrl}
              alt={currentTrack.title}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white truncate tracking-tight">
              {currentTrack.title}
            </h2>
            <p className="text-xs sm:text-sm text-white/60 truncate">
              {currentTrack.artist}
              {hasSyncedLyrics ? ' · Synced Lyrics' : hasPlainLyrics ? ' · Lyrics' : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close lyrics"
          className="w-10 h-10 bg-white/[0.07] hover:bg-white/[0.14] rounded-full text-white/75 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Lyrics Body */}
      <div
        style={
          hasLyrics
            ? {
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, black 8%, black 88%, transparent 100%)',
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, black 8%, black 88%, transparent 100%)',
              }
            : undefined
        }
        className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-8 pb-16 no-scrollbar"
      >
        {isLoading && !hasLyrics ? (
          <div className="max-w-3xl w-full mx-auto py-28 flex flex-col items-center justify-center text-center gap-3">
            <Loader2 className="w-7 h-7 text-[#F5A623] animate-spin" />
            <p className="text-base font-semibold text-white/80">
              Loading synced lyrics for {currentTrack.title}...
            </p>
          </div>
        ) : !hasLyrics ? (
          <div className="max-w-3xl w-full mx-auto py-24 flex flex-col items-center justify-center text-center gap-2.5">
            <Mic2 className="w-9 h-9 text-white/25 mb-1" />
            <p className="text-xl font-bold text-white">
              {isInstrumental
                ? 'This track is instrumental'
                : 'Lyrics unavailable for this song yet'}
            </p>
            <p className="text-sm text-white/50 max-w-md">
              {isInstrumental
                ? 'Sit back and enjoy the instrumental mix.'
                : 'We could not find matching lyrics right now. You can retry or switch tracks.'}
            </p>
            {!isInstrumental && onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry lyrics</span>
              </button>
            )}
          </div>
        ) : hasSyncedLyrics ? (
          <div className="max-w-3xl w-full mx-auto py-10 space-y-2.5">
            {syncedLines!.map((line, idx) => {
              const isActive = idx === activeLineIndex;
              const isPassed = idx < activeLineIndex;

              return (
                <button
                  type="button"
                  key={`${line.timeSec}-${idx}`}
                  ref={isActive ? (el) => { activeLineRef.current = el; } : undefined}
                  onClick={() => onSeek(line.timeSec)}
                  className={`w-full text-left transition-all duration-200 cursor-pointer rounded-2xl px-4 py-2.5 flex items-baseline justify-between gap-4 ${
                    isActive
                      ? 'bg-white/[0.1] text-white text-2xl sm:text-3xl font-bold tracking-tight'
                      : isPassed
                      ? 'text-white/45 hover:text-white/80 hover:bg-white/[0.04] text-xl sm:text-2xl font-bold tracking-tight'
                      : 'text-white/28 hover:text-white/70 hover:bg-white/[0.04] text-xl sm:text-2xl font-bold tracking-tight'
                  }`}
                >
                  <span className="leading-snug">{line.text}</span>
                  <span
                    className={`text-xs font-medium tabular-nums shrink-0 ${
                      isActive ? 'text-[#F5A623]' : 'text-white/25'
                    }`}
                  >
                    {formatTime(Math.floor(line.timeSec))}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="max-w-3xl w-full mx-auto py-10 space-y-4">
            {plainLines!.map((line, idx) => {
              const isActive = idx === activeLineIndex;
              const isPassed = idx < activeLineIndex;

              return (
                <p
                  key={idx}
                  ref={isActive ? (el) => { activeLineRef.current = el; } : undefined}
                  className={`rounded-xl px-3 py-1.5 text-xl sm:text-2xl md:text-3xl font-bold tracking-tight transition-colors duration-200 ${
                    isActive
                      ? 'bg-white/[0.08] text-white'
                      : isPassed
                      ? 'text-white/55'
                      : 'text-white/35'
                  }`}
                >
                  {line}
                </p>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
