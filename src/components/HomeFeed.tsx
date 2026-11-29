import React, { useEffect, useMemo } from 'react';
import {
  Play,
  Pause,
  Heart,
  RefreshCw,
  ArrowRight,
  Mic,
  HardDriveDownload,
} from 'lucide-react';
import { Track, Artist, Album, Playlist, ViewState } from '../types/spotify';
import { CoverArt } from './CoverArt';
import { FeaturedTrack } from './FeaturedTrack';
import { formatTime } from '../utils/audioUtils';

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


interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}

const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  actionLabel,
  onAction,
}) => (
  <div className="flex items-end justify-between gap-4 mb-4">
    <div className="min-w-0">
      <h2 className="text-xl sm:text-[22px] font-semibold tracking-tight text-[#F5F6F5] truncate">
        {title}
      </h2>
      {subtitle && (
        <p className="text-[13px] text-[#747F83] mt-0.5 leading-snug">{subtitle}</p>
      )}
    </div>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="inline-flex items-center gap-1 text-[13px] font-medium text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
      >
        <span>{actionLabel}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    )}
  </div>
);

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

  const spotlightTrack = currentTrack || tracks[0] || null;
  const isSpotlightPlaying = Boolean(
    spotlightTrack && isPlaying && currentTrack?.id === spotlightTrack.id
  );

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

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden bg-[#0D1113] no-scrollbar">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-7 space-y-7 sm:space-y-8">
        {/* Top Filter Tabs */}
        <div className="flex items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Catalog filter"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0"
          >
            {filterTabs.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectFilter(tab.id)}
                  className={`px-4 py-1.5 rounded-full text-[13px] font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 border ${
                    active
                      ? 'bg-[#F5F6F5] text-[#0D1113] border-[#F5F6F5] font-semibold'
                      : 'bg-[#181E21] text-[#A5ADB0] border-white/[0.08] hover:bg-[#20272A] hover:text-[#F5F6F5]'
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
          <div className="bg-[#181E21] border border-white/[0.08] rounded-[14px] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#F5F6F5]">
                {isOfflineMode ? 'Offline Player ready' : 'Unable to load music catalog'}
              </h2>
              <p className="text-[13px] text-[#747F83] mt-0.5">
                {isOfflineMode
                  ? 'Open Offline Studio to import local MP3/WAV files or play your saved downloads.'
                  : error}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setViewState({ type: 'downloads' })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] text-xs font-semibold transition-colors cursor-pointer"
              >
                <HardDriveDownload className="w-3.5 h-3.5" />
                <span>
                  Open Offline Studio{downloadedCount > 0 ? ` (${downloadedCount})` : ''}
                </span>
              </button>
              {!isOfflineMode && (
                <button
                  onClick={onRetry}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#20272A] hover:bg-[#283135] border border-white/[0.1] text-[#F5F6F5] text-xs font-semibold transition-colors cursor-pointer"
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
              <div className="h-[248px] rounded-[18px] bg-[#181E21] border border-white/[0.06] animate-pulse p-6 flex items-center gap-7">
                <div className="w-44 h-44 lg:w-52 lg:h-52 rounded-[14px] bg-[#20272A] shrink-0" />
                <div className="flex-1 space-y-3">
                  <div className="h-5 w-32 bg-[#20272A] rounded-full" />
                  <div className="h-9 w-2/3 bg-[#20272A] rounded-lg" />
                  <div className="h-4 w-1/3 bg-[#20272A] rounded" />
                  <div className="flex gap-3 pt-2">
                    <div className="h-10 w-28 bg-[#20272A] rounded-full" />
                    <div className="h-10 w-28 bg-[#20272A] rounded-full" />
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
                  onPlay={() => onPlayTrack(spotlightTrack)}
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
                />
              )
            )}
          </>
        )}

        {/* Curated Picks Grid (3-column x 2-row compact cards matching reference) */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && (
          <section aria-label="Featured collections">
            <SectionHeader
              title="Curated picks"
              subtitle="Playlists, albums, and artists from the live catalog"
              actionLabel="See all"
              onAction={() => setViewState({ type: 'library' })}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {isLoading && quickItems.length <= 1
                ? Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-[84px] rounded-[12px] bg-[#181E21] border border-white/[0.06] animate-pulse p-2.5 flex items-center gap-3.5"
                    >
                      <div className="w-16 h-16 rounded-[8px] bg-[#20272A] shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 w-2/3 bg-[#20272A] rounded" />
                        <div className="h-3 w-1/2 bg-[#20272A] rounded" />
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
                        className={`group relative h-[84px] rounded-[12px] bg-[#181E21] hover:bg-[#20272A] border transition-colors duration-150 flex items-center pr-3.5 ${
                          isItemPlaying ? 'border-[#48D990]/40' : 'border-white/[0.06]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={openItem}
                          className="flex-1 min-w-0 h-full p-2.5 flex items-center gap-3.5 text-left cursor-pointer"
                        >
                          <div className="w-16 h-16 rounded-[8px] overflow-hidden bg-[#20272A] shrink-0">
                            {item.isLikedSongs ? (
                              <div className="w-full h-full bg-[#243238] flex items-center justify-center">
                                <Heart className="w-6 h-6 text-[#48D990] fill-[#48D990]" />
                              </div>
                            ) : (
                              <CoverArt
                                src={item.coverUrl}
                                fallbackSrc={item.fallbackCoverUrl}
                                alt={item.title}
                                className="w-full h-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 pr-2">
                            <p
                              className={`text-[14px] sm:text-[15px] font-semibold truncate ${
                                isItemPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="text-[12px] text-[#747F83] truncate mt-0.5">
                              {item.meta}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={playItem}
                          aria-label={`${isItemPlaying ? 'Pause' : 'Play'} ${item.title}`}
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer ${
                            isItemPlaying
                              ? 'bg-[#48D990] text-[#0D1113]'
                              : 'bg-[#262E32] text-[#F5F6F5] group-hover:bg-[#48D990] group-hover:text-[#0D1113]'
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

        {/* Recently Played Row (when user has played tracks) */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && showRecentlyPlayedRow && (
          <section aria-label="Recently played">
            <SectionHeader
              title="Recently played"
              actionLabel="See all"
              onAction={() => setViewState({ type: 'library' })}
            />

            <div className="flex items-stretch gap-4 overflow-x-auto pb-2 no-scrollbar">
              {recentlyPlayedTracks.slice(0, 12).map((track) => {
                const isThisPlaying = isPlaying && currentTrack?.id === track.id;
                return (
                  <div
                    key={`recent-track-${track.id}`}
                    className="group relative w-[152px] sm:w-[168px] shrink-0 flex flex-col"
                  >
                    <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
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
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayTrack(track, recentlyPlayedTracks);
                        }}
                        aria-label={`${isThisPlaying ? 'Pause' : 'Play'} ${track.title}`}
                        className={`absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                          isThisPlaying
                            ? 'opacity-100 translate-y-0'
                            : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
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
                        className={`text-[14px] font-semibold truncate ${
                          isThisPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="text-[12px] text-[#747F83] truncate mt-0.5">
                        {track.artist}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Popular Right Now Single Songs Row */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && (
          <section aria-label="Popular right now">
            <SectionHeader
              title="Popular right now"
              actionLabel="See all"
              onAction={() => setViewState({ type: 'search', searchQuery: 'bollywood hits' })}
            />

            <div className="flex items-stretch gap-4 overflow-x-auto pb-2 no-scrollbar">
              {isLoading && tracks.length === 0
                ? Array.from({ length: 7 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="w-[152px] sm:w-[168px] shrink-0 space-y-2.5 animate-pulse"
                    >
                      <div className="aspect-square w-full rounded-[12px] bg-[#181E21]" />
                      <div className="h-4 w-3/4 bg-[#181E21] rounded" />
                      <div className="h-3 w-1/2 bg-[#181E21] rounded" />
                    </div>
                  ))
                : tracks.slice(0, 12).map((track) => {
                    const isThisPlaying = isPlaying && currentTrack?.id === track.id;
                    return (
                      <div
                        key={`row-track-${track.id}`}
                        className="group relative w-[152px] sm:w-[168px] shrink-0 flex flex-col"
                      >
                        <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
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
                              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayTrack(track, tracks);
                            }}
                            aria-label={`${isThisPlaying ? 'Pause' : 'Play'} ${track.title}`}
                            className={`absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                              isThisPlaying
                                ? 'opacity-100 translate-y-0'
                                : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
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
                            className={`text-[14px] font-semibold truncate ${
                              isThisPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                            }`}
                          >
                            {track.title}
                          </p>
                          <p className="text-[12px] text-[#747F83] truncate mt-0.5">
                            {track.artist}
                          </p>
                        </button>
                      </div>
                    );
                  })}
            </div>
          </section>
        )}

        {/* Popular Artists Horizontal Row */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && (isLoading || artists.length > 0) && (
          <section aria-label="Popular artists">
            <SectionHeader
              title="Popular artists"
              actionLabel="See all"
              onAction={() => setViewState({ type: 'search', searchQuery: 'indian singers' })}
            />

            <div className="flex items-stretch gap-4 overflow-x-auto pb-2 no-scrollbar">
              {isLoading && artists.length === 0
                ? Array.from({ length: 7 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="w-[152px] sm:w-[168px] shrink-0 space-y-2.5 animate-pulse"
                    >
                      <div className="aspect-square w-full rounded-full bg-[#181E21]" />
                      <div className="h-4 w-2/3 bg-[#181E21] rounded" />
                      <div className="h-3 w-1/3 bg-[#181E21] rounded" />
                    </div>
                  ))
                : artists.slice(0, 12).map((artist) => {
                    const isArtistPlaying = isPlaying && currentTrack?.artistId === artist.id;
                    return (
                      <div
                        key={artist.id}
                        className="group relative w-[152px] sm:w-[168px] shrink-0 flex flex-col"
                      >
                        <div className="relative aspect-square w-full rounded-full overflow-hidden bg-[#181E21] mb-2.5">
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
                              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayArtist(artist);
                            }}
                            aria-label={`Play ${artist.name}`}
                            className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                              isArtistPlaying
                                ? 'opacity-100 translate-y-0'
                                : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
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
                          <p className="text-[14px] font-semibold truncate text-[#F5F6F5]">
                            {artist.name}
                          </p>
                          <p className="text-[12px] text-[#747F83] truncate mt-0.5">Artist</p>
                        </button>
                      </div>
                    );
                  })}
            </div>
          </section>
        )}

        {/* Popular Albums & Singles (Row on All/Music, Full Grid on Albums filter) */}
        {activeFilter !== 'podcasts' && (isLoading || albums.length > 0) && (
          <section aria-label="Popular albums and singles">
            <SectionHeader
              title="Popular albums and singles"
              actionLabel={activeFilter === 'albums' ? undefined : 'See all'}
              onAction={
                activeFilter === 'albums'
                  ? undefined
                  : () => handleSelectFilter('albums')
              }
            />

            <div
              className={
                activeFilter === 'albums'
                  ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4'
                  : 'flex items-stretch gap-4 overflow-x-auto pb-2 no-scrollbar'
              }
            >
              {isLoading && albums.length === 0
                ? Array.from({ length: 7 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={
                        activeFilter === 'albums'
                          ? 'space-y-2.5 animate-pulse'
                          : 'w-[152px] sm:w-[168px] shrink-0 space-y-2.5 animate-pulse'
                      }
                    >
                      <div className="aspect-square w-full rounded-[12px] bg-[#181E21]" />
                      <div className="h-4 w-3/4 bg-[#181E21] rounded" />
                      <div className="h-3 w-1/2 bg-[#181E21] rounded" />
                    </div>
                  ))
                : albums.slice(0, activeFilter === 'albums' ? 24 : 12).map((album) => {
                    const isAlbumPlaying =
                      isPlaying &&
                      (album.tracks.some((t) => t.id === currentTrack?.id) ||
                        currentTrack?.albumId === album.id);

                    return (
                      <div
                        key={album.id}
                        className={`group relative flex flex-col ${
                          activeFilter === 'albums'
                            ? 'w-full'
                            : 'w-[152px] sm:w-[168px] shrink-0'
                        }`}
                      >
                        <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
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
                              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayAlbum(album);
                            }}
                            aria-label={`Play ${album.title}`}
                            className={`absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                              isAlbumPlaying
                                ? 'opacity-100 translate-y-0'
                                : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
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
                          <p className="text-[14px] font-semibold truncate text-[#F5F6F5]">
                            {album.title}
                          </p>
                          <p className="text-[12px] text-[#747F83] truncate mt-0.5">
                            {album.artist}
                          </p>
                        </button>
                      </div>
                    );
                  })}
            </div>
          </section>
        )}

        {/* Desi Vibes & Fresh Releases */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && freshTracks.length > 0 && (
          <section aria-label="Desi Vibes and Lo-Fi">
            <SectionHeader
              title="Desi Vibes, 90s Gold & Lo-Fi"
              actionLabel="See all"
              onAction={() => setViewState({ type: 'search', searchQuery: '90s hindi hits' })}
            />

            <div className="flex items-stretch gap-4 overflow-x-auto pb-2 no-scrollbar">
              {freshTracks.slice(0, 12).map((track) => {
                const isThisPlaying = isPlaying && currentTrack?.id === track.id;
                return (
                  <div
                    key={`fresh-${track.id}`}
                    className="group relative w-[152px] sm:w-[168px] shrink-0 flex flex-col"
                  >
                    <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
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
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayTrack(track, freshTracks);
                        }}
                        aria-label={`Play ${track.title}`}
                        className={`absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                          isThisPlaying
                            ? 'opacity-100 translate-y-0'
                            : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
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
                        className={`text-[14px] font-semibold truncate ${
                          isThisPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="text-[12px] text-[#747F83] truncate mt-0.5">{track.artist}</p>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Featured Charts & Playlists */}
        {activeFilter !== 'podcasts' && activeFilter !== 'albums' && playlists.length > 0 && (
          <section aria-label="Featured charts and playlists">
            <SectionHeader
              title="Featured charts & playlists"
              actionLabel="See all"
              onAction={() => setViewState({ type: 'library' })}
            />

            <div className="flex items-stretch gap-4 overflow-x-auto pb-2 no-scrollbar">
              {playlists.slice(0, 12).map((playlist) => {
                const isPlPlaying =
                  isPlaying && playlist.tracks.some((t) => t.id === currentTrack?.id);

                return (
                  <div
                    key={playlist.id}
                    className="group relative w-[152px] sm:w-[168px] shrink-0 flex flex-col"
                  >
                    <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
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
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayPlaylist(playlist);
                        }}
                        aria-label={`Play ${playlist.title}`}
                        className={`absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                          isPlPlaying
                            ? 'opacity-100 translate-y-0'
                            : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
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
                      <p className="text-[14px] font-semibold truncate text-[#F5F6F5]">
                        {playlist.title}
                      </p>
                      <p className="text-[12px] text-[#747F83] truncate mt-0.5">
                        {playlist.owner}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Podcasts Section (Dedicated when Podcasts tab active, compact row when All tab active) */}
        {(activeFilter === 'podcasts' || (activeFilter === 'all' && podcastEpisodes.length > 0)) && (
          <div className="space-y-7">
            {podcastsError && podcastEpisodes.length === 0 && podcastShows.length === 0 && (
              <div className="bg-[#181E21] border border-white/[0.08] rounded-[14px] p-5 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[#F5F6F5]">Unable to load podcasts</h2>
                  <p className="text-[13px] text-[#747F83] mt-0.5">{podcastsError}</p>
                </div>
                <button
                  onClick={onRetryPodcasts}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            <section aria-label="Podcast episodes">
              <SectionHeader
                title="Podcast episodes & audio shows"
                actionLabel={activeFilter === 'podcasts' ? undefined : 'See all'}
                onAction={
                  activeFilter === 'podcasts'
                    ? undefined
                    : () => handleSelectFilter('podcasts')
                }
              />

              <div
                className={
                  activeFilter === 'podcasts'
                    ? 'grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3.5'
                    : 'flex items-stretch gap-4 overflow-x-auto pb-2 no-scrollbar'
                }
              >
                {isPodcastsLoading && podcastEpisodes.length === 0
                  ? Array.from({ length: 6 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-[84px] rounded-[12px] bg-[#181E21] border border-white/[0.06] animate-pulse p-2.5 flex items-center gap-3.5"
                      >
                        <div className="w-16 h-16 rounded-[8px] bg-[#20272A] shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-3/4 bg-[#20272A] rounded" />
                          <div className="h-3 w-1/2 bg-[#20272A] rounded" />
                        </div>
                      </div>
                    ))
                  : activeFilter === 'podcasts'
                  ? podcastEpisodes.map((episode) => {
                      const isThisPlaying = isPlaying && currentTrack?.id === episode.id;
                      return (
                        <div
                          key={episode.id}
                          className={`group h-[84px] rounded-[12px] bg-[#181E21] hover:bg-[#20272A] border flex items-center pr-3.5 transition-colors duration-150 ${
                            isThisPlaying ? 'border-[#48D990]/40' : 'border-white/[0.06]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onPlayTrack(episode, podcastEpisodes)}
                            className="flex-1 min-w-0 h-full p-2.5 flex items-center gap-3.5 text-left cursor-pointer"
                          >
                            <div className="w-16 h-16 rounded-[8px] overflow-hidden bg-[#20272A] shrink-0">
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
                                  isThisPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                                }`}
                              >
                                {episode.title}
                              </p>
                              <p className="text-[12px] text-[#747F83] truncate mt-0.5 tabular-nums">
                                {episode.artist} · {formatTime(episode.duration)}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => onPlayTrack(episode, podcastEpisodes)}
                            aria-label={`Play ${episode.title}`}
                            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              isThisPlaying
                                ? 'bg-[#48D990] text-[#0D1113]'
                                : 'bg-[#262E32] text-[#F5F6F5] group-hover:bg-[#48D990] group-hover:text-[#0D1113]'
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
                    })
                  : podcastEpisodes.slice(0, 10).map((episode) => {
                      const isThisPlaying = isPlaying && currentTrack?.id === episode.id;
                      return (
                        <div
                          key={`home-pod-${episode.id}`}
                          className="group relative w-[152px] sm:w-[168px] shrink-0 flex flex-col"
                        >
                          <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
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
                                className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPlayTrack(episode, podcastEpisodes);
                              }}
                              aria-label={`Play ${episode.title}`}
                              className={`absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                                isThisPlaying
                                  ? 'opacity-100 translate-y-0'
                                  : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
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
                            className={`text-[14px] font-semibold truncate ${
                              isThisPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                            }`}
                          >
                            {episode.title}
                          </p>
                          <p className="text-[12px] text-[#747F83] truncate mt-0.5 inline-flex items-center gap-1">
                            <Mic className="w-3 h-3 shrink-0" />
                            <span className="truncate">{episode.artist}</span>
                          </p>
                        </div>
                      );
                    })}
              </div>
            </section>

            {activeFilter === 'podcasts' && podcastShows.length > 0 && (
              <section aria-label="Podcast shows">
                <SectionHeader title="Podcast shows & hosts" />
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  {podcastShows.map((show) => (
                    <div key={show.id} className="group flex flex-col">
                      <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'artist', id: show.id })}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={show.avatarUrl}
                            fallbackSrc={show.fallbackAvatarUrl}
                            alt={show.name}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayArtist(show)}
                          aria-label={`Play ${show.name}`}
                          className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="text-[14px] font-semibold truncate text-[#F5F6F5]">{show.name}</p>
                      <p className="text-[12px] text-[#747F83] truncate mt-0.5">Podcast Show</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {activeFilter === 'podcasts' && podcastPlaylists.length > 0 && (
              <section aria-label="Podcast series">
                <SectionHeader title="Curated podcast series" />
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  {podcastPlaylists.map((playlist) => (
                    <div key={playlist.id} className="group flex flex-col">
                      <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#181E21] mb-2.5">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'playlist', id: playlist.id })}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={playlist.coverUrl}
                            fallbackSrc={playlist.fallbackCoverUrl}
                            alt={playlist.title}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayPlaylist(playlist)}
                          aria-label={`Play ${playlist.title}`}
                          className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="text-[14px] font-semibold truncate text-[#F5F6F5]">
                        {playlist.title}
                      </p>
                      <p className="text-[12px] text-[#747F83] truncate mt-0.5">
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
