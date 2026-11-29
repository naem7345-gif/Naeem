import React from 'react';
import { X, Mic2 } from 'lucide-react';
import { Track } from '../types/spotify';
import { findActiveLyricIndex } from '../services/musicApi';

interface LyricsModalProps {
  currentTrack: Track | null;
  currentTime: number;
  onSeek: (time: number) => void;
  onClose: () => void;
}

export const LyricsModal: React.FC<LyricsModalProps> = ({
  currentTrack,
  currentTime,
  onSeek,
  onClose,
}) => {
  if (!currentTrack) return null;

  const syncedLines = currentTrack.syncedLyrics;
  const plainLines = currentTrack.lyrics;
  const hasLyrics =
    (syncedLines && syncedLines.length > 0) ||
    (plainLines && plainLines.length > 0);

  const activeLineIndex = findActiveLyricIndex(currentTrack, currentTime);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Lyrics for ${currentTrack.title}`}
      className="animate-modal-pop fixed inset-0 md:absolute bg-[#0D1113]/98 backdrop-blur-md z-[65] md:z-40 flex flex-col p-4 sm:p-8 pb-12 overflow-y-auto select-none"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between max-w-4xl w-full mx-auto pb-4 sm:pb-5 border-b border-white/[0.08] shrink-0 gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#181E21] border border-white/[0.08] flex items-center justify-center shrink-0">
            <Mic2 className="w-4.5 h-4.5 text-[#48D990]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#F5F6F5] truncate tracking-tight">
              {currentTrack.title}
            </h2>
            <p className="text-xs sm:text-sm text-[#A5ADB0] truncate">{currentTrack.artist}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close lyrics"
          className="p-2 bg-[#181E21] hover:bg-[#20272A] border border-white/[0.08] rounded-full text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Lyrics lines */}
      {!hasLyrics ? (
        <div className="max-w-3xl w-full mx-auto py-24 flex-1 flex flex-col items-center justify-center text-center space-y-2">
          <p className="text-xl font-bold text-[#F5F6F5]">
            Lyrics unavailable for this song yet
          </p>
          <p className="text-sm text-[#747F83]">
            Enjoy the stream while we expand synced lyrics coverage.
          </p>
        </div>
      ) : syncedLines && syncedLines.length > 0 ? (
        <div className="max-w-3xl w-full mx-auto py-10 space-y-3 flex-1">
          {syncedLines.map((line, idx) => {
            const isActive = idx === activeLineIndex;
            const isPassed = idx < activeLineIndex;

            return (
              <button
                type="button"
                key={`${line.timeSec}-${idx}`}
                onClick={() => onSeek(line.timeSec)}
                className={`w-full text-left text-xl sm:text-2xl md:text-3xl font-bold tracking-tight transition-colors duration-200 cursor-pointer rounded-xl px-3 py-1.5 ${
                  isActive
                    ? 'text-[#48D990] bg-[#181E21]'
                    : isPassed
                    ? 'text-[#A5ADB0] hover:text-[#F5F6F5]'
                    : 'text-[#747F83] hover:text-[#A5ADB0]'
                }`}
              >
                {line.text}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="max-w-3xl w-full mx-auto py-10 space-y-4 flex-1">
          {plainLines!.map((line, idx) => {
            const isActive = idx === activeLineIndex;
            const isPassed = idx < activeLineIndex;

            return (
              <p
                key={idx}
                className={`text-xl sm:text-2xl md:text-3xl font-bold tracking-tight transition-colors duration-200 ${
                  isActive
                    ? 'text-[#48D990]'
                    : isPassed
                    ? 'text-[#A5ADB0]'
                    : 'text-[#747F83]'
                }`}
              >
                {line}
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
};
