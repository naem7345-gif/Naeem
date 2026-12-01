import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  Volume1,
  VolumeX,
  Heart,
  Mic2,
  ListMusic,
  SlidersHorizontal,
  Download,
  CheckCircle2,
  Loader2,
  HardDriveDownload,
  RefreshCw,
} from 'lucide-react';
import { Track } from '../types/spotify';
import { formatTime, calculateProgressPercentage } from '../utils/audioUtils';
import { findActiveLyricIndex } from '../services/musicApi';
import {
  SoundPresetId,
  SOUND_PRESET_ORDER,
  SOUND_PRESETS,
} from '../services/audioEnhancer';
import { CoverArt } from './CoverArt';

interface FullPlayerCardProps {
  isOpen: boolean;
  currentTrack: Track | null;
  trackList: Track[];
  isPlaying: boolean;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSelectTrack: (track: Track) => void;
  currentTime: number;
  onSeek: (time: number) => void;
  volume: number;
  onVolumeChange: (vol: number) => void;
  isShuffle: boolean;
  onToggleShuffle: () => void;
  repeatMode: 'off' | 'all' | 'one';
  onCycleRepeat: () => void;
  isLiked: boolean;
  onToggleLike: () => void;
  soundPreset: SoundPresetId;
  onSelectSoundPreset: (preset: SoundPresetId) => void;
  onArtistClick?: () => void;
  onAlbumClick?: () => void;
  isDownloaded: boolean;
  downloadProgress?: number;
  onDownloadTrack: () => void;
  onOpenDownloads: () => void;
  isLyricsLoading?: boolean;
  isLyricsInstrumental?: boolean;
  onRetryLyrics?: () => void;
  onClose: () => void;
}

export const FullPlayerCard: React.FC<FullPlayerCardProps> = ({
  isOpen,
  currentTrack,
  trackList,
  isPlaying,
  onPlayPause,
  onNext,
  onPrevious,
  onSelectTrack,
  currentTime,
  onSeek,
  volume,
  onVolumeChange,
  isShuffle,
  onToggleShuffle,
  repeatMode,
  onCycleRepeat,
  isLiked,
  onToggleLike,
  soundPreset,
  onSelectSoundPreset,
  onArtistClick,
  onAlbumClick,
  isDownloaded,
  downloadProgress,
  onDownloadTrack,
  onOpenDownloads,
  isLyricsLoading = false,
  isLyricsInstrumental = false,
  onRetryLyrics,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'lyrics' | 'queue' | 'sound'>('lyrics');
  const [isHoveringScrubber, setIsHoveringScrubber] = useState(false);
  const activeLyricRef = useRef<HTMLElement | null>(null);

  const syncedLines = currentTrack?.syncedLyrics;
  const plainLines = currentTrack?.lyrics;
  const hasSyncedLyrics = Boolean(syncedLines && syncedLines.length > 0);
  const hasPlainLyrics = Boolean(plainLines && plainLines.length > 0);
  const hasLyrics = hasSyncedLyrics || hasPlainLyrics;
  const activeLyricIndex = currentTrack ? findActiveLyricIndex(currentTrack, currentTime) : -1;

  // Smoothly keep the currently sung lyric line centered while Lyrics tab is visible
  useEffect(() => {
    if (!isOpen || activeTab !== 'lyrics' || activeLyricIndex < 0) return;
    activeLyricRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeLyricIndex, activeTab, isOpen, currentTrack?.id]);

  if (!isOpen || !currentTrack) return null;

  const duration = currentTrack.duration || 0;
  const progressPct = calculateProgressPercentage(currentTime, duration);
  const showAmberProgress = isPlaying || progressPct > 0 || isHoveringScrubber;

  return (
    <>
      {/* Backdrop Scrim */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md transition-opacity duration-200"
      />

      {/* Floating Glass Cinema Player Shell */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Expanded Player"
        style={{ transformOrigin: 'center center' }}
        className="animate-modal-pop fixed inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 bottom-2 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 z-[70] w-auto sm:w-[min(94vw,880px)] max-h-[calc(100dvh-16px)] sm:max-h-[calc(100dvh-32px)] overflow-y-auto no-scrollbar rounded-[30px] bg-[#0B0E11] border border-white/[0.1] shadow-[0_32px_90px_rgba(0,0,0,0.85)] select-none"
      >
        {/* Soft Ambient Album Art Glow Layer */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[30px]">
          <CoverArt
            src={currentTrack.coverUrl}
            fallbackSrc={currentTrack.fallbackCoverUrl}
            alt=""
            className="w-full h-full object-cover scale-125 blur-3xl opacity-30 saturate-150"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-[#090C0F]/82 via-[#0B0E11]/88 to-[#07090B]/95" />
        </div>

        <div className="relative z-10 flex flex-col">
          {/* Main 2-Column Stage */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6 p-4 sm:p-6 items-stretch">
            {/* LEFT HERO STAGE: Full-Bleed Artwork Card with Floating Obsidian Glass Panel */}
            <div className="md:col-span-5 flex flex-col">
              <div className="relative w-full min-h-[420px] sm:min-h-[456px] rounded-[26px] overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.14] flex flex-col justify-center px-4 pb-4 pt-13 md:p-5">
                {/* Full-Bleed Sharp Artwork Canvas */}
                <div className="absolute inset-0">
                  <CoverArt
                    src={currentTrack.coverUrl}
                    fallbackSrc={currentTrack.fallbackCoverUrl}
                    alt={currentTrack.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/10 to-black/35" />
                </div>

                {/* Mobile Close Button tucked neatly above the floating glass card */}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close expanded player"
                  className="md:hidden absolute top-2.5 right-2.5 z-20 w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md text-white/90 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>

                {/* Signature Floating Obsidian Translucent Inner Glass Card */}
                <div className="relative z-10 w-full rounded-[22px] bg-black/74 backdrop-blur-xl border border-white/[0.09] px-5 pt-4 pb-5 flex flex-col justify-between min-h-[346px] sm:min-h-[372px] shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
                  {/* Top Row: Subtle Album Link + Signature Heart Button */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onAlbumClick?.();
                        onClose();
                      }}
                      className="text-[11px] font-medium text-white/50 hover:text-white/90 transition-colors truncate max-w-[180px] cursor-pointer text-left"
                    >
                      {currentTrack.album}
                    </button>

                    <button
                      type="button"
                      onClick={onToggleLike}
                      aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                      aria-pressed={isLiked}
                      className="w-10 h-10 -mr-1.5 -mt-1 rounded-full flex items-center justify-center transition-transform active:scale-90 hover:scale-110 cursor-pointer shrink-0"
                    >
                      <Heart
                        className={`w-[22px] h-[22px] transition-colors duration-150 ${
                          isLiked
                            ? 'text-[#F03E2F] fill-[#F03E2F] drop-shadow-[0_0_10px_rgba(240,62,47,0.55)]'
                            : 'text-white fill-white/95 hover:text-[#F03E2F]/90'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Centered Song Title & Artist */}
                  <div className="text-center px-1 mt-1 mb-5">
                    <h2
                      style={{ textWrap: 'balance' }}
                      className="text-[22px] sm:text-[24px] font-bold text-white tracking-tight leading-snug line-clamp-2"
                    >
                      {currentTrack.title}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        onArtistClick?.();
                        onClose();
                      }}
                      className="mt-1.5 text-sm font-medium text-white/60 hover:text-white transition-colors truncate max-w-full inline-block cursor-pointer"
                    >
                      {currentTrack.artist}
                    </button>
                  </div>

                  {/* Warm Amber-to-White Scrubber + Tucked Shuffle & Repeat Row */}
                  <div className="space-y-2.5">
                    <div
                      className="relative flex items-center h-5 cursor-pointer"
                      onMouseEnter={() => setIsHoveringScrubber(true)}
                      onMouseLeave={() => setIsHoveringScrubber(false)}
                    >
                      <div className="w-full h-[5px] bg-white/90 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-[background-color] duration-150 ${
                            showAmberProgress
                              ? 'bg-gradient-to-r from-[#E69820] to-[#FFB336]'
                              : 'bg-white'
                          }`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      {showAmberProgress && (
                        <div
                          className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#F5A623] shadow-[0_0_12px_rgba(245,166,35,0.9)] pointer-events-none"
                          style={{
                            left: `clamp(0px, calc(${progressPct}% - 7px), calc(100% - 14px))`,
                          }}
                        />
                      )}
                      <input
                        type="range"
                        min={0}
                        max={duration || 100}
                        value={currentTime}
                        onChange={(e) => onSeek(parseFloat(e.target.value))}
                        aria-label="Expanded player progress"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>

                    {/* Shuffle left · Tabular Timestamps center · Repeat right */}
                    <div className="flex items-center justify-between -mx-1.5">
                      <button
                        type="button"
                        onClick={onToggleShuffle}
                        aria-label="Toggle shuffle"
                        aria-pressed={isShuffle}
                        className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          isShuffle
                            ? 'text-[#F5A623]'
                            : 'text-white/65 hover:text-white'
                        }`}
                      >
                        <Shuffle className="w-4 h-4" />
                      </button>

                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/55 tabular-nums">
                        <span>{formatTime(currentTime)}</span>
                        <span aria-hidden="true">/</span>
                        <span>{formatTime(duration)}</span>
                      </div>

                      <button
                        type="button"
                        onClick={onCycleRepeat}
                        aria-label="Cycle repeat"
                        className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          repeatMode !== 'off'
                            ? 'text-[#F5A623]'
                            : 'text-white/65 hover:text-white'
                        }`}
                      >
                        {repeatMode === 'one' ? (
                          <Repeat1 className="w-4 h-4" />
                        ) : (
                          <Repeat className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Hero Transport Controls: Double-Chevron Skip + Luminous White-Halo Play Orb */}
                  <div className="flex items-center justify-center gap-6 my-3">
                    <button
                      type="button"
                      onClick={onPrevious}
                      aria-label="Previous track"
                      className="w-11 h-11 rounded-full flex items-center justify-center text-white/95 hover:text-white hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                    >
                      <svg viewBox="0 0 24 24" className="w-7 h-7 fill-current" aria-hidden="true">
                        <path d="M11.6 6.2a1 1 0 0 1 1.6.8v10a1 1 0 0 1-1.6.8l-6.4-5a1 1 0 0 1 0-1.6l6.4-5zm8.2 0a1 1 0 0 1 1.6.8v10a1 1 0 0 1-1.6.8l-6.4-5a1 1 0 0 1 0-1.6l6.4-5z" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      onClick={onPlayPause}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="w-[68px] h-[68px] rounded-full bg-black text-white flex items-center justify-center ring-1 ring-white/25 shadow-[0_0_28px_rgba(255,255,255,0.48),0_0_54px_rgba(255,255,255,0.18)] hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                    >
                      {isPlaying ? (
                        <svg viewBox="0 0 24 24" className="w-7 h-7 fill-current" aria-hidden="true">
                          <rect x="6" y="4.5" width="4.2" height="15" rx="1.6" />
                          <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.6" />
                        </svg>
                      ) : (
                        <svg
                          viewBox="0 0 24 24"
                          className="w-7 h-7 fill-current translate-x-[1.5px]"
                          aria-hidden="true"
                        >
                          <path d="M6.8 4.4a1.2 1.2 0 0 1 1.82-1.03l11.2 6.8a1.2 1.2 0 0 1 0 2.06l-11.2 6.8A1.2 1.2 0 0 1 6.8 18V4.4z" />
                        </svg>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={onNext}
                      aria-label="Next track"
                      className="w-11 h-11 rounded-full flex items-center justify-center text-white/95 hover:text-white hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                    >
                      <svg viewBox="0 0 24 24" className="w-7 h-7 fill-current" aria-hidden="true">
                        <path d="M4.2 6.2a1 1 0 0 0-1.6.8v10a1 1 0 0 0 1.6.8l6.4-5a1 1 0 0 0 0-1.6l-6.4-5zm8.2 0a1 1 0 0 0-1.6.8v10a1 1 0 0 0 1.6.8l6.4-5a1 1 0 0 0 0-1.6l-6.4-5z" />
                      </svg>
                    </button>
                  </div>

                  {/* Compact Cohesive Volume Strip */}
                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onVolumeChange(volume === 0 ? 0.7 : 0)}
                      aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white transition-colors cursor-pointer shrink-0"
                    >
                      {volume === 0 ? (
                        <VolumeX className="w-4 h-4" />
                      ) : volume < 0.5 ? (
                        <Volume1 className="w-4 h-4" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <div className="relative flex-1 flex items-center h-5 cursor-pointer">
                      <div className="w-full h-[3.5px] bg-white/25 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-white/90"
                          style={{ width: `${Math.round(volume * 100)}%` }}
                        />
                      </div>
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white shadow pointer-events-none"
                        style={{
                          left: `clamp(0px, calc(${Math.round(volume * 100)}% - 5px), calc(100% - 10px))`,
                        }}
                      />
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={volume}
                        onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                        aria-label="Expanded player volume"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COMPANION STAGE: Live Synced Lyrics, Up Next Queue & Sound Tuning */}
            <div className="md:col-span-7 flex flex-col min-h-[340px] sm:min-h-[456px] max-h-[456px]">
              {/* Top Bar: Clean Segmented Tabs + Close Button */}
              <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-white/[0.08]">
                <div
                  role="tablist"
                  aria-label="Player companion panels"
                  className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.06]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'lyrics'}
                    onClick={() => setActiveTab('lyrics')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'lyrics'
                        ? 'bg-white text-[#0B0E11] shadow-sm'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    <Mic2 className="w-3.5 h-3.5" />
                    <span>Lyrics</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'queue'}
                    onClick={() => setActiveTab('queue')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'queue'
                        ? 'bg-white text-[#0B0E11] shadow-sm'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                    <span>Up Next</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'sound'}
                    onClick={() => setActiveTab('sound')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'sound'
                        ? 'bg-white text-[#0B0E11] shadow-sm'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Sound</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close expanded player"
                  title="Close"
                  className="hidden md:flex w-10 h-10 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-white/75 hover:text-white items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Panel Content */}
              <div
                style={
                  activeTab === 'lyrics' && hasLyrics
                    ? {
                        maskImage:
                          'linear-gradient(to bottom, transparent 0%, black 8%, black 88%, transparent 100%)',
                        WebkitMaskImage:
                          'linear-gradient(to bottom, transparent 0%, black 8%, black 88%, transparent 100%)',
                      }
                    : undefined
                }
                className="flex-1 overflow-y-auto pt-5 pr-1 no-scrollbar"
              >
                {activeTab === 'lyrics' ? (
                  isLyricsLoading && !hasLyrics ? (
                    <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center gap-3 px-4">
                      <Loader2 className="w-6 h-6 text-[#F5A623] animate-spin" />
                      <p className="text-sm font-medium text-white/75">
                        Loading lyrics for {currentTrack.title}...
                      </p>
                    </div>
                  ) : !hasLyrics ? (
                    <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center gap-2 px-6">
                      <Mic2 className="w-8 h-8 text-white/25 mb-1" />
                      <p className="text-base font-semibold text-white">
                        {isLyricsInstrumental
                          ? 'This track is instrumental'
                          : 'Lyrics not found for this track'}
                      </p>
                      <p className="text-xs text-white/50 max-w-xs">
                        {isLyricsInstrumental
                          ? 'Sit back and enjoy the music.'
                          : 'Try retrying or play another song to view live synced lyrics.'}
                      </p>
                      {!isLyricsInstrumental && onRetryLyrics && (
                        <button
                          type="button"
                          onClick={onRetryLyrics}
                          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry lyrics</span>
                        </button>
                      )}
                    </div>
                  ) : hasSyncedLyrics ? (
                    <div className="space-y-1.5 pb-12">
                      {syncedLines!.map((line, idx) => {
                        const isActive = idx === activeLyricIndex;
                        const isPassed = idx < activeLyricIndex;
                        return (
                          <button
                            type="button"
                            key={`${line.timeSec}-${idx}`}
                            ref={isActive ? (el) => { activeLyricRef.current = el; } : undefined}
                            onClick={() => onSeek(line.timeSec)}
                            className={`w-full text-left rounded-xl px-3.5 py-2 transition-all duration-150 cursor-pointer flex items-baseline justify-between gap-3 ${
                              isActive
                                ? 'bg-white/[0.1] text-white text-lg sm:text-[20px] font-bold tracking-tight'
                                : isPassed
                                ? 'text-white/45 hover:text-white/80 hover:bg-white/[0.04] text-base font-semibold'
                                : 'text-white/30 hover:text-white/70 hover:bg-white/[0.04] text-base font-semibold'
                            }`}
                          >
                            <span className="leading-snug">{line.text}</span>
                            <span
                              className={`text-[11px] font-medium tabular-nums shrink-0 ${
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
                    <div className="space-y-2.5 pb-12 px-1">
                      {plainLines!.map((line, idx) => {
                        const isActive = idx === activeLyricIndex;
                        return (
                          <p
                            key={idx}
                            ref={isActive ? (el) => { activeLyricRef.current = el; } : undefined}
                            className={`rounded-xl px-3 py-1.5 transition-colors duration-150 leading-snug ${
                              isActive
                                ? 'bg-white/[0.08] text-white text-lg font-bold'
                                : 'text-white/60 text-base font-medium'
                            }`}
                          >
                            {line}
                          </p>
                        );
                      })}
                    </div>
                  )
                ) : activeTab === 'queue' ? (
                  trackList.length === 0 ? (
                    <p className="text-xs text-white/50 text-center py-14">Queue is empty.</p>
                  ) : (
                    <div className="space-y-1 pb-6">
                      {trackList.map((track, idx) => {
                        const isCurrent = track.id === currentTrack.id;
                        return (
                          <button
                            type="button"
                            key={`${track.id}-${idx}`}
                            onClick={() => onSelectTrack(track)}
                            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition-colors cursor-pointer text-left ${
                              isCurrent
                                ? 'bg-white/[0.1]'
                                : 'hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="w-10 h-10 rounded-lg overflow-hidden bg-black/40 shrink-0">
                              <CoverArt
                                src={track.coverUrl}
                                fallbackSrc={track.fallbackCoverUrl}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-sm font-semibold truncate ${
                                  isCurrent ? 'text-[#F5A623]' : 'text-white'
                                }`}
                              >
                                {track.title}
                              </p>
                              <p className="text-xs text-white/55 truncate">{track.artist}</p>
                            </div>
                            <span className="text-xs text-white/45 tabular-nums shrink-0">
                              {formatTime(track.duration)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : (
                  <div className="space-y-2 pb-6">
                    <p className="text-xs font-medium text-white/50 px-1 pb-1">
                      Audio profile · Real-time Web Audio tuning
                    </p>
                    {SOUND_PRESET_ORDER.map((id) => {
                      const cfg = SOUND_PRESETS[id];
                      const active = soundPreset === id;
                      return (
                        <button
                          type="button"
                          key={id}
                          onClick={() => onSelectSoundPreset(id)}
                          className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl transition-colors cursor-pointer text-left ${
                            active
                              ? 'bg-white/[0.12] text-white ring-1 ring-[#F5A623]/45'
                              : 'bg-white/[0.03] hover:bg-white/[0.07] text-white/80'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className={`text-sm font-semibold ${active ? 'text-[#F5A623]' : 'text-white'}`}>
                              {cfg.shortLabel}
                            </p>
                            <p className="text-xs text-white/55 mt-0.5">{cfg.description}</p>
                          </div>
                          {active && (
                            <span className="text-xs font-semibold text-[#F5A623] shrink-0">
                              Active
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Offline Download Action Bar Below the Big Player Card */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-3.5 border-t border-white/[0.08] bg-black/45">
            <div className="flex items-center gap-2.5 min-w-0 text-xs text-white/65">
              <HardDriveDownload
                className={`w-4 h-4 shrink-0 ${
                  isDownloaded ? 'text-[#48D990]' : 'text-white/45'
                }`}
              />
              <span className="truncate">
                {typeof downloadProgress === 'number'
                  ? `Saving for offline playback (${downloadProgress}%)...`
                  : isDownloaded
                  ? 'Saved offline · Plays without internet'
                  : 'Save this track for offline listening'}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isDownloaded && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDownloads();
                  }}
                  className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  Open Downloads
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (isDownloaded) {
                    onClose();
                    onOpenDownloads();
                  } else if (typeof downloadProgress !== 'number') {
                    onDownloadTrack();
                  }
                }}
                disabled={typeof downloadProgress === 'number'}
                aria-label={isDownloaded ? 'Downloaded for offline' : 'Download track for offline'}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isDownloaded
                    ? 'bg-[#48D990]/15 text-[#48D990] ring-1 ring-[#48D990]/35 hover:bg-[#48D990]/25'
                    : typeof downloadProgress === 'number'
                    ? 'bg-white/10 text-white/60 cursor-wait'
                    : 'bg-[#F5A623] hover:bg-[#FFB438] text-[#0B0E11]'
                }`}
              >
                {typeof downloadProgress === 'number' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Downloading {downloadProgress}%</span>
                  </>
                ) : isDownloaded ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Downloaded Offline</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Offline</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
