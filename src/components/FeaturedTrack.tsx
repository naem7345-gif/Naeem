import React from 'react';
import { Play, Pause, Plus, Check, Download, CheckCircle2, Loader2 } from 'lucide-react';
import { Track } from '../types/spotify';
import { CoverArt } from './CoverArt';
import { EqualizerBars } from './EqualizerBars';
import { formatTime } from '../utils/audioUtils';
import { prefetchTrackOnIntent } from '../services/musicApi';

interface FeaturedTrackProps {
  track: Track;
  isPlaying: boolean;
  isSaved: boolean;
  isDownloaded?: boolean;
  downloadProgress?: number;
  upNextTracks?: Track[];
  currentTrackId?: string | null;
  onPlay: () => void;
  onPlayUpNextTrack?: (track: Track) => void;
  onToggleSave: () => void;
  onDownload?: () => void;
  onOpenDownloads?: () => void;
  onArtistClick?: () => void;
  isOfflineMode?: boolean;
}

export const FeaturedTrack: React.FC<FeaturedTrackProps> = ({
  track,
  isPlaying,
  isSaved,
  isDownloaded = false,
  downloadProgress,
  upNextTracks = [],
  currentTrackId,
  onPlay,
  onPlayUpNextTrack,
  onToggleSave,
  onDownload,
  onOpenDownloads,
  onArtistClick,
  isOfflineMode = false,
}) => {
  const previewUpNext = upNextTracks
    .filter((t) => t.id !== track.id)
    .slice(0, 3);

  const handleIntentPrefetch = (target: Track, immediate = false) => {
    if (!isOfflineMode) {
      prefetchTrackOnIntent(target, immediate);
    }
  };

  return (
    <section
      aria-label="Featured track"
      className="relative rounded-[20px] overflow-hidden border border-white/[0.09] bg-[#10161A] p-4 sm:p-6 lg:px-8 lg:py-7 shadow-[0_20px_60px_rgba(0,0,0,0.45)]"
    >
      {/* Dynamic Album-Art Atmospheric Backdrop */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -inset-12 scale-125 blur-[56px] opacity-[0.42] saturate-150">
          <CoverArt
            src={track.coverUrl}
            fallbackSrc={track.fallbackCoverUrl}
            alt=""
            className="w-full h-full object-cover"
          />
        </div>
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(108deg, rgba(10,14,17,0.92) 0%, rgba(12,17,21,0.78) 48%, rgba(10,14,17,0.86) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 18% 45%, rgba(72,217,144,0.09) 0%, transparent 55%)',
          }}
        />
      </div>

      {/* Content Layout: Compact on Mobile, Editorial Asymmetric Split on Desktop */}
      <div className="relative z-10 flex flex-col xl:flex-row xl:items-center gap-5 sm:gap-7">
        {/* Left/Center Hero Spotlight */}
        <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-7">
          {/* Mobile: Compact Side-by-Side Header | sm+: Large Framed Cover */}
          <div className="flex items-center gap-4 sm:block shrink-0">
            <button
              type="button"
              onMouseEnter={() => handleIntentPrefetch(track)}
              onPointerDown={() => handleIntentPrefetch(track, true)}
              onClick={onPlay}
              aria-label={`Play ${track.title}`}
              className="relative w-24 h-24 sm:w-[188px] sm:h-[188px] lg:w-[208px] lg:h-[208px] rounded-[14px] overflow-hidden shrink-0 bg-[#181E21] shadow-[0_18px_44px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.16] cursor-pointer group"
            >
              <CoverArt
                src={track.coverUrl}
                fallbackSrc={track.fallbackCoverUrl}
                alt={track.title}
                className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
              />
              <span
                className={`absolute inset-0 bg-black/30 flex items-center justify-center transition-opacity duration-200 ${
                  isPlaying ? 'opacity-0 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                <span className="w-11 h-11 rounded-full bg-[#48D990] text-[#090C0E] shadow-xl flex items-center justify-center">
                  {isPlaying ? (
                    <Pause className="w-5 h-5 fill-current stroke-none" />
                  ) : (
                    <Play className="w-5 h-5 fill-current stroke-none translate-x-[0.5px]" />
                  )}
                </span>
              </span>
            </button>

            {/* Mobile-only Title/Artist next to compact square artwork */}
            <div className="sm:hidden min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#48D990]">
                {isPlaying && <EqualizerBars className="h-2.5" />}
                <span>{isPlaying ? 'Now Playing' : 'Featured Track'}</span>
              </div>
              <h2 className="font-display text-[22px] font-bold tracking-[-0.02em] text-[#F4F6F7] leading-[1.15] line-clamp-2">
                {track.title}
              </h2>
              <p
                onClick={onArtistClick}
                className={`text-[13px] text-[#C1C9CE] truncate ${
                  onArtistClick ? 'hover:text-[#F4F6F7] cursor-pointer' : ''
                }`}
              >
                {track.artist}
              </p>
              <p className="text-[11.5px] text-[#839096] truncate font-mono-tabular">
                {track.album}
                {track.duration ? ` · ${formatTime(track.duration)}` : ''}
              </p>
            </div>
          </div>

          {/* Track Metadata & Actions */}
          <div className="flex-1 min-w-0 flex flex-col items-start gap-2.5 w-full">
            {/* Desktop Eyebrow & Title */}
            <div className="hidden sm:flex flex-col items-start gap-2 w-full">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#48D990]">
                {isPlaying && <EqualizerBars className="h-3" />}
                <span>{isPlaying ? 'Now Playing' : 'Featured Track'}</span>
                {track.releaseYear && (
                  <span className="text-white/35 font-mono-tabular">· {track.releaseYear}</span>
                )}
              </div>

              <h2 className="font-display text-3xl lg:text-[38px] font-bold tracking-[-0.025em] text-[#F4F6F7] leading-[1.08] line-clamp-2 max-w-xl">
                {track.title}
              </h2>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-[#C1C9CE] max-w-full">
                <button
                  type="button"
                  onClick={onArtistClick}
                  disabled={!onArtistClick}
                  className={`font-medium text-left truncate max-w-full ${
                    onArtistClick
                      ? 'hover:text-[#F4F6F7] hover:underline cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  {track.artist}
                </button>
                <span className="text-white/25" aria-hidden="true">·</span>
                <span className="text-[#8E9BA1] truncate max-w-[260px]">{track.album}</span>
                {track.duration > 0 && (
                  <>
                    <span className="text-white/25" aria-hidden="true">·</span>
                    <span className="text-[#8E9BA1] text-[13px] font-mono-tabular">
                      {formatTime(track.duration)}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Action Row (Guaranteed single row on mobile & desktop) */}
            <div className="flex items-center gap-2 sm:gap-2.5 pt-0.5 sm:pt-2 w-full sm:w-auto">
              <button
                type="button"
                onMouseEnter={() => handleIntentPrefetch(track)}
                onPointerDown={() => handleIntentPrefetch(track, true)}
                onClick={onPlay}
                className="btn-fx-primary inline-flex items-center justify-center gap-2 px-5 sm:px-6 h-10 sm:h-11 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] font-semibold text-[13.5px] sm:text-sm shadow-[0_6px_22px_rgba(72,217,144,0.28)] cursor-pointer whitespace-nowrap shrink-0"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-current stroke-none" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleSave}
                aria-pressed={isSaved}
                className="btn-fx-soft inline-flex items-center justify-center gap-1.5 sm:gap-2 px-4 sm:px-5 h-10 sm:h-11 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-[#F4F6F7] border border-white/[0.12] font-medium text-[13px] sm:text-sm backdrop-blur-md cursor-pointer whitespace-nowrap shrink-0"
              >
                {isSaved ? (
                  <>
                    <Check className="w-4 h-4 text-[#48D990]" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>Save</span>
                  </>
                )}
              </button>

              {onDownload && (
                <button
                  type="button"
                  onClick={() => {
                    if (isDownloaded) {
                      onOpenDownloads?.();
                    } else if (typeof downloadProgress !== 'number') {
                      onDownload();
                    }
                  }}
                  disabled={typeof downloadProgress === 'number'}
                  aria-label={isDownloaded ? 'Downloaded offline' : 'Download track'}
                  title={isDownloaded ? 'Saved offline — Open Offline Studio' : 'Download for offline playback'}
                  className={`btn-fx-soft inline-flex items-center justify-center gap-2 px-3.5 sm:px-4.5 h-10 sm:h-11 rounded-full border font-medium text-[13px] sm:text-sm backdrop-blur-md cursor-pointer whitespace-nowrap shrink-0 ${
                    isDownloaded
                      ? 'bg-[#48D990]/14 border-[#48D990]/40 text-[#48D990] hover:bg-[#48D990]/22'
                      : typeof downloadProgress === 'number'
                      ? 'bg-white/[0.06] border-white/[0.12] text-[#A6B0B5] cursor-wait'
                      : 'bg-white/[0.06] hover:bg-white/[0.12] text-[#F4F6F7] border-white/[0.12]'
                  }`}
                >
                  {typeof downloadProgress === 'number' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#48D990]" />
                      <span className="font-mono-tabular">{downloadProgress}%</span>
                    </>
                  ) : isDownloaded ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#48D990]" />
                      <span className="hidden sm:inline">Offline</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span className="hidden sm:inline">Download</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Side (xl+): Sleek Frosted "Up Next" Studio Queue Rail */}
        {previewUpNext.length > 0 && onPlayUpNextTrack && (
          <div className="hidden xl:flex flex-col w-[300px] shrink-0 rounded-[14px] bg-black/32 backdrop-blur-xl border border-white/[0.08] p-3">
            <div className="flex items-center justify-between px-2 pb-2 mb-1 border-b border-white/[0.06]">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8E9BA1]">
                Up Next
              </span>
              <span className="text-[10.5px] font-mono-tabular text-[#727E84]">
                {previewUpNext.length} tracks
              </span>
            </div>
            <div className="space-y-1">
              {previewUpNext.map((item) => {
                const isItemActive = currentTrackId === item.id;
                return (
                  <button
                    key={`hero-next-${item.id}`}
                    type="button"
                    data-row-btn
                    onMouseEnter={() => handleIntentPrefetch(item)}
                    onPointerDown={() => handleIntentPrefetch(item, true)}
                    onClick={() => onPlayUpNextTrack(item)}
                    className="group w-full flex items-center gap-2.5 p-1.5 rounded-[9px] hover:bg-white/[0.07] transition-colors duration-150 cursor-pointer text-left"
                  >
                    <div className="relative w-9 h-9 rounded-[7px] overflow-hidden bg-[#181E21] ring-1 ring-white/10 shrink-0">
                      <CoverArt
                        src={item.coverUrl}
                        fallbackSrc={item.fallbackCoverUrl}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/50 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Play className="w-3.5 h-3.5 fill-current stroke-none translate-x-[0.5px]" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-[12.5px] font-medium truncate ${
                          isItemActive ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-[11px] text-[#839096] truncate">{item.artist}</p>
                    </div>
                    {item.duration > 0 && (
                      <span className="text-[11px] font-mono-tabular text-[#727E84] shrink-0">
                        {formatTime(item.duration)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
