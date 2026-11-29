import React, { useEffect, useState } from 'react';
import { Play, Pause, Loader2, Clock3, Podcast, WifiOff, HardDriveDownload } from 'lucide-react';
import { Track, Artist, Album, Playlist, ViewState, DownloadedTrackEntry } from '../types/spotify';
import { CATEGORIES } from '../data/spotifyData';
import {
  searchMusic,
  getRelatedTracks,
  mergeUniqueTracks,
  dedupeById,
  warmTrackStreams,
  scorePodcastEpisode,
  isPodcastShowArtist,
  isPodcastPlaylist,
  SearchResponse,
} from '../services/musicApi';
import { isPodcastSearchQuery } from '../utils/searchHelpers';
import { buildOfflineSearchResults } from '../utils/offlineGuiHelpers';
import { CoverArt } from './CoverArt';
import { formatTime } from '../utils/audioUtils';

interface SearchViewProps {
  viewState: ViewState;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, collection?: Track[]) => void;
  onPlayArtist: (artist: Artist) => void;
  onPlayAlbum: (album: Album) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  localCatalog?: {
    tracks: Track[];
    artists: Artist[];
    albums: Album[];
    playlists: Playlist[];
  };
  isOfflineMode?: boolean;
  offlineEntries?: DownloadedTrackEntry[];
}

type SearchTab = 'all' | 'songs' | 'podcasts' | 'artists' | 'albums' | 'playlists';

export const SearchView: React.FC<SearchViewProps> = ({
  viewState,
  setViewState,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onPlayArtist,
  onPlayAlbum,
  onPlayPlaylist,
  localCatalog,
  isOfflineMode = false,
  offlineEntries = [],
}) => {
  const query = (viewState.searchQuery || '').trim();
  const [results, setResults] = useState<SearchResponse>({
    tracks: [],
    artists: [],
    albums: [],
    playlists: [],
  });
  const [activeTab, setActiveTab] = useState<SearchTab>('all');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab('all');
  }, [query]);

  useEffect(() => {
    if (!query) {
      setResults({ tracks: [], artists: [], albums: [], playlists: [] });
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    if (isOfflineMode) {
      const offlineData = buildOfflineSearchResults(query, offlineEntries, localCatalog);
      setResults({
        tracks: offlineData.tracks,
        artists: offlineData.artists,
        albums: offlineData.albums,
        playlists: offlineData.playlists,
        episodes: offlineData.episodes,
        shows: offlineData.shows,
      });
      setIsSearching(false);
      setSearchError(null);
      return;
    }

    // Show instant local catalog matches immediately while live Spotify results arrive
    if (localCatalog || offlineEntries.length > 0) {
      const offlineData = buildOfflineSearchResults(query, offlineEntries, localCatalog);
      if (
        offlineData.tracks.length > 0 ||
        offlineData.artists.length > 0 ||
        offlineData.albums.length > 0 ||
        offlineData.playlists.length > 0
      ) {
        setResults({
          tracks: offlineData.tracks,
          artists: offlineData.artists,
          albums: offlineData.albums,
          playlists: offlineData.playlists,
          episodes: offlineData.episodes,
          shows: offlineData.shows,
        });
      }
    }

    const controller = new AbortController();
    setIsSearching(true);
    setSearchError(null);

    const timer = window.setTimeout(async () => {
      try {
        const data = await searchMusic(query, controller.signal);
        if (controller.signal.aborted) return;
        setResults(data);
        setIsSearching(false);

        if (data.tracks.length > 0) {
          warmTrackStreams(data.tracks.slice(0, 4));
          if (data.tracks.length < 12) {
            void getRelatedTracks(data.tracks[0].id).then((related) => {
              if (!controller.signal.aborted && related.length > 0) {
                setResults((prev) => ({
                  ...prev,
                  tracks: mergeUniqueTracks(prev.tracks, related),
                }));
              }
            });
          }
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError('Failed to fetch search results. Please try again.');
          setIsSearching(false);
        }
      }
    }, 110);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, localCatalog, isOfflineMode, offlineEntries]);

  const topResult = results.tracks[0] || results.episodes?.[0] || null;
  const hasAnyResults =
    results.tracks.length > 0 ||
    results.artists.length > 0 ||
    results.albums.length > 0 ||
    results.playlists.length > 0 ||
    (results.episodes?.length || 0) > 0 ||
    (results.shows?.length || 0) > 0;

  const podcastTracks = dedupeById([
    ...(results.episodes || []),
    ...results.tracks.filter((t) => scorePodcastEpisode(t) >= 250),
  ]);
  const podcastArtists = dedupeById([
    ...(results.shows || []),
    ...results.artists.filter(isPodcastShowArtist),
  ]);
  const podcastSeries = results.playlists.filter(isPodcastPlaylist);
  const podcastTotalCount = podcastTracks.length + podcastArtists.length + podcastSeries.length;

  const isPodcastQuery = isPodcastSearchQuery(query);
  const showTopSummary = activeTab === 'all';
  const showPodcastsSection = activeTab === 'podcasts';
  const showSongsSection = activeTab === 'all' || activeTab === 'songs';
  const showArtistsSection = activeTab === 'all' || activeTab === 'artists';
  const showAlbumsSection = activeTab === 'all' || activeTab === 'albums';
  const showPlaylistsSection = activeTab === 'all' || activeTab === 'playlists';
  const showInlinePodcastPreview =
    activeTab === 'all' &&
    podcastTotalCount > 0 &&
    (isPodcastQuery || results.tracks.length === 0);

  const quickTracks = showTopSummary ? results.tracks.slice(0, 5) : [];
  const fullSongList = activeTab === 'all' ? results.tracks.slice(0, 10) : results.tracks;
  const visibleArtists = activeTab === 'all' ? results.artists.slice(0, 6) : results.artists;
  const visibleAlbums = activeTab === 'all' ? results.albums.slice(0, 6) : results.albums;
  const visiblePlaylists = activeTab === 'all' ? results.playlists.slice(0, 6) : results.playlists;

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden bg-[#0D1113] no-scrollbar">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-6 space-y-7">
        {!query ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-3xl sm:text-[38px] font-bold tracking-tight text-[#F5F6F5]">
                  {isOfflineMode ? 'Offline Browse' : 'Browse all'}
                </h1>
                <p className="text-sm text-[#A5ADB0] mt-1">
                  {isOfflineMode
                    ? 'Search saved downloads, imported audio files, and cached playlists'
                    : 'Explore moods, genres, artists, and podcasts'}
                </p>
              </div>
              {isOfflineMode && (
                <button
                  type="button"
                  onClick={() => setViewState({ type: 'downloads' })}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] text-xs font-semibold cursor-pointer"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span>Open Offline Studio</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
              {CATEGORIES.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() =>
                    setViewState({
                      type: 'search',
                      searchQuery: category.title,
                    })
                  }
                  style={{ backgroundColor: category.color }}
                  className="relative aspect-[4/3] sm:aspect-[5/4] rounded-[14px] p-3.5 sm:p-4 overflow-hidden border border-white/10 text-left cursor-pointer group transition-transform duration-150 hover:scale-[1.02]"
                >
                  <div className="absolute inset-0 bg-gradient-to-br from-black/40 via-black/10 to-black/35 pointer-events-none" />
                  <h2 className="relative z-10 font-bold text-base sm:text-lg text-white tracking-tight leading-snug pr-8">
                    {category.title}
                  </h2>
                  {isOfflineMode ? (
                    <div
                      aria-hidden="true"
                      className="absolute -right-2 -bottom-2 w-16 h-16 sm:w-20 sm:h-20 rounded-[10px] bg-black/25 border border-white/15 flex items-center justify-center rotate-[18deg] shadow-lg transition-transform duration-200 group-hover:rotate-[12deg] group-hover:scale-105"
                    >
                      <HardDriveDownload className="w-7 h-7 text-white/80" />
                    </div>
                  ) : (
                    <CoverArt
                      src={category.coverUrl}
                      alt={category.title}
                      className="absolute -right-2 -bottom-2 w-16 h-16 sm:w-20 sm:h-20 object-cover rotate-[18deg] rounded-[10px] shadow-lg transition-transform duration-200 group-hover:rotate-[12deg] group-hover:scale-105"
                    />
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : isSearching && !hasAnyResults ? (
          <div className="flex flex-col items-center justify-center py-24 text-[#A5ADB0] gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-[#48D990]" />
            <p className="text-sm font-medium">Searching catalog for "{query}"...</p>
          </div>
        ) : searchError ? (
          <div className="py-16 text-center">
            <p className="text-[#F5F6F5] font-semibold text-base">{searchError}</p>
          </div>
        ) : !hasAnyResults && !isSearching ? (
          <div className="py-20 text-center space-y-3">
            <h2 className="text-xl font-semibold text-[#F5F6F5]">No results found for "{query}"</h2>
            <p className="text-sm text-[#747F83]">
              {isOfflineMode
                ? 'Offline Mode searches only your downloaded tracks, imported local files, and cached library.'
                : 'Try checking your spelling or searching with another keyword.'}
            </p>
            {isOfflineMode && (
              <button
                type="button"
                onClick={() => setViewState({ type: 'downloads' })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] text-[#0D1113] text-xs font-semibold cursor-pointer"
              >
                <HardDriveDownload className="w-3.5 h-3.5" />
                <span>Open Offline Studio</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-8 pb-6">
            {isOfflineMode && (
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#181E21] border border-[#48D990]/30 text-xs text-[#A5ADB0]">
                <WifiOff className="w-3.5 h-3.5 text-[#48D990]" />
                <span>Offline search — showing saved &amp; cached music for "{query}"</span>
              </div>
            )}
            {/* Search Category Filter Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'songs', label: `Songs (${results.tracks.length})` },
                    { id: 'podcasts', label: `Podcasts (${podcastTotalCount})` },
                    { id: 'artists', label: `Artists (${results.artists.length})` },
                    { id: 'albums', label: `Albums (${results.albums.length})` },
                    { id: 'playlists', label: `Playlists (${results.playlists.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer border ${
                      activeTab === tab.id
                        ? 'bg-[#F5F6F5] text-[#0D1113] border-[#F5F6F5] font-semibold'
                        : 'bg-[#181E21] border-white/[0.08] text-[#A5ADB0] hover:bg-[#20272A] hover:text-[#F5F6F5]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
                {isPodcastSearchQuery(query) && (
                  <button
                    type="button"
                    onClick={() => setViewState({ type: 'home', filterTab: 'podcasts' })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-medium bg-[#48D990]/12 border border-[#48D990]/30 text-[#48D990] hover:bg-[#48D990]/20 transition-colors cursor-pointer"
                  >
                    <Podcast className="w-3.5 h-3.5" />
                    <span>Open Podcasts Hub</span>
                  </button>
                )}
              </div>

              {isSearching && (
                <div className="flex items-center gap-2 text-xs text-[#747F83]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#48D990]" />
                  <span>Updating results...</span>
                </div>
              )}
            </div>

            {showPodcastsSection && (
              <div className="space-y-6">
                {podcastTotalCount === 0 ? (
                  <div className="bg-[#181E21] border border-white/[0.08] rounded-[14px] p-8 text-center space-y-3">
                    <p className="text-[#F5F6F5] font-semibold text-base">
                      No podcast matches found for "{query}"
                    </p>
                    <button
                      type="button"
                      onClick={() => setViewState({ type: 'home', filterTab: 'podcasts' })}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] text-[#0D1113] text-xs font-semibold cursor-pointer"
                    >
                      <Podcast className="w-4 h-4" />
                      <span>Explore All Podcasts</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {podcastTracks.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="text-xl font-semibold text-[#F5F6F5]">
                          Podcast Episodes ({podcastTracks.length})
                        </h2>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          {podcastTracks.map((ep) => {
                            const isEpPlaying = isPlaying && currentTrack?.id === ep.id;
                            return (
                              <div
                                key={`srch-ep-${ep.id}`}
                                className="group flex items-center gap-3 p-3 rounded-[12px] bg-[#181E21] hover:bg-[#20272A] border border-white/[0.06] transition-colors"
                              >
                                <button
                                  type="button"
                                  onClick={() => onPlayTrack(ep, podcastTracks)}
                                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <div className="w-14 h-14 rounded-[8px] overflow-hidden bg-[#20272A] shrink-0">
                                    <CoverArt
                                      src={ep.coverUrl}
                                      fallbackSrc={ep.fallbackCoverUrl}
                                      alt={ep.title}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className={`font-semibold text-sm truncate ${isEpPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'}`}>
                                      {ep.title}
                                    </p>
                                    <p className="text-xs text-[#747F83] truncate mt-0.5 tabular-nums">
                                      {ep.artist} · {formatTime(ep.duration)}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPlayTrack(ep, podcastTracks)}
                                  aria-label={`Play ${ep.title}`}
                                  className="w-9 h-9 rounded-full bg-[#48D990] text-[#0D1113] flex items-center justify-center shrink-0 cursor-pointer"
                                >
                                  {isEpPlaying ? (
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

                    {podcastArtists.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="text-xl font-semibold text-[#F5F6F5]">
                          Podcast Shows ({podcastArtists.length})
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                          {podcastArtists.map((show) => (
                            <div key={`srch-show-${show.id}`} className="group flex flex-col">
                              <div className="relative aspect-square w-full mb-2.5 rounded-[12px] overflow-hidden bg-[#181E21]">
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
                                  className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                                >
                                  <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                                </button>
                              </div>
                              <p className="font-semibold text-sm truncate text-[#F5F6F5]">{show.name}</p>
                              <p className="text-xs text-[#747F83] mt-0.5">Podcast Show</p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {podcastSeries.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="text-xl font-semibold text-[#F5F6F5]">
                          Podcast Series ({podcastSeries.length})
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                          {podcastSeries.map((pl) => (
                            <div key={`srch-podpl-${pl.id}`} className="group flex flex-col">
                              <div className="relative aspect-square w-full mb-2.5 rounded-[12px] overflow-hidden bg-[#181E21]">
                                <button
                                  type="button"
                                  onClick={() => setViewState({ type: 'playlist', id: pl.id })}
                                  className="w-full h-full block cursor-pointer"
                                >
                                  <CoverArt
                                    src={pl.coverUrl}
                                    fallbackSrc={pl.fallbackCoverUrl}
                                    alt={pl.title}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPlayPlaylist(pl)}
                                  aria-label={`Play ${pl.title}`}
                                  className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                                >
                                  <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                                </button>
                              </div>
                              <p className="font-semibold text-sm truncate text-[#F5F6F5]">{pl.title}</p>
                              <p className="text-xs text-[#747F83] truncate mt-0.5">{pl.owner}</p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Top Result & Top Songs */}
            {showTopSummary && (topResult || quickTracks.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {topResult && (
                  <div className="lg:col-span-5 space-y-3">
                    <h2 className="text-xl font-semibold text-[#F5F6F5]">Top result</h2>
                    <div className="group relative bg-[#181E21] hover:bg-[#20272A] border border-white/[0.06] p-5 rounded-[16px] flex flex-col justify-between h-56 transition-colors duration-150">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(topResult, results.tracks)}
                        className="flex flex-col justify-between h-full text-left cursor-pointer"
                      >
                        <div className="w-24 h-24 rounded-[12px] overflow-hidden bg-[#20272A]">
                          <CoverArt
                            src={topResult.coverUrl}
                            fallbackSrc={topResult.fallbackCoverUrl}
                            alt={topResult.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 pr-12">
                          <h3 className="text-xl sm:text-2xl font-bold text-[#F5F6F5] truncate">
                            {topResult.title}
                          </h3>
                          <p className="text-[13px] text-[#A5ADB0] truncate mt-1">
                            Song · {topResult.artist}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onPlayTrack(topResult, results.tracks)}
                        aria-label={`Play ${topResult.title}`}
                        className={`absolute right-5 bottom-5 w-11 h-11 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center transition-all duration-150 cursor-pointer ${
                          isPlaying && currentTrack?.id === topResult.id
                            ? 'opacity-100 translate-y-0'
                            : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
                        }`}
                      >
                        {isPlaying && currentTrack?.id === topResult.id ? (
                          <Pause className="w-5 h-5 fill-current stroke-none" />
                        ) : (
                          <Play className="w-5 h-5 fill-current stroke-none translate-x-[0.5px]" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div className={`space-y-3 ${topResult ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-[#F5F6F5]">Top songs</h2>
                    {results.tracks.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('songs')}
                        className="text-xs font-medium text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
                      >
                        View all {results.tracks.length}
                      </button>
                    )}
                  </div>
                  <div className="rounded-[14px] bg-[#181E21] border border-white/[0.06] divide-y divide-white/[0.04]">
                    {quickTracks.map((track) => {
                      const isTrackPlaying = isPlaying && currentTrack?.id === track.id;
                      return (
                        <button
                          key={`quick-${track.id}`}
                          type="button"
                          onClick={() => onPlayTrack(track, results.tracks)}
                          className="w-full flex items-center justify-between p-2.5 px-3 hover:bg-[#20272A] transition-colors cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-3 min-w-0 pr-4">
                            <div className="w-10 h-10 shrink-0 rounded-[8px] overflow-hidden bg-[#20272A]">
                              <CoverArt
                                src={track.coverUrl}
                                fallbackSrc={track.fallbackCoverUrl}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p
                                className={`font-medium text-sm truncate ${
                                  isTrackPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                                }`}
                              >
                                {track.title}
                              </p>
                              <p className="text-xs text-[#747F83] truncate">
                                {track.artist}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs text-[#747F83] tabular-nums shrink-0">
                            {formatTime(track.duration)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Podcasts & Episodes Preview on All tab (when query is podcast-related or no songs matched) */}
            {showInlinePodcastPreview && (
              <section aria-label="Podcasts and shows" className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-semibold text-[#F5F6F5]">
                    Podcasts &amp; Shows ({podcastTotalCount})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('podcasts')}
                    className="text-xs font-medium text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
                  >
                    View all {podcastTotalCount}
                  </button>
                </div>

                {podcastTracks.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {podcastTracks.slice(0, 4).map((ep) => {
                      const isEpPlaying = isPlaying && currentTrack?.id === ep.id;
                      return (
                        <div
                          key={`all-ep-${ep.id}`}
                          className="group flex items-center gap-3 p-3 rounded-[12px] bg-[#181E21] hover:bg-[#20272A] border border-white/[0.06] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onPlayTrack(ep, podcastTracks)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-[8px] overflow-hidden bg-[#20272A] shrink-0">
                              <CoverArt
                                src={ep.coverUrl}
                                fallbackSrc={ep.fallbackCoverUrl}
                                alt={ep.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className={`font-semibold text-sm truncate ${isEpPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'}`}>
                                {ep.title}
                              </p>
                              <p className="text-xs text-[#747F83] truncate mt-0.5 tabular-nums">
                                {ep.artist} · {formatTime(ep.duration)}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayTrack(ep, podcastTracks)}
                            aria-label={`Play ${ep.title}`}
                            className="w-9 h-9 rounded-full bg-[#48D990] text-[#0D1113] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            {isEpPlaying ? (
                              <Pause className="w-4 h-4 fill-current stroke-none" />
                            ) : (
                              <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {podcastArtists.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                    {podcastArtists.slice(0, 6).map((show) => (
                      <div key={`all-show-${show.id}`} className="group flex flex-col">
                        <div className="relative aspect-square w-full mb-2.5 rounded-[12px] overflow-hidden bg-[#181E21]">
                          <button
                            type="button"
                            onClick={() => setViewState({ type: 'artist', id: show.id })}
                            className="w-full h-full block cursor-pointer"
                          >
                            <CoverArt
                              src={show.avatarUrl}
                              fallbackSrc={show.fallbackAvatarUrl}
                              alt={show.name}
                              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayArtist(show)}
                            aria-label={`Play ${show.name}`}
                            className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                          >
                            <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'artist', id: show.id })}
                          className="text-left min-w-0 cursor-pointer"
                        >
                          <p className="font-semibold text-sm truncate text-[#F5F6F5]">{show.name}</p>
                          <p className="text-xs text-[#747F83] mt-0.5">Podcast Show</p>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Single Songs List (Prominent right below Top Result on All tab, full list on Songs tab) */}
            {showSongsSection && fullSongList.length > 0 && (
              <section aria-label="Single songs" className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-semibold text-[#F5F6F5]">
                    Songs ({results.tracks.length})
                  </h2>
                  {activeTab === 'all' && results.tracks.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('songs')}
                      className="text-xs font-medium text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
                    >
                      View all {results.tracks.length}
                    </button>
                  )}
                </div>

                <div className="bg-[#181E21] border border-white/[0.06] rounded-[14px] overflow-hidden">
                  <div className="grid grid-cols-[24px_1fr_52px] md:grid-cols-[32px_4fr_3fr_80px] gap-3 sm:gap-4 px-4 py-2.5 border-b border-white/[0.07] text-[11px] font-semibold text-[#747F83] uppercase tracking-wider">
                    <span className="text-center">#</span>
                    <span>Title</span>
                    <span className="hidden md:inline">Album</span>
                    <span className="flex justify-end">
                      <Clock3 className="w-4 h-4" />
                    </span>
                  </div>

                  <div className="divide-y divide-white/[0.04]">
                    {fullSongList.map((track, idx) => {
                      const isTrackPlaying = isPlaying && currentTrack?.id === track.id;
                      const isTrackCurrent = currentTrack?.id === track.id;
                      return (
                        <button
                          key={track.id}
                          type="button"
                          onClick={() => onPlayTrack(track, results.tracks)}
                          className={`w-full group grid grid-cols-[24px_1fr_52px] md:grid-cols-[32px_4fr_3fr_80px] gap-3 sm:gap-4 px-4 py-2.5 items-center hover:bg-[#20272A] transition-colors cursor-pointer text-left ${
                            isTrackCurrent ? 'bg-white/[0.06]' : ''
                          }`}
                        >
                          <span className="text-center text-xs text-[#747F83] tabular-nums">
                            {isTrackPlaying ? (
                              <span className="text-[#48D990]">▶</span>
                            ) : (
                              idx + 1
                            )}
                          </span>

                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-[8px] overflow-hidden bg-[#20272A] shrink-0">
                              <CoverArt
                                src={track.coverUrl}
                                fallbackSrc={track.fallbackCoverUrl}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p
                                className={`text-sm font-medium truncate ${
                                  isTrackCurrent ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                                }`}
                              >
                                {track.title}
                              </p>
                              <p className="text-xs text-[#747F83] truncate">
                                {track.artist}
                              </p>
                            </div>
                          </div>

                          <span className="hidden md:inline text-xs text-[#747F83] truncate">
                            {track.album}
                          </span>

                          <span className="text-xs text-[#747F83] tabular-nums text-right">
                            {formatTime(track.duration)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* Matching Playlists (1 clean row of 6 on All tab alongside Songs, full grid on Playlists tab) */}
            {showPlaylistsSection && results.playlists.length > 0 && (
              <section aria-label="Matching playlists" className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-semibold text-[#F5F6F5]">
                    Playlists ({results.playlists.length})
                  </h2>
                  {activeTab === 'all' && results.playlists.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('playlists')}
                      className="text-xs font-medium text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
                    >
                      View all {results.playlists.length}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  {visiblePlaylists.map((playlist) => (
                    <div key={playlist.id} className="group flex flex-col">
                      <div className="relative aspect-square w-full mb-2.5 rounded-[12px] overflow-hidden bg-[#181E21]">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'playlist', id: playlist.id })}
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
                          onClick={() => onPlayPlaylist(playlist)}
                          aria-label={`Play ${playlist.title}`}
                          className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewState({ type: 'playlist', id: playlist.id })}
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <p className="font-semibold text-sm truncate text-[#F5F6F5]">
                          {playlist.title}
                        </p>
                        <p className="text-xs text-[#747F83] truncate mt-0.5">{playlist.owner}</p>
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Matching Albums */}
            {showAlbumsSection && results.albums.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-semibold text-[#F5F6F5]">
                    Albums ({results.albums.length})
                  </h2>
                  {activeTab === 'all' && results.albums.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('albums')}
                      className="text-xs font-medium text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
                    >
                      View all {results.albums.length}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  {visibleAlbums.map((album) => (
                    <div key={album.id} className="group flex flex-col">
                      <div className="relative aspect-square w-full mb-2.5 rounded-[12px] overflow-hidden bg-[#181E21]">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'album', id: album.id })}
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
                          onClick={() => onPlayAlbum(album)}
                          aria-label={`Play ${album.title}`}
                          className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="font-semibold text-sm truncate text-[#F5F6F5]">{album.title}</p>
                      <p className="text-xs text-[#747F83] truncate mt-0.5">{album.artist}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Matching Artists */}
            {showArtistsSection && results.artists.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-semibold text-[#F5F6F5]">
                    Artists ({results.artists.length})
                  </h2>
                  {activeTab === 'all' && results.artists.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('artists')}
                      className="text-xs font-medium text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
                    >
                      View all {results.artists.length}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  {visibleArtists.map((artist) => (
                    <div key={artist.id} className="group flex flex-col">
                      <div className="relative aspect-square w-full mb-2.5 rounded-full overflow-hidden bg-[#181E21]">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'artist', id: artist.id })}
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
                          onClick={() => onPlayArtist(artist)}
                          aria-label={`Play ${artist.name}`}
                          className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="font-semibold text-sm truncate text-[#F5F6F5]">{artist.name}</p>
                      <p className="text-xs text-[#747F83] mt-0.5">Artist</p>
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
