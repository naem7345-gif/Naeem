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
} from 'lucide-react';
import { Track, ViewState } from '../types/spotify';
import { formatTime, calculateProgressPercentage } from '../utils/audioUtils';
import { SoundPresetId, getPresetConfig } from '../services/audioEnhancer';
import { CoverArt } from './CoverArt';

interface PlayerControlsProps {
  currentTrack: Track | null;
  isPlaying: boolean;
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
      {/* Mobile Mini-Player + Bottom Nav (< md) */}
      <div className="md:hidden flex flex-col shrink-0 bg-[#0F1518] border-t border-white/[0.08] select-none z-20">
        {currentTrack ? (
          <div className="px-3 pt-2 pb-1.5">
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onOpenFullPlayer}
                aria-label={`Open full player for ${currentTrack.title}`}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="w-10 h-10 rounded-[8px] overflow-hidden bg-[#181E21] shrink-0">
                  <CoverArt
                    src={currentTrack.coverUrl}
                    fallbackSrc={currentTrack.fallbackCoverUrl}
                    alt={currentTrack.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[#F5F6F5] truncate">
                    {currentTrack.title}
                  </p>
                  <p className="text-[11px] text-[#A5ADB0] truncate">
                    {currentTrack.artist}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onToggleLike}
                  aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  className="w-10 h-10 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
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
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-9 h-9 rounded-full bg-[#F5F6F5] text-[#0D1113] flex items-center justify-center cursor-pointer"
                >
                  {isPlaying ? (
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
                  className="w-10 h-10 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
                >
                  <SkipForward className="w-4 h-4 fill-current stroke-none" />
                </button>
              </div>
            </div>

            <div className="w-full h-[2px] bg-white/10 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-[#48D990] rounded-full transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="px-3 py-2.5 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[8px] bg-[#181E21] animate-pulse shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#F5F6F5] truncate">Select a track to play</p>
              <p className="text-[11px] text-[#747F83] truncate">Ready to stream</p>
            </div>
          </div>
        )}

        <nav
          aria-label="Mobile navigation"
          className="grid grid-cols-6 border-t border-white/[0.06] bg-[#101719] px-1 py-1"
        >
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[8px] min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer ${
                  item.active ? 'text-[#48D990]' : 'text-[#747F83] hover:text-[#A5ADB0]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Desktop Persistent Bottom Player (>= md) */}
      <footer
        aria-label="Audio player"
        className="hidden md:flex h-24 px-6 bg-[#0F1518] border-t border-white/[0.08] items-center justify-between gap-4 select-none z-20 shrink-0"
      >
        {/* Left: Current Track */}
        <div className="flex items-center gap-3 w-[26%] min-w-[170px] lg:w-[30%] lg:min-w-[220px]">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={onOpenFullPlayer}
                aria-label="Open full player"
                className="relative group shrink-0 w-14 h-14 rounded-[10px] overflow-hidden bg-[#181E21] cursor-pointer"
              >
                <CoverArt
                  src={currentTrack.coverUrl}
                  fallbackSrc={currentTrack.fallbackCoverUrl}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-0 bg-black/50 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                  <Maximize2 className="w-4 h-4" />
                </span>
              </button>

              <div className="flex flex-col min-w-0 pr-1">
                <button
                  type="button"
                  onClick={onTrackTitleClick}
                  title={currentTrack.title}
                  className="text-left text-[14px] font-semibold text-[#F5F6F5] truncate hover:underline cursor-pointer"
                >
                  {currentTrack.title}
                </button>
                <button
                  type="button"
                  onClick={onArtistClick}
                  title={currentTrack.artist}
                  className="text-left text-[12px] text-[#A5ADB0] truncate hover:text-[#F5F6F5] hover:underline cursor-pointer mt-0.5"
                >
                  {currentTrack.artist}
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleLike}
                aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors cursor-pointer shrink-0"
              >
                <Heart
                  className={`w-4 h-4 ${
                    isLiked ? 'text-[#48D990] fill-[#48D990]' : ''
                  }`}
                />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-[10px] bg-[#181E21] animate-pulse shrink-0" />
              <div>
                <p className="text-sm text-[#F5F6F5] font-medium">Select a song to play</p>
                <p className="text-xs text-[#747F83]">Ready to stream</p>
              </div>
            </div>
          )}
        </div>

        {/* Center: Playback Controls & Timeline */}
        <div className="flex flex-col items-center flex-1 max-w-[580px]">
          <div className="flex items-center gap-4 mb-2">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Toggle shuffle"
              aria-pressed={isShuffle}
              className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                isShuffle ? 'text-[#48D990]' : 'text-[#A5ADB0] hover:text-[#F5F6F5]'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onPrevious}
              aria-label="Previous track"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors duration-150 cursor-pointer"
            >
              <SkipBack className="w-4 h-4 fill-current stroke-none" />
            </button>

            <button
              type="button"
              onClick={onPlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 rounded-full bg-[#F5F6F5] hover:bg-white text-[#0D1113] flex items-center justify-center shadow-sm transition-transform duration-150 hover:scale-[1.04] active:scale-[0.96] cursor-pointer"
            >
              {isPlaying ? (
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
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors duration-150 cursor-pointer"
            >
              <SkipForward className="w-4 h-4 fill-current stroke-none" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer ${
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

          <div
            className="w-full flex items-center gap-2.5 text-[11px] font-medium text-[#747F83]"
            onMouseEnter={() => setIsHoveringScrubber(true)}
            onMouseLeave={() => setIsHoveringScrubber(false)}
          >
            <span className="w-10 text-right tabular-nums">{formatTime(currentTime)}</span>
            <div className="relative flex-1 flex items-center h-4 cursor-pointer">
              <div className="w-full h-1 bg-white/[0.14] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-colors duration-150 ${
                    isHoveringScrubber ? 'bg-[#48D990]' : 'bg-[#F5F6F5]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div
                className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-[#F5F6F5] shadow transition-opacity duration-150 pointer-events-none ${
                  isHoveringScrubber ? 'opacity-100' : 'opacity-0'
                }`}
                style={{ left: `clamp(0px, calc(${progressPct}% - 6px), calc(100% - 12px))` }}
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
            <span className="w-10 text-left tabular-nums">{formatTime(duration)}</span>
          </div>
        </div>

        {/* Right: Secondary Controls (Queue, Lyrics, Audio Preset, Volume, Expand) */}
        <div className="flex items-center gap-1.5 lg:gap-2 w-[26%] min-w-[170px] lg:w-[30%] lg:min-w-[220px] justify-end">
          <button
            type="button"
            onClick={onCycleSoundPreset}
            aria-label={`Sound Enhancer: ${getPresetConfig(soundPreset).label}`}
            title={`Audio preset: ${getPresetConfig(soundPreset).label}`}
            className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${
              soundPreset !== 'flat'
                ? 'bg-[#48D990]/10 border-[#48D990]/30 text-[#48D990]'
                : 'bg-[#181E21] border-white/[0.08] text-[#A5ADB0] hover:text-[#F5F6F5]'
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
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isRightDrawerOpen ? 'text-[#48D990]' : 'text-[#A5ADB0] hover:text-[#F5F6F5]'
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
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isLyricsOpen ? 'text-[#48D990]' : 'text-[#A5ADB0] hover:text-[#F5F6F5]'
            }`}
          >
            <Mic2 className="w-4 h-4" />
          </button>

          <div
            className="flex items-center gap-2 w-28"
            onMouseEnter={() => setIsHoveringVolume(true)}
            onMouseLeave={() => setIsHoveringVolume(false)}
          >
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors cursor-pointer shrink-0"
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
              <div className="w-full h-1 bg-white/[0.14] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-colors duration-150 ${
                    isHoveringVolume ? 'bg-[#48D990]' : 'bg-[#F5F6F5]'
                  }`}
                  style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                />
              </div>
              <div
                className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-[#F5F6F5] shadow transition-opacity duration-150 pointer-events-none ${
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
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </>
  );
};
