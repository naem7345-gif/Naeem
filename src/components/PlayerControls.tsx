import React, { useState } from 'react';
import {
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  Volume1,
  VolumeX,
  Heart,
  Maximize2,
  Mic2,
  ListMusic,
  AudioLines,
  Home,
  Compass,
  Radio,
  Library,
  Download,
  Loader2,
} from 'lucide-react';
import { Track, ViewState } from '../types/spotify';
import { formatTime, calculateProgressPercentage } from '../utils/audioUtils';
import { SoundPresetId, getPresetConfig } from '../services/audioEnhancer';
import { CoverArt } from './CoverArt';
import { AudioVisualizerCanvas } from './AudioVisualizerCanvas';

interface PlayerControlsProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering?: boolean;
  isSynthFallback?: boolean;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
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
  isRightDrawerOpen: boolean;
  onToggleRightDrawer: () => void;
  isLyricsOpen: boolean;
  onToggleLyrics: () => void;
  onOpenFullPlayer: () => void;
  soundPreset: SoundPresetId;
  onCycleSoundPreset: () => void;
  onTrackTitleClick?: () => void;
  onArtistClick?: () => void;
  viewState: ViewState;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
}

export const PlayerControls: React.FC<PlayerControlsProps> = ({
  currentTrack,
  isPlaying,
  isBuffering = false,
  isSynthFallback = false,
  onPlayPause,
  onNext,
  onPrevious,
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
  isRightDrawerOpen,
  onToggleRightDrawer,
  isLyricsOpen,
  onToggleLyrics,
  onOpenFullPlayer,
  soundPreset,
  onCycleSoundPreset,
  onTrackTitleClick,
  onArtistClick,
  viewState,
  setViewState,
}) => {
  const [isHoveringScrubber, setIsHoveringScrubber] = useState(false);
  const [isHoveringVolume, setIsHoveringVolume] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [prevVolume, setPrevVolume] = useState(volume);

  const duration = currentTrack?.duration || 0;
  const progressPct = calculateProgressPercentage(currentTime, duration);

  const handleToggleMute = () => {
    if (isMuted) {
      setIsMuted(false);
      onVolumeChange(prevVolume > 0 ? prevVolume : 0.7);
    } else {
      setPrevVolume(volume);
      setIsMuted(true);
      onVolumeChange(0);
    }
  };

  const handleVolumeInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setIsMuted(val === 0);
    onVolumeChange(val);
  };

  const mobileNavItems = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      active: viewState.type === 'home',
      onClick: () => setViewState({ type: 'home', filterTab: 'all' }),
    },
    {
      id: 'browse',
      label: 'Browse',
      icon: Compass,
      active: viewState.type === 'search',
      onClick: () => setViewState({ type: 'search', searchQuery: '' }),
    },
    {
      id: 'radio',
      label: 'Radio',
      icon: Radio,
      active: viewState.type === 'radio',
      onClick: () => setViewState({ type: 'radio' }),
    },
    {
      id: 'library',
      label: 'Library',
      icon: Library,
      active: viewState.type === 'library',
      onClick: () => setViewState({ type: 'library' }),
    },
    {
      id: 'liked',
      label: 'Liked',
      icon: Heart,
      active: viewState.type === 'playlist' && viewState.id === 'playlist-liked',
      onClick: () => setViewState({ type: 'playlist', id: 'playlist-liked' }),
    },
    {
      id: 'downloads',
      label: 'Offline',
      icon: Download,
      active: viewState.type === 'downloads',
      onClick: () => setViewState({ type: 'downloads' }),
    },
  ];

  return (
    <>
      {/* Mobile Mini-Player + Bottom Nav (< md) — Compact <=112px combined sticky height */}
      <div className="md:hidden flex flex-col shrink-0 bg-[#0B1013]/95 backdrop-blur-2xl border-t border-white/[0.08] select-none z-20">
        {currentTrack ? (
          <div className="relative">
            {/* Sleek Top Edge Progress Hairline */}
            <div className="w-full h-[2px] bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#34C97E] to-[#65E4A4] transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="px-3 py-1.5 flex items-center justify-between gap-2 min-w-0">
              <button
                type="button"
                data-row-btn
                onClick={onOpenFullPlayer}
                aria-label={`Open full player for ${currentTrack.title}`}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="w-9 h-9 rounded-[8px] overflow-hidden bg-[#181E21] ring-1 ring-white/12 shrink-0">
                  <CoverArt
                    src={currentTrack.coverUrl}
                    fallbackSrc={currentTrack.fallbackCoverUrl}
                    alt={currentTrack.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[#F4F6F7] truncate leading-tight">
                    {currentTrack.title}
                  </p>
                  <p className="text-[11px] text-[#8E9BA1] truncate mt-0.5">
                    {currentTrack.artist}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <AudioVisualizerCanvas
                  isPlaying={isPlaying && !isBuffering}
                  trackId={currentTrack.id}
                  isSynthFallback={isSynthFallback}
                  barCount={10}
                  compact
                  testId="mobile-audio-visualizer"
                  className="w-10 h-5 mr-0.5"
                />
                <button
                  type="button"
                  onClick={onToggleLike}
                  aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#A6B0B5] hover:text-[#F4F6F7] cursor-pointer"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      isLiked ? 'text-[#48D990] fill-[#48D990]' : ''
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={onPlayPause}
                  aria-label={isPlaying ? (isBuffering ? 'Loading track' : 'Pause') : 'Play'}
                  className="btn-fx-soft w-8.5 h-8.5 rounded-full bg-[#F4F6F7] text-[#090C0E] flex items-center justify-center shadow-sm cursor-pointer"
                >
                  {isPlaying && isBuffering ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : isPlaying ? (
                    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current" aria-hidden="true">
                      <path d="M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current translate-x-[0.5px]" aria-hidden="true">
                      <path d="M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288V1.713z" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next track"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#A6B0B5] hover:text-[#F4F6F7] cursor-pointer"
                >
                  <SkipForward className="w-4 h-4 fill-current stroke-none" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="px-3 py-2 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[8px] shimmer-surface shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#F4F6F7] truncate">Select a track to play</p>
              <p className="text-[11px] text-[#727E84] truncate">Ready to stream</p>
            </div>
          </div>
        )}

        <nav
          aria-label="Mobile navigation"
          className="grid grid-cols-6 border-t border-white/[0.06] bg-[#0D1215] px-1 py-0.5"
        >
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[8px] min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer ${
                  item.active ? 'text-[#48D990]' : 'text-[#727E84] hover:text-[#A6B0B5]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Desktop Persistent Studio Audio Console (>= md) */}
      <footer
        aria-label="Audio player"
        className="hidden md:flex relative h-[88px] px-6 bg-[#0B1013]/95 backdrop-blur-2xl border-t border-white/[0.08] items-center justify-between gap-4 select-none z-20 shrink-0 overflow-hidden"
      >
        {/* Subtle Ambient Artwork Glow Behind Left Track Slot */}
        {currentTrack && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-8 top-1/2 -translate-y-1/2 w-56 h-36 opacity-[0.16] blur-[44px] saturate-150"
          >
            <CoverArt
              src={currentTrack.coverUrl}
              fallbackSrc={currentTrack.fallbackCoverUrl}
              alt=""
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* Left: Current Track + Live Frequency Visualizer */}
        <div className="relative z-10 flex items-center gap-3 w-[28%] min-w-[200px] lg:w-[31%] lg:min-w-[260px]">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={onOpenFullPlayer}
                aria-label="Open full player"
                className="relative group shrink-0 w-[54px] h-[54px] rounded-[10px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.14] shadow-[0_8px_20px_rgba(0,0,0,0.45)] cursor-pointer"
              >
                <CoverArt
                  src={currentTrack.coverUrl}
                  fallbackSrc={currentTrack.fallbackCoverUrl}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                <span className="absolute inset-0 bg-black/55 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                  <Maximize2 className="w-4 h-4" />
                </span>
              </button>

              <div className="flex flex-col min-w-0 flex-1 pr-0.5">
                <button
                  type="button"
                  data-row-btn
                  onClick={onTrackTitleClick}
                  title={currentTrack.title}
                  className="text-left text-[14px] font-semibold text-[#F4F6F7] truncate hover:underline cursor-pointer"
                >
                  {currentTrack.title}
                </button>
                <button
                  type="button"
                  data-row-btn
                  onClick={onArtistClick}
                  title={currentTrack.artist}
                  className="text-left text-[12px] text-[#98A4AA] truncate hover:text-[#F4F6F7] hover:underline cursor-pointer mt-0.5"
                >
                  {currentTrack.artist}
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleLike}
                aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#98A4AA] hover:text-[#F4F6F7] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
              >
                <Heart
                  className={`w-4 h-4 ${
                    isLiked ? 'text-[#48D990] fill-[#48D990]' : ''
                  }`}
                />
              </button>

              <AudioVisualizerCanvas
                isPlaying={isPlaying && !isBuffering}
                trackId={currentTrack.id}
                isSynthFallback={isSynthFallback}
                barCount={22}
                testId="player-audio-visualizer"
                className="hidden lg:block w-[112px] xl:w-[144px] h-[36px] ml-1 shrink-0"
              />
            </>
          ) : (
            <div className="flex items-center gap-3">
              <div className="w-[54px] h-[54px] rounded-[10px] shimmer-surface shrink-0" />
              <div>
                <p className="text-sm text-[#F4F6F7] font-medium">Select a song to play</p>
                <p className="text-xs text-[#727E84]">Ready to stream</p>
              </div>
            </div>
          )}
        </div>

        {/* Center: Playback Controls & Precision Scrubber */}
        <div className="relative z-10 flex flex-col items-center flex-1 max-w-[540px]">
          <div className="flex items-center gap-4 mb-1.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Toggle shuffle"
              aria-pressed={isShuffle}
              className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                isShuffle
                  ? 'text-[#48D990]'
                  : 'text-[#8E9BA1] hover:text-[#F4F6F7] hover:bg-white/[0.05]'
              }`}
            >
              <Shuffle className="w-4 h-4" />
              {isShuffle && (
                <span className="absolute -bottom-0.5 w-1 h-1 rounded-full bg-[#48D990]" />
              )}
            </button>

            <button
              type="button"
              onClick={onPrevious}
              aria-label="Previous track"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#B7C0C4] hover:text-[#F4F6F7] hover:bg-white/[0.05] transition-colors duration-150 cursor-pointer"
            >
              <SkipBack className="w-4 h-4 fill-current stroke-none" />
            </button>

            <button
              type="button"
              onClick={onPlayPause}
              aria-label={isPlaying ? (isBuffering ? 'Loading track' : 'Pause') : 'Play'}
              className="btn-fx-soft w-10 h-10 rounded-full bg-[#F4F6F7] hover:bg-white text-[#090C0E] flex items-center justify-center shadow-[0_4px_18px_rgba(255,255,255,0.16)] cursor-pointer"
            >
              {isPlaying && isBuffering ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : isPlaying ? (
                <svg viewBox="0 0 16 16" className="w-4 h-4 fill-current" aria-hidden="true">
                  <path d="M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" className="w-4 h-4 fill-current translate-x-[0.5px]" aria-hidden="true">
                  <path d="M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288V1.713z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#B7C0C4] hover:text-[#F4F6F7] hover:bg-white/[0.05] transition-colors duration-150 cursor-pointer"
            >
              <SkipForward className="w-4 h-4 fill-current stroke-none" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                repeatMode !== 'off'
                  ? 'text-[#48D990]'
                  : 'text-[#8E9BA1] hover:text-[#F4F6F7] hover:bg-white/[0.05]'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-4 h-4" />
              ) : (
                <Repeat className="w-4 h-4" />
              )}
              {repeatMode !== 'off' && (
                <span className="absolute -bottom-0.5 w-1 h-1 rounded-full bg-[#48D990]" />
              )}
            </button>
          </div>

          <div
            className="w-full flex items-center gap-3 text-[11px] font-mono-tabular text-[#727E84]"
            onMouseEnter={() => setIsHoveringScrubber(true)}
            onMouseLeave={() => setIsHoveringScrubber(false)}
          >
            <span className="w-10 text-right">{formatTime(currentTime)}</span>
            <div className="relative flex-1 flex items-center h-4 cursor-pointer">
              <div
                className={`w-full bg-white/[0.12] rounded-full overflow-hidden transition-[height] duration-150 ${
                  isHoveringScrubber ? 'h-[5px]' : 'h-[4px]'
                }`}
              >
                <div
                  className={`h-full rounded-full transition-colors duration-150 ${
                    isHoveringScrubber
                      ? 'bg-gradient-to-r from-[#34C97E] to-[#65E4A4]'
                      : 'bg-[#E9EEF0]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div
                className={`absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-[0_0_10px_rgba(72,217,144,0.5)] transition-opacity duration-150 pointer-events-none ${
                  isHoveringScrubber ? 'opacity-100' : 'opacity-0'
                }`}
                style={{ left: `clamp(0px, calc(${progressPct}% - 7px), calc(100% - 14px))` }}
              />
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={currentTime}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                aria-label="Seek playback position"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </div>
            <span className="w-10 text-left">{formatTime(duration)}</span>
          </div>
        </div>

        {/* Right: Secondary Studio Controls */}
        <div className="relative z-10 flex items-center gap-1 lg:gap-1.5 w-[27%] min-w-[180px] lg:w-[30%] lg:min-w-[230px] justify-end">
          <button
            type="button"
            onClick={onCycleSoundPreset}
            aria-label={`Sound Enhancer: ${getPresetConfig(soundPreset).label}`}
            title={`Audio preset: ${getPresetConfig(soundPreset).label}`}
            className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
              soundPreset !== 'flat'
                ? 'bg-[#48D990]/[0.11] text-[#48D990] hover:bg-[#48D990]/[0.18]'
                : 'text-[#8E9BA1] hover:text-[#F4F6F7] hover:bg-white/[0.06]'
            }`}
          >
            <AudioLines className="w-3.5 h-3.5 shrink-0" />
            <span>{getPresetConfig(soundPreset).shortLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleRightDrawer}
            aria-label="Queue and Now Playing"
            aria-pressed={isRightDrawerOpen}
            title="Queue"
            className={`relative w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              isRightDrawerOpen
                ? 'text-[#48D990] bg-[#48D990]/[0.1]'
                : 'text-[#8E9BA1] hover:text-[#F4F6F7] hover:bg-white/[0.06]'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleLyrics}
            aria-label="Lyrics"
            aria-pressed={isLyricsOpen}
            title="Lyrics"
            className={`relative w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
              isLyricsOpen
                ? 'text-[#48D990] bg-[#48D990]/[0.1]'
                : 'text-[#8E9BA1] hover:text-[#F4F6F7] hover:bg-white/[0.06]'
            }`}
          >
            <Mic2 className="w-4 h-4" />
          </button>

          <div
            className="flex items-center gap-1.5 w-28 pl-0.5"
            onMouseEnter={() => setIsHoveringVolume(true)}
            onMouseLeave={() => setIsHoveringVolume(false)}
          >
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#8E9BA1] hover:text-[#F4F6F7] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : volume < 0.5 ? (
                <Volume1 className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            <div className="relative flex-1 flex items-center h-4 cursor-pointer">
              <div className="w-full h-[4px] bg-white/[0.12] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-colors duration-150 ${
                    isHoveringVolume ? 'bg-[#48D990]' : 'bg-[#E9EEF0]'
                  }`}
                  style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                />
              </div>
              <div
                className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow transition-opacity duration-150 pointer-events-none ${
                  isHoveringVolume ? 'opacity-100' : 'opacity-0'
                }`}
                style={{ left: `clamp(0px, calc(${(isMuted ? 0 : volume) * 100}% - 6px), calc(100% - 12px))` }}
              />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={handleVolumeInput}
                aria-label="Volume"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenFullPlayer}
            aria-label="Expand full player"
            title="Expand player"
            className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#8E9BA1] hover:text-[#F4F6F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </>
  );
};
