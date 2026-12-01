import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Loader2, Clock3, Podcast, WifiOff, HardDriveDownload } from 'lucide-react';
import { Track, Artist, Album, Playlist, ViewState, DownloadedTrackEntry } from '../types/spotify';
import { CATEGORIES } from '../data/spotifyData';
import {
  searchMusic,
  resolveSpotifyFastPlay,
  getRelatedTracks,
  mergeUniqueTracks,
  dedupeById,
  warmTrackStreams,
  prefetchTrackOnIntent,
  scorePodcastEpisode,
  isPodcastShowArtist,
  isPodcastPlaylist,
  SearchResponse,
  SpotifyOembedResolution,
} from '../services/musicApi';
import { isPodcastSearchQuery } from '../utils/searchHelpers';
import { parseSpotifyLink } from '../utils/spotifyLinkUtils';
import { collectVisibleSearchTracks } from '../utils/searchWarmHelpers';
import { buildOfflineSearchResults } from '../utils/offlineGuiHelpers';
import { CoverArt } from './CoverArt';
import { EqualizerBars } from './EqualizerBars';
import { SpotifyOembedCard, SpotifyLinkQuickBar } from './SpotifyOembedCard';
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
  const [oembedResolution, setOembedResolution] = useState<SpotifyOembedResolution | null>(null);
  const pendingAutoPlayRef = useRef(false);

  const parsedSpotifyLink = parseSpotifyLink(query);

  useEffect(() => {
    setActiveTab('all');
  }, [query]);

  useEffect(() => {
    if (!query) {
      setResults({ tracks: [], artists: [], albums: [], playlists: [] });
      setOembedResolution(null);
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    if (isOfflineMode) {
      setOembedResolution(null);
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
      setSearchError(
        parsedSpotifyLink
          ? 'Switch to Online Mode to load external Spotify or oEmbed links.'
          : null
      );
      return;
    }

    if (parsedSpotifyLink) {
      const controller = new AbortController();
      setIsSearching(true);
      setSearchError(null);
      setOembedResolution(null);
      setResults({ tracks: [], artists: [], albums: [], playlists: [] });

      const timer = window.setTimeout(async () => {
        try {
          const resolved = await resolveSpotifyFastPlay(query, controller.signal);
          if (controller.signal.aborted) return;
          if (!resolved) {
            pendingAutoPlayRef.current = false;
            setSearchError('Could not load metadata for this Spotify link. Please check the URL.');
            setIsSearching(false);
            return;
          }

          setOembedResolution(resolved);
          const isEpisode = resolved.oembed.type === 'episode';
          const isShow = resolved.oembed.type === 'show';
          const combinedTracks = dedupeById([
            ...(resolved.track && !isEpisode ? [resolved.track] : []),
            ...(!isEpisode && !isShow ? resolved.relatedTracks : []),
          ]);
          const combinedEpisodes = dedupeById([
            ...(resolved.track && isEpisode ? [resolved.track] : []),
            ...(isEpisode || isShow ? resolved.relatedTracks : []),
          ]);

          setResults({
            tracks: combinedTracks,
            episodes: combinedEpisodes,
            artists: resolved.artist && !isShow ? [resolved.artist] : [],
            shows: resolved.artist && isShow ? [resolved.artist] : [],
            albums: resolved.album ? [resolved.album] : [],
            playlists: resolved.playlist ? [resolved.playlist] : [],
            oembed: resolved.oembed,
          });
          setIsSearching(false);

          // Pre-warm audio bytes immediately so Play starts with near-zero delay
          if (resolved.track) {
            prefetchTrackOnIntent(resolved.track, true);
          }

          const shouldAutoPlay = pendingAutoPlayRef.current;
          pendingAutoPlayRef.current = false;
          if (shouldAutoPlay) {
            if (resolved.track) {
              const queue = isEpisode ? combinedEpisodes : combinedTracks;
              onPlayTrack(resolved.track, queue.length > 0 ? queue : [resolved.track]);
            } else if (resolved.album) {
              onPlayAlbum(resolved.album);
            } else if (resolved.playlist) {
              onPlayPlaylist(resolved.playlist);
            } else if (resolved.artist) {
              onPlayArtist(resolved.artist);
            }
          }

          const warmList = [...combinedTracks, ...combinedEpisodes];
          if (warmList.length > 0) {
            warmTrackStreams(warmList, { maxTotal: 10, batchSize: 5 });
          }
        } catch (err) {
          if ((err as Error).name !== 'AbortError') {
            pendingAutoPlayRef.current = false;
            setSearchError('Could not resolve this Spotify link. Please try again.');
            setIsSearching(false);
          }
        }
      }, 20);

      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    }

    setOembedResolution(null);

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
          warmTrackStreams(data.tracks, { maxTotal: 16, batchSize: 6 });
          if (data.tracks.length < 12) {
            void getRelatedTracks(data.tracks[0].id).then((related) => {
              if (!controller.signal.aborted && related.length > 0) {
                setResults((prev) => {
                  const merged = mergeUniqueTracks(prev.tracks, related);
                  warmTrackStreams(merged, { maxTotal: 16, batchSize: 6 });
                  return {
                    ...prev,
                    tracks: merged,
                  };
                });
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
  }, [query, localCatalog, isOfflineMode, offlineEntries, parsedSpotifyLink?.canonicalUrl]);

  const topResult = results.tracks[0] || results.episodes?.[0] || null;
  const hasAnyResults =
    Boolean(oembedResolution) ||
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

  useEffect(() => {
    if (isOfflineMode || !query) return;
    const toWarm = collectVisibleSearchTracks(results.tracks, podcastTracks, activeTab);
    if (toWarm.length > 0) {
      warmTrackStreams(toWarm, { maxTotal: 24, batchSize: 6 });
    }
  }, [query, isOfflineMode, activeTab, results.tracks, results.episodes]);

  const handleIntentPrefetch = (track: Track, immediate = false) => {
    if (!isOfflineMode) {
      prefetchTrackOnIntent(track, immediate);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden bg-transparent no-scrollbar">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-6 space-y-7">
        {!query ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-3xl sm:text-[36px] font-bold tracking-[-0.025em] text-[#F4F6F7]">
                  {isOfflineMode ? 'Offline Browse' : 'Browse all'}
                </h1>
                <p className="text-sm text-[#98A4AA] mt-1">
                  {isOfflineMode
                    ? 'Search saved downloads, imported audio files, and cached playlists'
                    : 'Explore moods, genres, artists, and podcasts'}
                </p>
              </div>
              {isOfflineMode && (
                <button
                  type="button"
                  onClick={() => setViewState({ type: 'downloads' })}
                  className="inline-flex items-center gap-2 px-4 h-9 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] text-xs font-semibold cursor-pointer"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span>Open Offline Studio</span>
                </button>
              )}
            </div>
            {!isOfflineMode && (
              <SpotifyLinkQuickBar
                onResolveUrl={(url, autoPlay) => {
                  pendingAutoPlayRef.current = Boolean(autoPlay);
                  setViewState({
                    type: 'search',
                    searchQuery: url,
                  });
                }}
              />
            )}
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
                  className="relative aspect-[4/3] sm:aspect-[5/4] rounded-[16px] p-4 overflow-hidden border border-white/15 text-left cursor-pointer group shadow-[0_10px_28px_rgba(0,0,0,0.32)] transition-transform duration-150 hover:scale-[1.02]"
                >
                  <div className="absolute inset-0 bg-gradient-to-br from-black/35 via-black/10 to-black/45 pointer-events-none" />
                  <h2 className="font-display relative z-10 font-bold text-base sm:text-lg text-white tracking-[-0.015em] leading-snug pr-8">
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
                      className="absolute -right-2 -bottom-2 w-16 h-16 sm:w-20 sm:h-20 object-cover rotate-[18deg] rounded-[10px] shadow-xl ring-1 ring-black/20 transition-transform duration-200 group-hover:rotate-[12deg] group-hover:scale-105"
                    />
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : isSearching && !hasAnyResults ? (
          <div className="space-y-6 py-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 h-56 rounded-[18px] bg-[#11171B] border border-white/[0.06] p-5 space-y-4">
                <div className="w-24 h-24 rounded-[12px] shimmer-surface" />
                <div className="h-6 w-2/3 shimmer-surface rounded" />
                <div className="h-4 w-1/3 shimmer-surface rounded" />
              </div>
              <div className="lg:col-span-7 rounded-[16px] bg-[#11171B] border border-white/[0.06] p-3 space-y-2.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 p-1.5">
                    <div className="w-10 h-10 rounded-[8px] shimmer-surface shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-1/2 shimmer-surface rounded" />
                      <div className="h-3 w-1/3 shimmer-surface rounded" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : searchError ? (
          <div className="py-16 text-center">
            <p className="text-[#F4F6F7] font-semibold text-base">{searchError}</p>
          </div>
        ) : !hasAnyResults && !isSearching ? (
          <div className="py-20 text-center space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
              No results found for "{query}"
            </h2>
            <p className="text-sm text-[#727E84]">
              {isOfflineMode
                ? 'Offline Mode searches only your downloaded tracks, imported local files, and cached library.'
                : 'Try checking your spelling or searching with another keyword.'}
            </p>
            {isOfflineMode && (
              <button
                type="button"
                onClick={() => setViewState({ type: 'downloads' })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] text-[#090C0E] text-xs font-semibold cursor-pointer"
              >
                <HardDriveDownload className="w-3.5 h-3.5" />
                <span>Open Offline Studio</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-8 pb-6">
            {isOfflineMode && (
              <div className="flex items-center gap-2 text-xs text-[#98A4AA]">
                <WifiOff className="w-3.5 h-3.5 text-[#48D990]" />
                <span>Offline search · showing saved &amp; cached music for "{query}"</span>
              </div>
            )}

            {oembedResolution && (
              <SpotifyOembedCard
                resolution={oembedResolution}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onPlayTrack={onPlayTrack}
                onPlayAlbum={onPlayAlbum}
                onPlayPlaylist={onPlayPlaylist}
                onPlayArtist={onPlayArtist}
                onOpenDetail={(type, id) => setViewState({ type, id })}
                onIntentPrefetch={handleIntentPrefetch}
              />
            )}

            {/* Search Category Segmented Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex items-center p-1 rounded-[12px] bg-[#12181C]/90 border border-white/[0.07] overflow-x-auto max-w-full no-scrollbar">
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
                      className={`px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        activeTab === tab.id
                          ? 'bg-[#F4F6F7] text-[#090C0E] font-semibold'
                          : 'text-[#8E9BA1] hover:text-[#F4F6F7]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                {isPodcastSearchQuery(query) && (
                  <button
                    type="button"
                    onClick={() => setViewState({ type: 'home', filterTab: 'podcasts' })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] text-[12.5px] font-medium bg-[#48D990]/12 border border-[#48D990]/30 text-[#48D990] hover:bg-[#48D990]/20 transition-colors cursor-pointer"
                  >
                    <Podcast className="w-3.5 h-3.5" />
                    <span>Open Podcasts Hub</span>
                  </button>
                )}
              </div>

              {isSearching && (
                <div className="flex items-center gap-2 text-xs text-[#727E84]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#48D990]" />
                  <span>Updating results...</span>
                </div>
              )}
            </div>

            {showPodcastsSection && (
              <div className="space-y-6">
                {podcastTotalCount === 0 ? (
                  <div className="studio-card rounded-[16px] p-8 text-center space-y-3">
                    <p className="text-[#F4F6F7] font-semibold text-base">
                      No podcast matches found for "{query}"
                    </p>
                    <button
                      type="button"
                      onClick={() => setViewState({ type: 'home', filterTab: 'podcasts' })}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#48D990] text-[#090C0E] text-xs font-semibold cursor-pointer"
                    >
                      <Podcast className="w-4 h-4" />
                      <span>Explore All Podcasts</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {podcastTracks.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                          Podcast Episodes ({podcastTracks.length})
                        </h2>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          {podcastTracks.map((ep) => {
                            const isEpPlaying = isPlaying && currentTrack?.id === ep.id;
                            return (
                              <div
                                key={`srch-ep-${ep.id}`}
                                className="group flex items-center gap-3 p-2.5 pr-3.5 rounded-[13px] studio-card"
                              >
                                <button
                                  type="button"
                                  data-row-btn
                                  onMouseEnter={() => handleIntentPrefetch(ep)}
                                  onFocus={() => handleIntentPrefetch(ep)}
                                  onPointerDown={() => handleIntentPrefetch(ep, true)}
                                  onTouchStart={() => handleIntentPrefetch(ep, true)}
                                  onClick={() => onPlayTrack(ep, podcastTracks)}
                                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <div className="w-14 h-14 rounded-[9px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0">
                                    <CoverArt
                                      src={ep.coverUrl}
                                      fallbackSrc={ep.fallbackCoverUrl}
                                      alt={ep.title}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className={`font-semibold text-sm truncate ${isEpPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'}`}>
                                      {ep.title}
                                    </p>
                                    <p className="text-xs text-[#7D8A90] truncate mt-0.5 font-mono-tabular">
                                      {ep.artist} · {formatTime(ep.duration)}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPlayTrack(ep, podcastTracks)}
                                  aria-label={`Play ${ep.title}`}
                                  className="w-9 h-9 rounded-full bg-[#48D990] text-[#090C0E] flex items-center justify-center shrink-0 cursor-pointer"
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
                        <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                          Podcast Shows ({podcastArtists.length})
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                          {podcastArtists.map((show) => (
                            <div
                              key={`srch-show-${show.id}`}
                              className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                            >
                              <div className="relative aspect-square w-full mb-2.5 rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08]">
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
                                  className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                                >
                                  <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                                </button>
                              </div>
                              <p className="font-semibold text-[13.5px] truncate text-[#F4F6F7]">{show.name}</p>
                              <p className="text-xs text-[#7D8A90] mt-0.5">Podcast Show</p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {podcastSeries.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                          Podcast Series ({podcastSeries.length})
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                          {podcastSeries.map((pl) => (
                            <div
                              key={`srch-podpl-${pl.id}`}
                              className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                            >
                              <div className="relative aspect-square w-full mb-2.5 rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08]">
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
                                  className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                                >
                                  <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                                </button>
                              </div>
                              <p className="font-semibold text-[13.5px] truncate text-[#F4F6F7]">{pl.title}</p>
                              <p className="text-xs text-[#7D8A90] truncate mt-0.5">{pl.owner}</p>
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
            {showTopSummary && !oembedResolution && (topResult || quickTracks.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {topResult && (
                  <div className="lg:col-span-5 flex flex-col gap-3">
                    <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">Top result</h2>
                    <div className="group relative flex-1 min-h-[248px] overflow-hidden bg-[#11171B] hover:bg-[#172025] border border-white/[0.08] p-5 sm:p-6 rounded-[18px] flex flex-col justify-between transition-colors duration-150 shadow-[0_14px_38px_rgba(0,0,0,0.4)]">
                      {/* Ambient blurred artwork glow inside Top Result */}
                      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                        <div className="absolute -inset-10 scale-125 blur-[48px] opacity-[0.28] saturate-150">
                          <CoverArt
                            src={topResult.coverUrl}
                            fallbackSrc={topResult.fallbackCoverUrl}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0D1215]/95 via-[#0D1215]/72 to-[#0D1215]/55" />
                      </div>

                      <button
                        type="button"
                        data-row-btn
                        onMouseEnter={() => handleIntentPrefetch(topResult)}
                        onFocus={() => handleIntentPrefetch(topResult)}
                        onPointerDown={() => handleIntentPrefetch(topResult, true)}
                        onTouchStart={() => handleIntentPrefetch(topResult, true)}
                        onClick={() => onPlayTrack(topResult, results.tracks)}
                        className="relative z-10 flex flex-col justify-between h-full gap-5 text-left cursor-pointer"
                      >
                        <div className="w-28 h-28 rounded-[12px] overflow-hidden bg-[#181E21] ring-1 ring-white/15 shadow-xl">
                          <CoverArt
                            src={topResult.coverUrl}
                            fallbackSrc={topResult.fallbackCoverUrl}
                            alt={topResult.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 pr-14">
                          <h3 className="font-display text-2xl sm:text-[26px] font-bold text-[#F4F6F7] truncate tracking-[-0.02em]">
                            {topResult.title}
                          </h3>
                          <p className="text-[13px] text-[#B7C0C4] truncate mt-1">
                            Song · {topResult.artist}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onPlayTrack(topResult, results.tracks)}
                        aria-label={`Play ${topResult.title}`}
                        className={`z-10 absolute right-5 bottom-5 w-12 h-12 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-[0_8px_24px_rgba(72,217,144,0.35)] flex items-center justify-center transition-all duration-150 cursor-pointer ${
                          isPlaying && currentTrack?.id === topResult.id
                            ? 'opacity-100 translate-y-0'
                            : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0'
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
                    <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">Top songs</h2>
                    {results.tracks.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('songs')}
                        className="text-xs font-medium text-[#8E9BA1] hover:text-[#F4F6F7] cursor-pointer"
                      >
                        View all {results.tracks.length}
                      </button>
                    )}
                  </div>
                  <div className="rounded-[16px] bg-[#11171B]/90 border border-white/[0.07] divide-y divide-white/[0.04] overflow-hidden">
                    {quickTracks.map((track) => {
                      const isTrackPlaying = isPlaying && currentTrack?.id === track.id;
                      return (
                        <button
                          key={`quick-${track.id}`}
                          type="button"
                          data-row-btn
                          onMouseEnter={() => handleIntentPrefetch(track)}
                          onFocus={() => handleIntentPrefetch(track)}
                          onPointerDown={() => handleIntentPrefetch(track, true)}
                          onTouchStart={() => handleIntentPrefetch(track, true)}
                          onClick={() => onPlayTrack(track, results.tracks)}
                          className={`w-full flex items-center justify-between p-2.5 px-3.5 transition-colors cursor-pointer text-left ${
                            isTrackPlaying ? 'bg-[#48D990]/[0.07]' : 'hover:bg-white/[0.045]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 pr-4">
                            <div className="w-10 h-10 shrink-0 rounded-[8px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09]">
                              <CoverArt
                                src={track.coverUrl}
                                fallbackSrc={track.fallbackCoverUrl}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p
                                className={`font-medium text-[13.5px] truncate flex items-center gap-2 ${
                                  isTrackPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                                }`}
                              >
                                {isTrackPlaying && <EqualizerBars className="h-2.5 shrink-0" />}
                                <span className="truncate">{track.title}</span>
                              </p>
                              <p className="text-xs text-[#7D8A90] truncate">
                                {track.artist}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs text-[#727E84] font-mono-tabular shrink-0">
                            {formatTime(track.duration)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Podcasts & Episodes Preview on All tab */}
            {showInlinePodcastPreview && (
              <section aria-label="Podcasts and shows" className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                    Podcasts &amp; Shows ({podcastTotalCount})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('podcasts')}
                    className="text-xs font-medium text-[#8E9BA1] hover:text-[#F4F6F7] cursor-pointer"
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
                          className="group flex items-center gap-3 p-2.5 pr-3.5 rounded-[13px] studio-card"
                        >
                          <button
                            type="button"
                            data-row-btn
                            onMouseEnter={() => handleIntentPrefetch(ep)}
                            onFocus={() => handleIntentPrefetch(ep)}
                            onPointerDown={() => handleIntentPrefetch(ep, true)}
                            onTouchStart={() => handleIntentPrefetch(ep, true)}
                            onClick={() => onPlayTrack(ep, podcastTracks)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-[8px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0">
                              <CoverArt
                                src={ep.coverUrl}
                                fallbackSrc={ep.fallbackCoverUrl}
                                alt={ep.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className={`font-semibold text-sm truncate ${isEpPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'}`}>
                                {ep.title}
                              </p>
                              <p className="text-xs text-[#7D8A90] truncate mt-0.5 font-mono-tabular">
                                {ep.artist} · {formatTime(ep.duration)}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayTrack(ep, podcastTracks)}
                            aria-label={`Play ${ep.title}`}
                            className="w-9 h-9 rounded-full bg-[#48D990] text-[#090C0E] flex items-center justify-center shrink-0 cursor-pointer"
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
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                    {podcastArtists.slice(0, 6).map((show) => (
                      <div
                        key={`all-show-${show.id}`}
                        className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                      >
                        <div className="relative aspect-square w-full mb-2.5 rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08]">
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
                            className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                          >
                            <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'artist', id: show.id })}
                          className="text-left min-w-0 cursor-pointer"
                        >
                          <p className="font-semibold text-[13.5px] truncate text-[#F4F6F7]">{show.name}</p>
                          <p className="text-xs text-[#7D8A90] mt-0.5">Podcast Show</p>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Single Songs List */}
            {showSongsSection && fullSongList.length > 0 && (
              <section aria-label="Single songs" className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                    Songs ({results.tracks.length})
                  </h2>
                  {activeTab === 'all' && results.tracks.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('songs')}
                      className="text-xs font-medium text-[#8E9BA1] hover:text-[#F4F6F7] cursor-pointer"
                    >
                      View all {results.tracks.length}
                    </button>
                  )}
                </div>

                <div className="bg-[#11171B]/90 border border-white/[0.07] rounded-[16px] overflow-hidden">
                  <div className="grid grid-cols-[24px_1fr_52px] md:grid-cols-[32px_4fr_3fr_80px] gap-3 sm:gap-4 px-4 py-3 border-b border-white/[0.06] text-[10.5px] font-semibold text-[#727E84] uppercase tracking-[0.1em]">
                    <span className="text-center">#</span>
                    <span>Title</span>
                    <span className="hidden md:inline">Album</span>
                    <span className="flex justify-end">
                      <Clock3 className="w-3.5 h-3.5" />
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
                          data-row-btn
                          onMouseEnter={() => handleIntentPrefetch(track)}
                          onFocus={() => handleIntentPrefetch(track)}
                          onPointerDown={() => handleIntentPrefetch(track, true)}
                          onTouchStart={() => handleIntentPrefetch(track, true)}
                          onClick={() => onPlayTrack(track, results.tracks)}
                          className={`w-full group grid grid-cols-[24px_1fr_52px] md:grid-cols-[32px_4fr_3fr_80px] gap-3 sm:gap-4 px-4 py-2.5 items-center transition-colors cursor-pointer text-left ${
                            isTrackCurrent ? 'bg-[#48D990]/[0.07]' : 'hover:bg-white/[0.045]'
                          }`}
                        >
                          <span className="flex items-center justify-center text-xs text-[#727E84] font-mono-tabular">
                            {isTrackPlaying ? (
                              <EqualizerBars className="h-3" />
                            ) : (
                              idx + 1
                            )}
                          </span>

                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-[8px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0">
                              <CoverArt
                                src={track.coverUrl}
                                fallbackSrc={track.fallbackCoverUrl}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p
                                className={`text-[13.5px] font-medium truncate ${
                                  isTrackCurrent ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                                }`}
                              >
                                {track.title}
                              </p>
                              <p className="text-xs text-[#7D8A90] truncate">
                                {track.artist}
                              </p>
                            </div>
                          </div>

                          <span className="hidden md:inline text-xs text-[#7D8A90] truncate">
                            {track.album}
                          </span>

                          <span className="text-xs text-[#727E84] font-mono-tabular text-right">
                            {formatTime(track.duration)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* Matching Playlists */}
            {showPlaylistsSection && results.playlists.length > 0 && (
              <section aria-label="Matching playlists" className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                    Playlists ({results.playlists.length})
                  </h2>
                  {activeTab === 'all' && results.playlists.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('playlists')}
                      className="text-xs font-medium text-[#8E9BA1] hover:text-[#F4F6F7] cursor-pointer"
                    >
                      View all {results.playlists.length}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                  {visiblePlaylists.map((playlist) => (
                    <div
                      key={playlist.id}
                      className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                    >
                      <div className="relative aspect-square w-full mb-2.5 rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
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
                          className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewState({ type: 'playlist', id: playlist.id })}
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <p className="font-semibold text-[13.5px] truncate text-[#F4F6F7]">
                          {playlist.title}
                        </p>
                        <p className="text-xs text-[#7D8A90] truncate mt-0.5">{playlist.owner}</p>
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Matching Albums */}
            {showAlbumsSection && results.albums.length > 0 && (
              <section className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                    Albums ({results.albums.length})
                  </h2>
                  {activeTab === 'all' && results.albums.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('albums')}
                      className="text-xs font-medium text-[#8E9BA1] hover:text-[#F4F6F7] cursor-pointer"
                    >
                      View all {results.albums.length}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                  {visibleAlbums.map((album) => (
                    <div
                      key={album.id}
                      className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                    >
                      <div className="relative aspect-square w-full mb-2.5 rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'album', id: album.id })}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={album.coverUrl}
                            fallbackSrc={album.fallbackCoverUrl}
                            alt={album.title}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayAlbum(album)}
                          aria-label={`Play ${album.title}`}
                          className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="font-semibold text-[13.5px] truncate text-[#F4F6F7]">{album.title}</p>
                      <p className="text-xs text-[#7D8A90] truncate mt-0.5">{album.artist}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Matching Artists */}
            {showArtistsSection && results.artists.length > 0 && (
              <section className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
                    Artists ({results.artists.length})
                  </h2>
                  {activeTab === 'all' && results.artists.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('artists')}
                      className="text-xs font-medium text-[#8E9BA1] hover:text-[#F4F6F7] cursor-pointer"
                    >
                      View all {results.artists.length}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
                  {visibleArtists.map((artist) => (
                    <div
                      key={artist.id}
                      className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                    >
                      <div className="relative aspect-square w-full mb-2.5 rounded-full overflow-hidden bg-[#161D21] ring-1 ring-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                        <button
                          type="button"
                          onClick={() => setViewState({ type: 'artist', id: artist.id })}
                          className="w-full h-full block cursor-pointer"
                        >
                          <CoverArt
                            src={artist.avatarUrl}
                            fallbackSrc={artist.fallbackAvatarUrl}
                            alt={artist.name}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.05]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayArtist(artist)}
                          aria-label={`Play ${artist.name}`}
                          className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                        </button>
                      </div>
                      <p className="font-semibold text-[13.5px] truncate text-[#F4F6F7]">{artist.name}</p>
                      <p className="text-xs text-[#7D8A90] mt-0.5">Artist</p>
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
