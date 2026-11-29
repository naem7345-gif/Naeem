import React from 'react';
import { Play, Pause, Plus, Check, Star, Download, CheckCircle2, Loader2 } from 'lucide-react';
import { Track } from '../types/spotify';
import { CoverArt } from './CoverArt';
import { formatTime } from '../utils/audioUtils';

interface FeaturedTrackProps {
  track: Track;
  isPlaying: boolean;
  isSaved: boolean;
  isDownloaded?: boolean;
  downloadProgress?: number;
  onPlay: () => void;
  onToggleSave: () => void;
  onDownload?: () => void;
  onOpenDownloads?: () => void;
  onArtistClick?: () => void;
}

export const FeaturedTrack: React.FC<FeaturedTrackProps> = ({
  track,
  isPlaying,
  isSaved,
  isDownloaded = false,
  downloadProgress,
  onPlay,
  onToggleSave,
  onDownload,
  onOpenDownloads,
  onArtistClick,
}) => {
  return (
    <section
      aria-label="Featured track"
      className="relative rounded-[18px] overflow-hidden border border-white/[0.08] bg-[#13191C] p-5 sm:p-6 lg:px-7 lg:py-6 min-h-[244px] flex flex-col sm:flex-row items-start sm:items-center gap-5 sm:gap-7"
    >
      {/* Restrained Atmospheric Dusk & Mountain Silhouette Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(125deg, #10181A 0%, #152224 38%, #22252E 72%, #181C24 100%)',
          }}
        />
        {/* Layered SVG Mountain Ridges on Right */}
        <svg
          viewBox="0 0 1200 320"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full opacity-55"
        >
          <path
            d="M360,320 L520,210 L650,248 L790,145 L930,215 L1075,110 L1200,195 L1200,320 Z"
            fill="#1B2329"
          />
          <path
            d="M460,320 L620,235 L765,265 L915,175 L1045,235 L1200,155 L1200,320 Z"
            fill="#13191D"
          />
          <path
            d="M640,320 L820,242 L970,275 L1120,215 L1200,250 L1200,320 Z"
            fill="#0F1518"
          />
        </svg>
        {/* Left-to-Right Contrast Scrim */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(16,22,25,0.92) 0%, rgba(16,22,25,0.72) 52%, rgba(16,22,25,0.28) 100%)',
          }}
        />
      </div>

      {/* Album Artwork */}
      <button
        type="button"
        onClick={onPlay}
        aria-label={`Play ${track.title}`}
        className="relative z-10 w-36 h-36 sm:w-[196px] sm:h-[196px] lg:w-[216px] lg:h-[216px] rounded-[14px] overflow-hidden shrink-0 bg-[#181E21] shadow-[0_14px_34px_rgba(0,0,0,0.55)] ring-1 ring-white/10 cursor-pointer group"
      >
        <CoverArt
          src={track.coverUrl}
          fallbackSrc={track.fallbackCoverUrl}
          alt={track.title}
          className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      </button>

      {/* Track Metadata & Actions */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col items-start gap-2.5 w-full">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#48D990]/10 border border-[#48D990]/20 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#48D990]">
          <Star className="w-3 h-3 shrink-0" />
          <span>{isPlaying ? 'Now Playing' : 'Featured Track'}</span>
        </span>

        <h2 className="text-2xl sm:text-3xl lg:text-[34px] font-bold tracking-tight text-[#F5F6F5] leading-[1.15] line-clamp-2 max-w-2xl">
          {track.title}
        </h2>

        <div className="space-y-0.5 max-w-full">
          <p
            onClick={onArtistClick}
            className={`text-sm sm:text-[15px] text-[#A5ADB0] truncate ${
              onArtistClick ? 'hover:text-[#F5F6F5] hover:underline cursor-pointer' : ''
            }`}
          >
            {track.artist}
          </p>
          <p className="text-xs sm:text-[13px] text-[#747F83] truncate tabular-nums">
            {track.album}
            {track.duration ? ` · ${formatTime(track.duration)}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1.5">
          <button
            type="button"
            onClick={onPlay}
            className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-2 sm:py-2.5 rounded-full bg-[#48D990] hover:bg-[#65E4A4] active:scale-[0.98] text-[#0D1113] font-semibold text-sm transition-all duration-150 cursor-pointer whitespace-nowrap"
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
            className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full bg-[#1B2226]/90 hover:bg-[#242D32] active:scale-[0.98] text-[#F5F6F5] border border-white/[0.12] font-medium text-sm transition-all duration-150 cursor-pointer whitespace-nowrap"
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
              className={`inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full border font-medium text-sm transition-all duration-150 cursor-pointer whitespace-nowrap ${
                isDownloaded
                  ? 'bg-[#48D990]/14 border-[#48D990]/40 text-[#48D990] hover:bg-[#48D990]/22'
                  : typeof downloadProgress === 'number'
                  ? 'bg-[#1B2226]/90 border-white/[0.12] text-[#A5ADB0] cursor-wait'
                  : 'bg-[#1B2226]/90 hover:bg-[#242D32] active:scale-[0.98] text-[#F5F6F5] border-white/[0.12]'
              }`}
            >
              {typeof downloadProgress === 'number' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#48D990]" />
                  <span>Downloading {downloadProgress}%</span>
                </>
              ) : isDownloaded ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#48D990]" />
                  <span>Downloaded</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Download</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
