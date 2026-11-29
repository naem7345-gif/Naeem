import React, { useState } from 'react';
import {
  ChevronDown,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  Volume1,
  VolumeX,
  Heart,
  Mic2,
  ListMusic,
  Disc3,
  AudioLines,
  Download,
  CheckCircle2,
  Loader2,
  HardDriveDownload,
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
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'queue' | 'lyrics'>('queue');
  const [isHoveringScrubber, setIsHoveringScrubber] = useState(false);

  if (!isOpen || !currentTrack) return null;

  const duration = currentTrack.duration || 0;
  const progressPct = calculateProgressPercentage(currentTime, duration);
  const syncedLines = currentTrack.syncedLyrics;
  const plainLines = currentTrack.lyrics;
  const hasLyrics =
    (syncedLines && syncedLines.length > 0) ||
    (plainLines && plainLines.length > 0);
  const activeLyricIndex = findActiveLyricIndex(currentTrack, currentTime);

  return (
    <>
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 z-[70] bg-[#06090A]/80 backdrop-blur-sm transition-opacity duration-200"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Expanded Player"
        style={{ transformOrigin: 'bottom center' }}
        className="animate-modal-pop fixed bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 z-[70] w-[calc(100vw-16px)] sm:w-[min(94vw,760px)] max-h-[calc(100dvh-16px)] overflow-y-auto no-scrollbar rounded-2xl bg-[#101719] border border-white/[0.08] shadow-[0_24px_64px_rgba(0,0,0,0.75)] select-none"
      >
        <div className="relative z-10 flex flex-col">
          {/* Top Header */}
          <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-white/[0.08] bg-[#141B1E]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#181E21] border border-white/[0.08] flex items-center justify-center shrink-0">
                <Disc3 className={`w-3.5 h-3.5 text-[#48D990] ${isPlaying ? 'animate-spin' : ''}`} />
              </div>
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    onAlbumClick?.();
                    onClose();
                  }}
                  className="text-xs font-semibold text-[#F5F6F5] truncate hover:text-[#48D990] hover:underline cursor-pointer text-left block max-w-[200px] sm:max-w-[300px]"
                >
                  {currentTrack.album}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Collapse expanded player"
              title="Collapse player"
              className="hidden sm:flex items-center justify-center w-10 h-1 rounded-full bg-white/20 hover:bg-white/40 transition-colors cursor-pointer"
            />

            <div className="flex items-center gap-2 shrink-0">
              {currentTrack.quality && (
                <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-[#181E21] border border-white/[0.08] text-[10px] font-semibold tracking-wide text-[#A5ADB0]">
                  {currentTrack.quality}
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close expanded player"
                title="Close"
                className="w-8 h-8 rounded-full bg-[#181E21] hover:bg-[#20272A] border border-white/[0.08] text-[#A5ADB0] hover:text-[#F5F6F5] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 2-Column Body */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 p-4 sm:p-6 items-start">
            {/* Left Stage */}
            <div className="md:col-span-6 flex flex-col items-center gap-4">
              <div className="flex items-center gap-4 w-full">
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-white/[0.08] bg-[#181E21] shadow-lg shrink-0">
                  <CoverArt
                    src={currentTrack.coverUrl}
                    fallbackSrc={currentTrack.fallbackCoverUrl}
                    alt={currentTrack.title}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="flex-1 min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-[#F5F6F5] truncate tracking-tight">
                    {currentTrack.title}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      onArtistClick?.();
                      onClose();
                    }}
                    className="text-xs sm:text-sm text-[#A5ADB0] hover:text-[#F5F6F5] hover:underline cursor-pointer truncate mt-0.5 block text-left max-w-full"
                  >
                    {currentTrack.artist}
                  </button>

                  <button
                    type="button"
                    onClick={onToggleLike}
                    aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                    className={`mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                      isLiked
                        ? 'bg-[#48D990]/12 border-[#48D990]/35 text-[#48D990]'
                        : 'bg-[#181E21] hover:bg-[#20272A] border-white/[0.08] text-[#F5F6F5]'
                    }`}
                  >
                    <Heart
                      className={`w-3.5 h-3.5 transition-colors ${
                        isLiked ? 'text-[#48D990] fill-[#48D990]' : 'text-[#A5ADB0]'
                      }`}
                    />
                    <span>{isLiked ? 'Saved' : 'Save'}</span>
                  </button>
                </div>
              </div>

              {/* Scrubber */}
              <div
                className="w-full space-y-1.5"
                onMouseEnter={() => setIsHoveringScrubber(true)}
                onMouseLeave={() => setIsHoveringScrubber(false)}
              >
                <div className="relative flex items-center h-4 cursor-pointer">
                  <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-colors ${
                        isHoveringScrubber ? 'bg-[#48D990]' : 'bg-[#F5F6F5]'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-[#F5F6F5] shadow pointer-events-none"
                    style={{ left: `clamp(0px, calc(${progressPct}% - 6px), calc(100% - 12px))` }}
                  />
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
                <div className="flex items-center justify-between text-[11px] font-medium text-[#747F83] font-mono-tabular">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Transport Controls */}
              <div className="flex items-center justify-center gap-3.5">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-label="Toggle shuffle"
                  aria-pressed={isShuffle}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    isShuffle ? 'text-[#48D990]' : 'text-[#A5ADB0] hover:text-[#F5F6F5]'
                  }`}
                >
                  <Shuffle className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onPrevious}
                  aria-label="Previous track"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#F5F6F5] hover:bg-[#20272A] transition-colors cursor-pointer"
                >
                  <SkipBack className="w-4.5 h-4.5 fill-current stroke-none" />
                </button>

                <button
                  type="button"
                  onClick={onPlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-11 h-11 rounded-full bg-[#F5F6F5] hover:bg-white text-[#0D1113] flex items-center justify-center shadow transition-transform active:scale-95 cursor-pointer"
                >
                  {isPlaying ? (
                    <svg viewBox="0 0 16 16" className="w-4.5 h-4.5 fill-current" aria-hidden="true">
                      <path d="M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 16 16" className="w-4.5 h-4.5 fill-current translate-x-[0.5px]" aria-hidden="true">
                      <path d="M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288V1.713z" />
                    </svg>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next track"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#F5F6F5] hover:bg-[#20272A] transition-colors cursor-pointer"
                >
                  <SkipForward className="w-4.5 h-4.5 fill-current stroke-none" />
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  aria-label="Cycle repeat"
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    repeatMode !== 'off' ? 'text-[#48D990]' : 'text-[#A5ADB0] hover:text-[#F5F6F5]'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-4 h-4" />
                  ) : (
                    <Repeat className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* Volume & Sound Preset Selector */}
              <div className="w-full space-y-2.5 flex flex-col items-center">
                <div className="w-full max-w-[240px] flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-[#181E21] border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => onVolumeChange(volume === 0 ? 0.7 : 0)}
                    aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors cursor-pointer shrink-0"
                  >
                    {volume === 0 ? (
                      <VolumeX className="w-4 h-4" />
                    ) : volume < 0.5 ? (
                      <Volume1 className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                    aria-label="Expanded player volume"
                    className="flex-1 h-1 accent-[#48D990] cursor-pointer"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-center gap-1">
                  <AudioLines className="w-3.5 h-3.5 text-[#48D990] mr-0.5 shrink-0" />
                  {SOUND_PRESET_ORDER.map((id) => {
                    const cfg = SOUND_PRESETS[id];
                    const active = soundPreset === id;
                    return (
                      <button
                        type="button"
                        key={id}
                        onClick={() => onSelectSoundPreset(id)}
                        title={cfg.description}
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#48D990] text-[#0D1113] border-[#48D990]'
                            : 'bg-[#181E21] text-[#A5ADB0] border-white/[0.08] hover:bg-[#20272A] hover:text-[#F5F6F5]'
                        }`}
                      >
                        {cfg.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Column: Queue & Lyrics Panel */}
            <div className="md:col-span-6 flex flex-col rounded-xl bg-[#181E21] border border-white/[0.08] overflow-hidden h-[220px] sm:h-[268px]">
              <div className="flex items-center gap-2 p-2.5 border-b border-white/[0.08] bg-[#141B1E]">
                <button
                  type="button"
                  onClick={() => setActiveTab('queue')}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'queue'
                      ? 'bg-[#F5F6F5] text-[#0D1113]'
                      : 'bg-transparent text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-[#20272A]'
                  }`}
                >
                  <ListMusic className="w-3.5 h-3.5" />
                  <span>Up Next</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('lyrics')}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'lyrics'
                      ? 'bg-[#F5F6F5] text-[#0D1113]'
                      : 'bg-transparent text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-[#20272A]'
                  }`}
                >
                  <Mic2 className="w-3.5 h-3.5" />
                  <span>Lyrics</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1 no-scrollbar">
                {activeTab === 'queue' ? (
                  trackList.length === 0 ? (
                    <p className="text-xs text-[#747F83] text-center py-10">Queue is empty.</p>
                  ) : (
                    trackList.map((track, idx) => {
                      const isCurrent = track.id === currentTrack.id;
                      return (
                        <button
                          type="button"
                          key={`${track.id}-${idx}`}
                          onClick={() => onSelectTrack(track)}
                          className={`w-full flex items-center gap-2.5 p-1.5 rounded-lg transition-colors cursor-pointer text-left ${
                            isCurrent
                              ? 'bg-[#20272A] border border-[#48D990]/25'
                              : 'border border-transparent hover:bg-[#20272A]'
                          }`}
                        >
                          <div className="relative w-9 h-9 rounded-md overflow-hidden bg-[#101719] shrink-0">
                            <CoverArt
                              src={track.coverUrl}
                              fallbackSrc={track.fallbackCoverUrl}
                              alt={track.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-semibold truncate ${
                                isCurrent ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                              }`}
                            >
                              {track.title}
                            </p>
                            <p className="text-[11px] text-[#A5ADB0] truncate">{track.artist}</p>
                          </div>
                          <span className="text-[11px] text-[#747F83] font-mono-tabular shrink-0 pr-1">
                            {formatTime(track.duration)}
                          </span>
                        </button>
                      );
                    })
                  )
                ) : !hasLyrics ? (
                  <div className="flex flex-col items-center justify-center text-center py-12 px-3">
                    <p className="text-sm font-semibold text-[#F5F6F5]">
                      Lyrics unavailable for this track
                    </p>
                    <p className="text-xs text-[#747F83] mt-1">
                      Select another track to view synced lyrics.
                    </p>
                  </div>
                ) : syncedLines && syncedLines.length > 0 ? (
                  <div className="space-y-1.5 p-1.5">
                    {syncedLines.map((line, idx) => {
                      const isActive = idx === activeLyricIndex;
                      return (
                        <button
                          type="button"
                          key={`${line.timeSec}-${idx}`}
                          onClick={() => onSeek(line.timeSec)}
                          className={`w-full text-left text-sm font-semibold transition-colors cursor-pointer rounded-lg px-2.5 py-1.5 ${
                            isActive
                              ? 'text-[#F5F6F5] bg-[#20272A] border-l-2 border-[#48D990]'
                              : idx < activeLyricIndex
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
                  <div className="space-y-2 p-2">
                    {plainLines!.map((line, idx) => (
                      <p
                        key={idx}
                        className={`text-sm font-semibold ${
                          idx === activeLyricIndex ? 'text-[#F5F6F5]' : 'text-[#A5ADB0]'
                        }`}
                      >
                        {line}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Download Action Bar on Big Player Card */}
          <div className="flex items-center justify-between gap-2.5 px-4 sm:px-6 py-2.5 sm:py-3 border-t border-white/[0.08] bg-[#141B1E]">
            <div className="flex items-center gap-2 min-w-0 text-xs text-[#A5ADB0]">
              <HardDriveDownload
                className={`w-4 h-4 shrink-0 ${
                  isDownloaded ? 'text-[#48D990]' : 'text-[#747F83]'
                }`}
              />
              <span className="truncate">
                {typeof downloadProgress === 'number'
                  ? `Saving (${downloadProgress}%)...`
                  : isDownloaded
                  ? 'Saved offline — plays without internet'
                  : 'Save track for offline listening'}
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
                  className="px-3.5 py-2 rounded-full bg-[#181E21] hover:bg-[#20272A] border border-white/[0.1] text-xs font-semibold text-[#F5F6F5] transition-colors cursor-pointer whitespace-nowrap"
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
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isDownloaded
                    ? 'bg-[#48D990]/15 border border-[#48D990]/40 text-[#48D990] hover:bg-[#48D990]/25'
                    : typeof downloadProgress === 'number'
                    ? 'bg-[#20272A] border border-white/[0.1] text-[#A5ADB0] cursor-wait'
                    : 'bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113]'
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
                    <span>Download</span>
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
