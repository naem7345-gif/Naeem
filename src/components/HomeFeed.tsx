import React, { useEffect, useMemo, useRef } from 'react';
import {
  Play,
  Pause,
  Heart,
  RefreshCw,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Mic,
  HardDriveDownload,
} from 'lucide-react';
import { Track, Artist, Album, Playlist, ViewState } from '../types/spotify';
import { CoverArt } from './CoverArt';
import { FeaturedTrack } from './FeaturedTrack';
import { EqualizerBars } from './EqualizerBars';
import { formatTime } from '../utils/audioUtils';
import { prefetchTrackOnIntent } from '../services/musicApi';

interface HomeFeedProps {
  tracks: Track[];
  freshTracks: Track[];
  recentlyPlayedTracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
  likedPlaylist: Playlist;
  podcastEpisodes: Track[];
  podcastShows: Artist[];
  podcastPlaylists: Playlist[];
  isLoading: boolean;
  isPodcastsLoading: boolean;
  error: string | null;
  podcastsError: string | null;
  onRetry: () => void;
  onRetryPodcasts: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  isTrackLiked: (trackId: string) => boolean;
  onToggleTrackLike: (trackId: string) => void;
  isTrackDownloaded?: (trackId: string) => boolean;
  getDownloadProgress?: (trackId: string) => number | undefined;
  onDownloadTrack?: (track: Track) => void;
  downloadedCount?: number;
  onPlayTrack: (track: Track, collection?: Track[]) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onPlayAlbum: (album: Album) => void;
  onPlayArtist: (artist: Artist) => void;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
  viewFilterTab?: 'all' | 'music' | 'podcasts' | 'albums';
  isOfflineMode?: boolean;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  onScrollPrev?: () => void;
  onScrollNext?: () => void;
}

const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  actionLabel,
  onAction,
  onScrollPrev,
  onScrollNext,
}) => (
  <div className="flex items-end justify-between gap-4 mb-3.5">
    <div className="min-w-0">
      <h2 className="font-display text-[19px] sm:text-[22px] font-semibold tracking-[-0.015em] text-[#F4F6F7] truncate">
        {title}
      </h2>
      {subtitle && (
        <p className="text-[12.5px] text-[#727E84] mt-0.5 leading-snug">{subtitle}</p>
      )}
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {onScrollPrev && onScrollNext && (
        <div className="hidden md:flex items-center gap-1 mr-1">
          <button
            type="button"
            onClick={onScrollPrev}
            aria-label={`Scroll ${title} left`}
            className="w-7 h-7 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-[#A6B0B5] hover:text-[#F4F6F7] flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onScrollNext}
            aria-label={`Scroll ${title} right`}
            className="w-7 h-7 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-[#A6B0B5] hover:text-[#F4F6F7] flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#8E9BA1] hover:text-[#F4F6F7] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{actionLabel}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  </div>
);

interface CarouselSectionProps {
  ariaLabel: string;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

const CarouselSection: React.FC<CarouselSectionProps> = ({
  ariaLabel,
  title,
  subtitle,
  actionLabel,
  onAction,
  children,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(360, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section aria-label={ariaLabel}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        actionLabel={actionLabel}
        onAction={onAction}
        onScrollPrev={() => scrollByAmount(-1)}
        onScrollNext={() => scrollByAmount(1)}
      />
      <div
        ref={scrollerRef}
        className="flex items-stretch gap-3 sm:gap-3.5 overflow-x-auto pb-2 -mx-2 px-2 no-scrollbar scroll-smooth"
      >
        {children}
      </div>
    </section>
  );
};

interface QuickItem {
  id: string;
  title: string;
  meta: string;
  type: 'playlist' | 'album' | 'artist';
  coverUrl?: string;
  fallbackCoverUrl?: string;
  isLikedSongs?: boolean;
  data: Playlist | Album | Artist;
}

export const HomeFeed: React.FC<HomeFeedProps> = ({
  tracks,
  freshTracks,
  recentlyPlayedTracks,
  artists,
  albums,
  playlists,
  likedPlaylist,
  podcastEpisodes,
  podcastShows,
  podcastPlaylists,
  isLoading,
  isPodcastsLoading,
  error,
  podcastsError,
  onRetry,
  onRetryPodcasts,
  currentTrack,
  isPlaying,
  isTrackLiked,
  onToggleTrackLike,
  isTrackDownloaded,
  getDownloadProgress,
  onDownloadTrack,
  downloadedCount = 0,
  onPlayTrack,
  onPlayPlaylist,
  onPlayAlbum,
  onPlayArtist,
  setViewState,
  viewFilterTab,
  isOfflineMode = false,
}) => {
  const [activeFilter, setActiveFilter] = React.useState<'all' | 'music' | 'podcasts' | 'albums'>(
    viewFilterTab || 'all'
  );

  useEffect(() => {
    if (viewFilterTab) {
      setActiveFilter(viewFilterTab);
    }
  }, [viewFilterTab]);

  const handleSelectFilter = (tab: 'all' | 'music' | 'podcasts' | 'albums') => {
    setActiveFilter(tab);
    setViewState((prev) => ({ ...prev, filterTab: tab }));
  };

  const handleIntentPrefetch = (track: Track, immediate = false) => {
    if (!isOfflineMode) {
      prefetchTrackOnIntent(track, immediate);
    }
  };

  const spotlightTrack = currentTrack || tracks[0] || null;
  const isSpotlightPlaying = Boolean(
    spotlightTrack && isPlaying && currentTrack?.id === spotlightTrack.id
  );

  const heroUpNextTracks = useMemo(() => {
    const pool = [...tracks, ...freshTracks];
    const seen = new Set<string>(spotlightTrack ? [spotlightTrack.id] : []);
    const result: Track[] = [];
    for (const item of pool) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        result.push(item);
        if (result.length >= 3) break;
      }
    }
    return result;
  }, [tracks, freshTracks, spotlightTrack]);

  const quickItems: QuickItem[] = useMemo(
    () =>
      [
        {
          id: likedPlaylist.id,
          title: 'Liked Songs',
          meta: `Playlist · ${likedPlaylist.tracks.length} songs`,
          type: 'playlist' as const,
          isLikedSongs: true,
          data: likedPlaylist,
        },
        ...playlists.slice(0, 3).map((pl) => ({
          id: pl.id,
          title: pl.title,
          meta: pl.followers ? `Playlist · ${pl.followers}` : `Playlist · ${pl.owner}`,
          type: 'playlist' as const,
          coverUrl: pl.coverUrl,
          fallbackCoverUrl: pl.fallbackCoverUrl,
          data: pl,
        })),
        ...albums.slice(0, 1).map((alb) => ({
          id: alb.id,
          title: alb.title,
          meta: `Album · ${alb.tracks.length > 0 ? `${alb.tracks.length} songs` : alb.artist}`,
          type: 'album' as const,
          coverUrl: alb.coverUrl,
          fallbackCoverUrl: alb.fallbackCoverUrl,
          data: alb,
        })),
        ...artists.slice(0, 1).map((art) => ({
          id: art.id,
          title: art.name,
          meta: 'Artist',
          type: 'artist' as const,
          coverUrl: art.avatarUrl,
          fallbackCoverUrl: art.fallbackAvatarUrl,
          data: art,
        })),
      ].slice(0, 6),
    [likedPlaylist, playlists, albums, artists]
  );

  const filterTabs: Array<{ id: 'all' | 'music' | 'podcasts' | 'albums'; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'music', label: 'Music' },
    { id: 'podcasts', label: 'Podcasts' },
    { id: 'albums', label: 'Albums' },
  ];

  const showRecentlyPlayedRow = recentlyPlayedTracks.length > 0;
  const greeting = useMemo(() => getTimeGreeting(), []);

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden bg-transparent no-scrollbar">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-4 sm:py-6 space-y-6 sm:space-y-8">
        {/* Top Greeting & Segmented Filter Control */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-[-0.02em] text-[#F4F6F7] leading-tight">
            {isOfflineMode ? 'Offline Listening' : greeting}
          </h1>

          <div
            role="tablist"
            aria-label="Catalog filter"
            className="inline-flex items-center p-1 rounded-[12px] bg-[#12181C]/90 border border-white/[0.07] self-start sm:self-auto overflow-x-auto max-w-full no-scrollbar shrink-0"
          >
            {filterTabs.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectFilter(tab.id)}
                  className={`px-3.5 py-1.5 rounded-[8px] text-[12.5px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#F4F6F7] text-[#090C0E] font-semibold shadow-sm'
                      : 'text-[#8E9BA1] hover:text-[#F4F6F7]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Catalog Error / Empty Offline Banner */}
        {(error || isOfflineMode) && tracks.length === 0 && (
          <div className="studio-card rounded-[16px] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#F4F6F7]">
                {isOfflineMode ? 'Offline Player ready' : 'Unable to load music catalog'}
              </h2>
              <p className="text-[13px] text-[#727E84] mt-0.5">
                {isOfflineMode
                  ? 'Open Offline Studio to import local MP3/WAV files or play your saved downloads.'
                  : error}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setViewState({ type: 'downloads' })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] text-xs font-semibold transition-colors cursor-pointer"
              >
                <HardDriveDownload className="w-3.5 h-3.5" />
                <span>
                  Open Offline Studio{downloadedCount > 0 ? ` (${downloadedCount})` : ''}
                </span>
              </button>
              {!isOfflineMode && (
                <button
                  onClick={onRetry}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[#F4F6F7] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Hero Featured Track */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && (
          <>
            {isLoading && !spotlightTrack ? (
              <div className="h-[244px] rounded-[20px] bg-[#12181C] border border-white/[0.06] p-6 flex items-center gap-7">
                <div className="w-44 h-44 lg:w-52 lg:h-52 rounded-[14px] shimmer-surface shrink-0" />
                <div className="flex-1 space-y-3">
                  <div className="h-4 w-28 shimmer-surface rounded" />
                  <div className="h-9 w-2/3 shimmer-surface rounded-lg" />
                  <div className="h-4 w-1/3 shimmer-surface rounded" />
                  <div className="flex gap-3 pt-2">
                    <div className="h-10 w-28 shimmer-surface rounded-full" />
                    <div className="h-10 w-28 shimmer-surface rounded-full" />
                  </div>
                </div>
              </div>
            ) : (
              spotlightTrack && (
                <FeaturedTrack
                  track={spotlightTrack}
                  isPlaying={isSpotlightPlaying}
                  isSaved={isTrackLiked(spotlightTrack.id)}
                  isDownloaded={isTrackDownloaded ? isTrackDownloaded(spotlightTrack.id) : false}
                  downloadProgress={
                    getDownloadProgress ? getDownloadProgress(spotlightTrack.id) : undefined
                  }
                  upNextTracks={heroUpNextTracks}
                  currentTrackId={currentTrack?.id}
                  onPlay={() => onPlayTrack(spotlightTrack)}
                  onPlayUpNextTrack={(nextItem) => onPlayTrack(nextItem, tracks)}
                  onToggleSave={() => onToggleTrackLike(spotlightTrack.id)}
                  onDownload={
                    onDownloadTrack ? () => onDownloadTrack(spotlightTrack) : undefined
                  }
                  onOpenDownloads={() => setViewState({ type: 'downloads' })}
                  onArtistClick={
                    spotlightTrack.artistId
                      ? () => setViewState({ type: 'artist', id: spotlightTrack.artistId })
                      : undefined
                  }
                  isOfflineMode={isOfflineMode}
                />
              )
            )}
          </>
        )}

        {/* Curated Picks Grid (3x2 sleek studio tiles) */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && (
          <section aria-label="Featured collections">
            <SectionHeader
              title="Curated picks"
              subtitle="Playlists, albums, and artists from the live catalog"
              actionLabel="See all"
              onAction={() => setViewState({ type: 'library' })}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
              {isLoading && quickItems.length <= 1
                ? Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-[78px] rounded-[13px] bg-[#12181C] border border-white/[0.06] p-2 flex items-center gap-3.5"
                    >
                      <div className="w-[62px] h-[62px] rounded-[9px] shimmer-surface shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 w-2/3 shimmer-surface rounded" />
                        <div className="h-3 w-1/2 shimmer-surface rounded" />
                      </div>
                    </div>
                  ))
                : quickItems.map((item) => {
                    const isItemPlaying =
                      isPlaying &&
                      ((item.type === 'playlist' &&
                        (item.data as Playlist).tracks.some((t) => t.id === currentTrack?.id)) ||
                        (item.type === 'album' &&
                          (item.data as Album).tracks.some((t) => t.id === currentTrack?.id)) ||
                        (item.type === 'artist' && currentTrack?.artistId === item.id));

                    const openItem = () => {
                      if (item.type === 'playlist') {
                        setViewState({ type: 'playlist', id: item.id });
                      } else if (item.type === 'album') {
                        setViewState({ type: 'album', id: item.id });
                      } else {
                        setViewState({ type: 'artist', id: item.id });
                      }
                    };

                    const playItem = (e: React.MouseEvent) => {
                      e.stopPropagation();
                      if (item.type === 'playlist') onPlayPlaylist(item.data as Playlist);
                      else if (item.type === 'album') onPlayAlbum(item.data as Album);
                      else onPlayArtist(item.data as Artist);
                    };

                    return (
                      <div
                        key={`${item.type}-${item.id}`}
                        className={`group relative h-[78px] rounded-[13px] studio-card flex items-center pr-3.5 ${
                          isItemPlaying ? '!border-[#48D990]/40 !bg-[#48D990]/[0.06]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          data-row-btn
                          onClick={openItem}
                          className="flex-1 min-w-0 h-full p-2 flex items-center gap-3.5 text-left cursor-pointer"
                        >
                          <div
                            className={`w-[62px] h-[62px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0 ${
                              item.type === 'artist' ? 'rounded-full' : 'rounded-[9px]'
                            }`}
                          >
                            {item.isLikedSongs ? (
                              <div className="w-full h-full bg-gradient-to-br from-[#23433A] via-[#1B2F2C] to-[#131C1E] flex items-center justify-center">
                                <Heart className="w-5.5 h-5.5 text-[#48D990] fill-[#48D990]" />
                              </div>
                            ) : (
                              <CoverArt
                                src={item.coverUrl}
                                fallbackSrc={item.fallbackCoverUrl}
                                alt={item.title}
                                className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 pr-2">
                            <p
                              className={`text-[14px] font-semibold truncate ${
                                isItemPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                              {item.meta}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={playItem}
                          aria-label={`${isItemPlaying ? 'Pause' : 'Play'} ${item.title}`}
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer ${
                            isItemPlaying
                              ? 'bg-[#48D990] text-[#090C0E] shadow-[0_6px_18px_rgba(72,217,144,0.3)] opacity-100 scale-100'
                              : 'bg-white/[0.07] text-[#F4F6F7] sm:bg-[#48D990] sm:hover:bg-[#65E4A4] sm:text-[#090C0E] sm:shadow-[0_6px_18px_rgba(0,0,0,0.45)] opacity-100 sm:opacity-0 sm:scale-95 group-hover:opacity-100 group-hover:scale-100 focus-visible:opacity-100 focus-visible:scale-100'
                          }`}
                        >
                          {isItemPlaying ? (
                            <Pause className="w-4 h-4 fill-current stroke-none" />
                          ) : (
                            <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                          )}
                        </button>
                      </div>
                    );
                  })}
            </div>
          </section>
        )}

        {/* Recently Played Row */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && showRecentlyPlayedRow && (
          <CarouselSection
            ariaLabel="Recently played"
            title="Recently played"
            actionLabel="See all"
            onAction={() => setViewState({ type: 'library' })}
          >
            {recentlyPlayedTracks.slice(0, 12).map((track) => {
              const isThisPlaying = isPlaying && currentTrack?.id === track.id;
              return (
                <div
                  key={`recent-track-${track.id}`}
                  onMouseEnter={() => handleIntentPrefetch(track)}
                  onPointerDown={() => handleIntentPrefetch(track, true)}
                  className="group relative w-[164px] sm:w-[180px] shrink-0 flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                >
                  <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, recentlyPlayedTracks)}
                      aria-label={`Play ${track.title}`}
                      className="w-full h-full block cursor-pointer"
                    >
                      <CoverArt
                        src={track.coverUrl}
                        fallbackSrc={track.fallbackCoverUrl}
                        alt={track.title}
                        className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayTrack(track, recentlyPlayedTracks);
                      }}
                      aria-label={`${isThisPlaying ? 'Pause' : 'Play'} ${track.title}`}
                      className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                        isThisPlaying
                          ? 'opacity-100 translate-y-0'
                          : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 focus-visible:translate-y-0'
                      }`}
                    >
                      {isThisPlaying ? (
                        <Pause className="w-4 h-4 fill-current stroke-none" />
                      ) : (
                        <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, recentlyPlayedTracks)}
                    className="text-left min-w-0 cursor-pointer"
                  >
                    <p
                      className={`text-[13.5px] font-semibold truncate flex items-center gap-1.5 ${
                        isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                      }`}
                    >
                      {isThisPlaying && <EqualizerBars className="h-2.5 shrink-0" />}
                      <span className="truncate">{track.title}</span>
                    </p>
                    <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                      {track.artist}
                    </p>
                  </button>
                </div>
              );
            })}
          </CarouselSection>
        )}

        {/* Popular Right Now Single Songs Row */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && (
          <CarouselSection
            ariaLabel="Popular right now"
            title="Popular right now"
            actionLabel="See all"
            onAction={() => setViewState({ type: 'search', searchQuery: 'bollywood hits' })}
          >
            {isLoading && tracks.length === 0
              ? Array.from({ length: 7 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="w-[164px] sm:w-[180px] shrink-0 p-2.5 space-y-2.5"
                  >
                    <div className="aspect-square w-full rounded-[10px] shimmer-surface" />
                    <div className="h-4 w-3/4 shimmer-surface rounded" />
                    <div className="h-3 w-1/2 shimmer-surface rounded" />
                  </div>
                ))
              : tracks.slice(0, 12).map((track) => {
                  const isThisPlaying = isPlaying && currentTrack?.id === track.id;
                  return (
                    <div
                      key={`row-track-${track.id}`}
                      onMouseEnter={() => handleIntentPrefetch(track)}
                      onPointerDown={() => handleIntentPrefetch(track, true)}
                      className="group relative w-[164px] sm:w-[180px] shrink-0 flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                    >
                      <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(track, tracks)}
                          aria-label={`Play ${track.title}`}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={track.coverUrl}
                            fallbackSrc={track.fallbackCoverUrl}
                            alt={track.title}
                            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                          />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayTrack(track, tracks);
                          }}
                          aria-label={`${isThisPlaying ? 'Pause' : 'Play'} ${track.title}`}
                          className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                            isThisPlaying
                              ? 'opacity-100 translate-y-0'
                              : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 focus-visible:translate-y-0'
                          }`}
                        >
                          {isThisPlaying ? (
                            <Pause className="w-4 h-4 fill-current stroke-none" />
                          ) : (
                            <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, tracks)}
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <p
                          className={`text-[13.5px] font-semibold truncate flex items-center gap-1.5 ${
                            isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                          }`}
                        >
                          {isThisPlaying && <EqualizerBars className="h-2.5 shrink-0" />}
                          <span className="truncate">{track.title}</span>
                        </p>
                        <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                          {track.artist}
                        </p>
                      </button>
                    </div>
                  );
                })}
          </CarouselSection>
        )}

        {/* Popular Artists Horizontal Row */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && (isLoading || artists.length > 0) && (
          <CarouselSection
            ariaLabel="Popular artists"
            title="Popular artists"
            actionLabel="See all"
            onAction={() => setViewState({ type: 'search', searchQuery: 'indian singers' })}
          >
            {isLoading && artists.length === 0
              ? Array.from({ length: 7 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="w-[164px] sm:w-[180px] shrink-0 p-2.5 space-y-2.5"
                  >
                    <div className="aspect-square w-full rounded-full shimmer-surface" />
                    <div className="h-4 w-2/3 shimmer-surface rounded" />
                    <div className="h-3 w-1/3 shimmer-surface rounded" />
                  </div>
                ))
              : artists.slice(0, 12).map((artist) => {
                  const isArtistPlaying = isPlaying && currentTrack?.artistId === artist.id;
                  return (
                    <div
                      key={artist.id}
                      className="group relative w-[164px] sm:w-[180px] shrink-0 flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                    >
                      <div className="relative aspect-square w-full rounded-full overflow-hidden bg-[#161D21] ring-1 ring-white/[0.1] shadow-[0_10px_26px_rgba(0,0,0,0.4)] mb-2.5">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'artist', id: artist.id })}
                          aria-label={`Open ${artist.name}`}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={artist.avatarUrl}
                            fallbackSrc={artist.fallbackAvatarUrl}
                            alt={artist.name}
                            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.05]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayArtist(artist);
                          }}
                          aria-label={`Play ${artist.name}`}
                          className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                            isArtistPlaying
                              ? 'opacity-100 translate-y-0'
                              : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 focus-visible:translate-y-0'
                          }`}
                        >
                          {isArtistPlaying ? (
                            <Pause className="w-4 h-4 fill-current stroke-none" />
                          ) : (
                            <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setViewState({ type: 'artist', id: artist.id })}
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">
                          {artist.name}
                        </p>
                        <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">Artist</p>
                      </button>
                    </div>
                  );
                })}
          </CarouselSection>
        )}

        {/* Popular Albums & Singles */}
        {activeFilter !== 'podcasts' && (isLoading || albums.length > 0) && (
          activeFilter === 'albums' ? (
            <section aria-label="Popular albums and singles">
              <SectionHeader title="Popular albums and singles" />
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                {isLoading && albums.length === 0
                  ? Array.from({ length: 12 }).map((_, idx) => (
                      <div key={idx} className="p-2.5 space-y-2.5">
                        <div className="aspect-square w-full rounded-[10px] shimmer-surface" />
                        <div className="h-4 w-3/4 shimmer-surface rounded" />
                        <div className="h-3 w-1/2 shimmer-surface rounded" />
                      </div>
                    ))
                  : albums.slice(0, 24).map((album) => {
                      const isAlbumPlaying =
                        isPlaying &&
                        (album.tracks.some((t) => t.id === currentTrack?.id) ||
                          currentTrack?.albumId === album.id);
                      return (
                        <div
                          key={album.id}
                          className="group relative flex flex-col w-full p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                        >
                          <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                            <button
                              type="button"
                              onClick={() => setViewState({ type: 'album', id: album.id })}
                              aria-label={`Open ${album.title}`}
                              className="w-full h-full block cursor-pointer"
                            >
                              <CoverArt
                                src={album.coverUrl}
                                fallbackSrc={album.fallbackCoverUrl}
                                alt={album.title}
                                className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPlayAlbum(album);
                              }}
                              aria-label={`Play ${album.title}`}
                              className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                                isAlbumPlaying
                                  ? 'opacity-100 translate-y-0'
                                  : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0'
                              }`}
                            >
                              {isAlbumPlaying ? (
                                <Pause className="w-4 h-4 fill-current stroke-none" />
                              ) : (
                                <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                              )}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => setViewState({ type: 'album', id: album.id })}
                            className="text-left min-w-0 cursor-pointer"
                          >
                            <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">
                              {album.title}
                            </p>
                            <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                              {album.artist}
                            </p>
                          </button>
                        </div>
                      );
                    })}
              </div>
            </section>
          ) : (
            <CarouselSection
              ariaLabel="Popular albums and singles"
              title="Popular albums and singles"
              actionLabel="See all"
              onAction={() => handleSelectFilter('albums')}
            >
              {isLoading && albums.length === 0
                ? Array.from({ length: 7 }).map((_, idx) => (
                    <div key={idx} className="w-[164px] sm:w-[180px] shrink-0 p-2.5 space-y-2.5">
                      <div className="aspect-square w-full rounded-[10px] shimmer-surface" />
                      <div className="h-4 w-3/4 shimmer-surface rounded" />
                      <div className="h-3 w-1/2 shimmer-surface rounded" />
                    </div>
                  ))
                : albums.slice(0, 12).map((album) => {
                    const isAlbumPlaying =
                      isPlaying &&
                      (album.tracks.some((t) => t.id === currentTrack?.id) ||
                        currentTrack?.albumId === album.id);
                    return (
                      <div
                        key={album.id}
                        className="group relative flex flex-col w-[164px] sm:w-[180px] shrink-0 p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                      >
                        <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                          <button
                            type="button"
                            onClick={() => setViewState({ type: 'album', id: album.id })}
                            aria-label={`Open ${album.title}`}
                            className="w-full h-full block cursor-pointer"
                          >
                            <CoverArt
                              src={album.coverUrl}
                              fallbackSrc={album.fallbackCoverUrl}
                              alt={album.title}
                              className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayAlbum(album);
                            }}
                            aria-label={`Play ${album.title}`}
                            className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                              isAlbumPlaying
                                ? 'opacity-100 translate-y-0'
                                : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0'
                            }`}
                          >
                            {isAlbumPlaying ? (
                              <Pause className="w-4 h-4 fill-current stroke-none" />
                            ) : (
                              <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'album', id: album.id })}
                          className="text-left min-w-0 cursor-pointer"
                        >
                          <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">
                            {album.title}
                          </p>
                          <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                            {album.artist}
                          </p>
                        </button>
                      </div>
                    );
                  })}
            </CarouselSection>
          )
        )}

        {/* Desi Vibes & Fresh Releases */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && freshTracks.length > 0 && (
          <CarouselSection
            ariaLabel="Desi Vibes and Lo-Fi"
            title="Desi Vibes, 90s Gold & Lo-Fi"
            actionLabel="See all"
            onAction={() => setViewState({ type: 'search', searchQuery: '90s hindi hits' })}
          >
            {freshTracks.slice(0, 12).map((track) => {
              const isThisPlaying = isPlaying && currentTrack?.id === track.id;
              return (
                <div
                  key={`fresh-${track.id}`}
                  onMouseEnter={() => handleIntentPrefetch(track)}
                  onPointerDown={() => handleIntentPrefetch(track, true)}
                  className="group relative w-[164px] sm:w-[180px] shrink-0 flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                >
                  <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, freshTracks)}
                      aria-label={`Play ${track.title}`}
                      className="w-full h-full block cursor-pointer"
                    >
                      <CoverArt
                        src={track.coverUrl}
                        fallbackSrc={track.fallbackCoverUrl}
                        alt={track.title}
                        className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayTrack(track, freshTracks);
                      }}
                      aria-label={`Play ${track.title}`}
                      className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                        isThisPlaying
                          ? 'opacity-100 translate-y-0'
                          : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0'
                      }`}
                    >
                      {isThisPlaying ? (
                        <Pause className="w-4 h-4 fill-current stroke-none" />
                      ) : (
                        <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, freshTracks)}
                    className="text-left min-w-0 cursor-pointer"
                  >
                    <p
                      className={`text-[13.5px] font-semibold truncate flex items-center gap-1.5 ${
                        isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                      }`}
                    >
                      {isThisPlaying && <EqualizerBars className="h-2.5 shrink-0" />}
                      <span className="truncate">{track.title}</span>
                    </p>
                    <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">{track.artist}</p>
                  </button>
                </div>
              );
            })}
          </CarouselSection>
        )}

        {/* Featured Charts & Playlists */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && playlists.length > 0 && (
          <CarouselSection
            ariaLabel="Featured charts and playlists"
            title="Featured charts & playlists"
            actionLabel="See all"
            onAction={() => setViewState({ type: 'library' })}
          >
            {playlists.slice(0, 12).map((playlist) => {
              const isPlPlaying =
                isPlaying && playlist.tracks.some((t) => t.id === currentTrack?.id);

              return (
                <div
                  key={playlist.id}
                  className="group relative w-[164px] sm:w-[180px] shrink-0 flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                >
                  <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                    <button
                      type="button"
                      onClick={() => setViewState({ type: 'playlist', id: playlist.id })}
                      aria-label={`Open ${playlist.title}`}
                      className="w-full h-full block cursor-pointer"
                    >
                      <CoverArt
                        src={playlist.coverUrl}
                        fallbackSrc={playlist.fallbackCoverUrl}
                        alt={playlist.title}
                        className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayPlaylist(playlist);
                      }}
                      aria-label={`Play ${playlist.title}`}
                      className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                        isPlPlaying
                          ? 'opacity-100 translate-y-0'
                          : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0'
                      }`}
                    >
                      {isPlPlaying ? (
                        <Pause className="w-4 h-4 fill-current stroke-none" />
                      ) : (
                        <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setViewState({ type: 'playlist', id: playlist.id })}
                    className="text-left min-w-0 cursor-pointer"
                  >
                    <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">
                      {playlist.title}
                    </p>
                    <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                      {playlist.owner}
                    </p>
                  </button>
                </div>
              );
            })}
          </CarouselSection>
        )}

        {/* Podcasts Section */}
        {(activeFilter === 'podcasts' || (activeFilter === 'all' && podcastEpisodes.length > 0)) && (
          <div className="space-y-7">
            {podcastsError && podcastEpisodes.length === 0 && podcastShows.length === 0 && (
              <div className="studio-card rounded-[14px] p-5 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[#F4F6F7]">Unable to load podcasts</h2>
                  <p className="text-[13px] text-[#727E84] mt-0.5">{podcastsError}</p>
                </div>
                <button
                  onClick={onRetryPodcasts}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {activeFilter === 'podcasts' ? (
              <section aria-label="Podcast episodes">
                <SectionHeader title="Podcast episodes & audio shows" />
                <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
                  {isPodcastsLoading && podcastEpisodes.length === 0
                    ? Array.from({ length: 6 }).map((_, idx) => (
                        <div
                          key={idx}
                          className="h-[78px] rounded-[13px] bg-[#12181C] border border-white/[0.06] p-2 flex items-center gap-3.5"
                        >
                          <div className="w-[62px] h-[62px] rounded-[9px] shimmer-surface shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-4 w-3/4 shimmer-surface rounded" />
                            <div className="h-3 w-1/2 shimmer-surface rounded" />
                          </div>
                        </div>
                      ))
                    : podcastEpisodes.map((episode) => {
                        const isThisPlaying = isPlaying && currentTrack?.id === episode.id;
                        return (
                          <div
                            key={episode.id}
                            onMouseEnter={() => handleIntentPrefetch(episode)}
                            onPointerDown={() => handleIntentPrefetch(episode, true)}
                            className={`group h-[78px] rounded-[13px] studio-card flex items-center pr-3.5 ${
                              isThisPlaying ? '!border-[#48D990]/40 !bg-[#48D990]/[0.06]' : ''
                            }`}
                          >
                            <button
                              type="button"
                              data-row-btn
                              onClick={() => onPlayTrack(episode, podcastEpisodes)}
                              className="flex-1 min-w-0 h-full p-2 flex items-center gap-3.5 text-left cursor-pointer"
                            >
                              <div className="w-[62px] h-[62px] rounded-[9px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0">
                                <CoverArt
                                  src={episode.coverUrl}
                                  fallbackSrc={episode.fallbackCoverUrl}
                                  alt={episode.title}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="min-w-0 flex-1 pr-2">
                                <p
                                  className={`text-[14px] font-semibold truncate ${
                                    isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                                  }`}
                                >
                                  {episode.title}
                                </p>
                                <p className="text-[12px] text-[#7D8A90] truncate mt-0.5 font-mono-tabular">
                                  {episode.artist} · {formatTime(episode.duration)}
                                </p>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => onPlayTrack(episode, podcastEpisodes)}
                              aria-label={`Play ${episode.title}`}
                              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                                isThisPlaying
                                  ? 'bg-[#48D990] text-[#090C0E] opacity-100'
                                  : 'bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] opacity-0 group-hover:opacity-100'
                              }`}
                            >
                              {isThisPlaying ? (
                                <Pause className="w-4 h-4 fill-current stroke-none" />
                              ) : (
                                <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                              )}
                            </button>
                          </div>
                        );
                      })}
                </div>
              </section>
            ) : (
              <CarouselSection
                ariaLabel="Podcast episodes"
                title="Podcast episodes & audio shows"
                actionLabel="See all"
                onAction={() => handleSelectFilter('podcasts')}
              >
                {podcastEpisodes.slice(0, 10).map((episode) => {
                  const isThisPlaying = isPlaying && currentTrack?.id === episode.id;
                  return (
                    <div
                      key={`home-pod-${episode.id}`}
                      onMouseEnter={() => handleIntentPrefetch(episode)}
                      onPointerDown={() => handleIntentPrefetch(episode, true)}
                      className="group relative w-[164px] sm:w-[180px] shrink-0 flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors duration-150"
                    >
                      <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(episode, podcastEpisodes)}
                          aria-label={`Play ${episode.title}`}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={episode.coverUrl}
                            fallbackSrc={episode.fallbackCoverUrl}
                            alt={episode.title}
                            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayTrack(episode, podcastEpisodes);
                          }}
                          aria-label={`Play ${episode.title}`}
                          className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_20px_rgba(0,0,0,0.5)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                            isThisPlaying
                              ? 'opacity-100 translate-y-0'
                              : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0'
                          }`}
                        >
                          {isThisPlaying ? (
                            <Pause className="w-4 h-4 fill-current stroke-none" />
                          ) : (
                            <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                          )}
                        </button>
                      </div>
                      <p
                        className={`text-[13.5px] font-semibold truncate ${
                          isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                        }`}
                      >
                        {episode.title}
                      </p>
                      <p className="text-[12px] text-[#7D8A90] truncate mt-0.5 inline-flex items-center gap-1">
                        <Mic className="w-3 h-3 shrink-0" />
                        <span className="truncate">{episode.artist}</span>
                      </p>
                    </div>
                  );
                })}
              </CarouselSection>
            )}

            {activeFilter === 'podcasts' && podcastShows.length > 0 && (
              <section aria-label="Podcast shows">
                <SectionHeader title="Podcast shows & hosts" />
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                  {podcastShows.map((show) => (
                    <div
                      key={show.id}
                      className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                    >
                      <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] mb-2.5">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'artist', id: show.id })}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={show.avatarUrl}
                            fallbackSrc={show.fallbackAvatarUrl}
                            alt={show.name}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayArtist(show)}
                          aria-label={`Play ${show.name}`}
                          className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">{show.name}</p>
                      <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">Podcast Show</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {activeFilter === 'podcasts' && podcastPlaylists.length > 0 && (
              <section aria-label="Podcast series">
                <SectionHeader title="Curated podcast series" />
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                  {podcastPlaylists.map((playlist) => (
                    <div
                      key={playlist.id}
                      className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                    >
                      <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] mb-2.5">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'playlist', id: playlist.id })}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={playlist.coverUrl}
                            fallbackSrc={playlist.fallbackCoverUrl}
                            alt={playlist.title}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayPlaylist(playlist)}
                          aria-label={`Play ${playlist.title}`}
                          className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">
                        {playlist.title}
                      </p>
                      <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                        Series · {playlist.owner}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
