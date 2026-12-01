import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { HomeFeed } from './components/HomeFeed';
import { RadioView, LibraryView } from './components/RadioAndLibraryViews';
import { DetailView } from './components/DetailView';
import { SearchView } from './components/SearchView';
import { PlayerControls } from './components/PlayerControls';
import { NowPlayingDrawer } from './components/NowPlayingDrawer';
import { LyricsModal } from './components/LyricsModal';
import { CreatePlaylistModal } from './components/CreatePlaylistModal';
import { FullPlayerCard } from './components/FullPlayerCard';
import { DownloadsView } from './components/DownloadsView';
import { Track, Playlist, Album, Artist, ViewState, DownloadedTrackEntry } from './types/spotify';
import {
  getHomeCatalog,
  getPodcastCatalog,
  getTrackDetails,
  getTrackLyrics,
  getArtistDetails,
  getAlbumDetails,
  getPlaylistDetails,
  getCachedTrackStreamCandidates,
  hasOnlyPreviewCachedCandidates,
  invalidateCachedTrackStream,
  resolveTrackStreamCandidates,
  warmTrackStreams,
  prefetchTrackOnIntent,
  clearIntentAudioPreload,
  DEFAULT_COVER_SVG,
} from './services/musicApi';
import { selectUpcomingQueueTracks } from './utils/searchWarmHelpers';
import {
  listDownloadedTracks,
  getOfflineAudioUrl,
  downloadTrackForOffline,
  importLocalAudioFiles,
  removeDownloadedTrack,
  clearDownloadedTracks,
  exportDownloadedTrackToDevice,
} from './services/offlineDownloads';
import {
  loadCachedHomeCatalog,
  loadCachedPodcastCatalog,
  loadCachedUserLibrary,
  loadManualOfflinePreference,
  saveCachedHomeCatalog,
  saveCachedPodcastCatalog,
  saveCachedUserLibrary,
  saveManualOfflinePreference,
} from './services/offlineCatalogCache';
import { getOfflineStatusSummary } from './utils/offlineGuiHelpers';
import { WifiOff, HardDriveDownload, Wifi } from 'lucide-react';
import { soundEngine } from './services/soundEngine';
import {
  audioEnhancer,
  SoundPresetId,
  getNextSoundPreset,
} from './services/audioEnhancer';
import {
  getNextTrackIndex,
  getPreviousTrackIndex,
  generateShuffleIndices,
} from './utils/audioUtils';
import {
  STREAM_PREFETCH_DEFAULTS,
  StreamPrefetchBuffer,
  evaluateStreamInstability,
  extractTimeRanges,
  pruneStallTimestamps,
} from './utils/streamPrefetchBuffer';
import { parseSpotifyLink } from './utils/spotifyLinkUtils';
import {
  isTruncatedFullStreamMetadata,
  evaluatePrematureStreamEnd,
  computeCandidateFailoverSeekTime,
} from './utils/streamTruncationHelpers';
import {
  orderAndFilterStreamCandidates,
  shouldSyncTrackCatalogDuration,
} from './utils/streamCandidatePolicy';

export default function App() {
  // Navigation & View State (supports optional ?spotify=<url> deep-link)
  const [viewState, setViewState] = useState<ViewState>(() => {
    if (typeof window !== 'undefined') {
      const spotifyParam = new URLSearchParams(window.location.search).get('spotify');
      if (spotifyParam && parseSpotifyLink(spotifyParam)) {
        return { type: 'search', searchQuery: spotifyParam };
      }
    }
    return {
      type: 'home',
      filterTab: 'all',
    };
  });

  // User Auth State
  const [isLoggedIn, setIsLoggedIn] = useState(true);

  // Cached Offline Catalog Hydration
  const initialHomeCache = useMemo(() => loadCachedHomeCatalog(), []);
  const initialPodcastCache = useMemo(() => loadCachedPodcastCatalog(), []);
  const initialLibraryCache = useMemo(() => loadCachedUserLibrary(), []);

  // Live API Catalog State
  const [catalogTracks, setCatalogTracks] = useState<Track[]>(() => initialHomeCache?.tracks || []);
  const [freshTracks, setFreshTracks] = useState<Track[]>(() => initialHomeCache?.freshTracks || []);
  const [catalogArtists, setCatalogArtists] = useState<Artist[]>(() => initialHomeCache?.artists || []);
  const [catalogAlbums, setCatalogAlbums] = useState<Album[]>(() => initialHomeCache?.albums || []);
  const [apiPlaylists, setApiPlaylists] = useState<Playlist[]>(() => initialHomeCache?.playlists || []);
  const [customPlaylists, setCustomPlaylists] = useState<Playlist[]>(
    () => initialLibraryCache?.customPlaylists || []
  );
  const [recentlyPlayedTracks, setRecentlyPlayedTracks] = useState<Track[]>(
    () => initialLibraryCache?.recentlyPlayedTracks || []
  );
  const [isCatalogLoading, setIsCatalogLoading] = useState<boolean>(
    () => !initialHomeCache || initialHomeCache.tracks.length === 0
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Live Podcast Catalog State
  const [podcastEpisodes, setPodcastEpisodes] = useState<Track[]>(
    () => initialPodcastCache?.episodes || []
  );
  const [podcastShows, setPodcastShows] = useState<Artist[]>(
    () => initialPodcastCache?.shows || []
  );
  const [podcastPlaylists, setPodcastPlaylists] = useState<Playlist[]>(
    () => initialPodcastCache?.playlists || []
  );
  const [isPodcastsLoading, setIsPodcastsLoading] = useState<boolean>(
    () => !initialPodcastCache || initialPodcastCache.episodes.length === 0
  );
  const [podcastsError, setPodcastsError] = useState<string | null>(null);

  // Liked Tracks State
  const [likedTrackIds, setLikedTrackIds] = useState<Set<string>>(
    () => new Set(initialLibraryCache?.likedTrackIds || [])
  );
  const [likedTrackMap, setLikedTrackMap] = useState<Record<string, Track>>(
    () => initialLibraryCache?.likedTrackMap || {}
  );

  // Offline Downloads & Mode State (IndexedDB + Manual Offline Mode)
  const [downloadedEntries, setDownloadedEntries] = useState<DownloadedTrackEntry[]>([]);
  const [isDownloadsLoading, setIsDownloadsLoading] = useState<boolean>(true);
  const [isImportingLocal, setIsImportingLocal] = useState<boolean>(false);
  const [downloadingProgress, setDownloadingProgress] = useState<Record<string, number>>({});
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isManualOffline, setIsManualOffline] = useState<boolean>(() =>
    loadManualOfflinePreference()
  );
  const isOfflineMode = !isOnline || isManualOffline;

  // Active Playback State
  const [currentTrackList, setCurrentTrackList] = useState<Track[]>([]);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [volume, setVolume] = useState<number>(0.7);
  const [isShuffle, setIsShuffle] = useState<boolean>(false);
  const [shuffleQueue, setShuffleQueue] = useState<number[]>([]);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off');
  const [usingSynthFallback, setUsingSynthFallback] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);

  // UI Panels
  const [isRightDrawerOpen, setIsRightDrawerOpen] = useState<boolean>(false);
  const [isLyricsOpen, setIsLyricsOpen] = useState<boolean>(false);
  const [isFullPlayerOpen, setIsFullPlayerOpen] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [soundPreset, setSoundPreset] = useState<SoundPresetId>('studio');
  const [isLyricsLoading, setIsLyricsLoading] = useState<boolean>(false);
  const [lyricsInstrumentalMap, setLyricsInstrumentalMap] = useState<Record<string, boolean>>({});
  const [lyricsRetryNonce, setLyricsRetryNonce] = useState<number>(0);
  const [activeAudioDuration, setActiveAudioDuration] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const prefetchBufferRef = useRef<StreamPrefetchBuffer | null>(null);
  const playbackCandidatesRef = useRef<string[]>([]);
  const playbackCandidateIndexRef = useRef<number>(0);
  const candidateAttemptGenRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const volumeRef = useRef<number>(volume);
  const soundPresetRef = useRef<SoundPresetId>(soundPreset);
  const usingSynthFallbackRef = useRef<boolean>(usingSynthFallback);
  const repeatModeRef = useRef<'off' | 'all' | 'one'>(repeatMode);
  const isOfflineModeRef = useRef<boolean>(isOfflineMode);
  const downloadedTrackIdsRef = useRef<Set<string>>(new Set());
  const currentTrackIdRef = useRef<string | null>(null);
  const currentTrackRef = useRef<Track | null>(null);
  const pendingSeekRef = useRef<number>(0);
  const sameUrlRetryUsedRef = useRef<boolean>(false);
  const freshStreamRetryUsedRef = useRef<boolean>(false);
  const endedTrackIdRef = useRef<string | null>(null);
  const loadedMetadataTrackIdRef = useRef<string | null>(null);
  const expectedTrackDurationRef = useRef<number>(0);
  const handleNextRef = useRef<() => void>(() => {});
  const tryAdvanceCandidateRef = useRef<(savedTime: number) => void>(() => {});
  const evaluateStreamHealthRef = useRef<(forceRecoveryError?: boolean) => void>(() => {});
  const resetStreamHealthRef = useRef<() => void>(() => {});

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    soundPresetRef.current = soundPreset;
  }, [soundPreset]);

  useEffect(() => {
    usingSynthFallbackRef.current = usingSynthFallback;
  }, [usingSynthFallback]);

  useEffect(() => {
    repeatModeRef.current = repeatMode;
  }, [repeatMode]);

  useEffect(() => {
    isOfflineModeRef.current = isOfflineMode;
    if (isOfflineMode) {
      prefetchBufferRef.current?.reset();
    }
  }, [isOfflineMode]);

  const currentTrack = currentTrackList[currentTrackIndex] || catalogTracks[0] || null;
  currentTrackIdRef.current = currentTrack?.id || null;
  currentTrackRef.current = currentTrack;

  const activePlayerTrack = useMemo(() => {
    if (!currentTrack) return null;
    if (activeAudioDuration > 0 && activeAudioDuration !== currentTrack.duration) {
      return { ...currentTrack, duration: activeAudioDuration };
    }
    return currentTrack;
  }, [currentTrack, activeAudioDuration]);

  const recordPlayedTrack = useCallback((track: Track) => {
    setRecentlyPlayedTracks((prev) => [
      track,
      ...prev.filter((t) => t.id !== track.id),
    ].slice(0, 16));
  }, []);

  // Load initial catalog from Spotify API (skip cleanly when offline)
  const loadCatalog = useCallback(async () => {
    if (isOfflineMode) {
      setIsCatalogLoading(false);
      setCatalogError(null);
      return;
    }
    setIsCatalogLoading((prev) => prev && catalogTracks.length === 0);
    setCatalogError(null);
    try {
      const data = await getHomeCatalog();
      setCatalogTracks(data.tracks);
      setFreshTracks(data.freshTracks || []);
      setCatalogArtists(data.artists);
      setCatalogAlbums(data.albums);
      setApiPlaylists(data.playlists);
      saveCachedHomeCatalog({
        tracks: data.tracks,
        freshTracks: data.freshTracks || [],
        artists: data.artists,
        albums: data.albums,
        playlists: data.playlists,
      });

      if (data.tracks.length > 0) {
        const homeWarmPool = [
          ...data.tracks.slice(0, 12),
          ...(data.freshTracks || []).slice(0, 6),
        ];
        warmTrackStreams(homeWarmPool, { maxTotal: 18, batchSize: 6 });
        void resolveTrackStreamCandidates(data.tracks[0]);
        setCurrentTrackList((prev) => (prev.length === 0 ? data.tracks : prev));
        setLikedTrackIds((prev) => {
          if (prev.size > 0) return prev;
          const initialIds = data.tracks.slice(0, 4).map((t) => t.id);
          return new Set(initialIds);
        });
        setLikedTrackMap((prev) => {
          if (Object.keys(prev).length > 0) return prev;
          const map: Record<string, Track> = {};
          for (const t of data.tracks.slice(0, 4)) {
            map[t.id] = t;
          }
          return map;
        });
      }
    } catch (err) {
      if (catalogTracks.length === 0) {
        setCatalogError(
          err instanceof Error ? err.message : 'Unable to connect to Spotify API.'
        );
      }
    } finally {
      setIsCatalogLoading(false);
    }
  }, [isOfflineMode, catalogTracks.length]);

  const loadPodcasts = useCallback(async () => {
    if (isOfflineMode) {
      setIsPodcastsLoading(false);
      setPodcastsError(null);
      return;
    }
    setIsPodcastsLoading((prev) => prev && podcastEpisodes.length === 0);
    setPodcastsError(null);
    try {
      const data = await getPodcastCatalog();
      setPodcastEpisodes(data.episodes);
      setPodcastShows(data.shows);
      setPodcastPlaylists(data.playlists);
      saveCachedPodcastCatalog(data);
      if (data.episodes.length > 0) {
        warmTrackStreams(data.episodes.slice(0, 4));
      }
    } catch (err) {
      if (podcastEpisodes.length === 0) {
        setPodcastsError(
          err instanceof Error ? err.message : 'Unable to fetch podcasts.'
        );
      }
    } finally {
      setIsPodcastsLoading(false);
    }
  }, [isOfflineMode, podcastEpisodes.length]);

  useEffect(() => {
    if (!isOfflineMode) {
      void loadCatalog();
      void loadPodcasts();
    } else {
      setIsCatalogLoading(false);
      setIsPodcastsLoading(false);
    }
  }, [isOfflineMode]);

  // Persist user library (liked songs, custom playlists, recently played) for offline use
  useEffect(() => {
    saveCachedUserLibrary({
      likedTrackIds: Array.from(likedTrackIds),
      likedTrackMap,
      customPlaylists,
      recentlyPlayedTracks,
    });
  }, [likedTrackIds, likedTrackMap, customPlaylists, recentlyPlayedTracks]);

  const handleToggleManualOffline = useCallback(() => {
    setIsManualOffline((prev) => {
      const next = !prev;
      saveManualOfflinePreference(next);
      return next;
    });
  }, []);

  // Hydrate offline downloads from IndexedDB & monitor network connectivity
  useEffect(() => {
    let active = true;
    listDownloadedTracks()
      .then((items) => {
        if (!active) return;
        setDownloadedEntries(items);
        if (items.length > 0) {
          setCurrentTrackList((prev) =>
            prev.length === 0 ? items.map((i) => i.track) : prev
          );
        }
      })
      .finally(() => {
        if (active) setIsDownloadsLoading(false);
      });

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const downloadedTrackIds = useMemo(
    () => new Set(downloadedEntries.map((e) => e.id)),
    [downloadedEntries]
  );
  downloadedTrackIdsRef.current = downloadedTrackIds;

  // Build Liked Songs playlist dynamically
  const likedPlaylist: Playlist = useMemo(() => {
    const tracks = Array.from(likedTrackIds)
      .map(
        (id) =>
          likedTrackMap[id] ||
          catalogTracks.find((t) => t.id === id) ||
          freshTracks.find((t) => t.id === id) ||
          podcastEpisodes.find((t) => t.id === id)
      )
      .filter((t): t is Track => Boolean(t));

    return {
      id: 'playlist-liked',
      title: 'Liked Songs',
      description: 'Your saved favorite tracks.',
      coverUrl: tracks[0]?.coverUrl || DEFAULT_COVER_SVG,
      fallbackCoverUrl: tracks[0]?.fallbackCoverUrl,
      owner: 'Alex',
      followers: `${tracks.length} songs`,
      tracks,
      isPinned: true,
    };
  }, [likedTrackIds, likedTrackMap, catalogTracks, freshTracks, podcastEpisodes]);

  const allPlaylists = useMemo(
    () => [likedPlaylist, ...customPlaylists, ...apiPlaylists, ...podcastPlaylists],
    [likedPlaylist, customPlaylists, apiPlaylists, podcastPlaylists]
  );

  const allArtists = useMemo(
    () => [...catalogArtists, ...podcastShows],
    [catalogArtists, podcastShows]
  );

  // Enrich active track with live synced lyrics & stream details when online
  useEffect(() => {
    let active = true;
    if (
      !currentTrack?.id ||
      isOfflineMode ||
      currentTrack.quality === 'Local File' ||
      currentTrack.quality === 'Spotify Podcast' ||
      currentTrack.streamUrl?.includes('type=episode')
    ) {
      setIsLyricsLoading(false);
      return;
    }

    const trackId = currentTrack.id;
    const needsLyrics =
      !(currentTrack.syncedLyrics && currentTrack.syncedLyrics.length > 0) &&
      !(currentTrack.lyrics && currentTrack.lyrics.length > 0);

    if (needsLyrics) {
      setIsLyricsLoading(true);
      getTrackLyrics(currentTrack)
        .then((res) => {
          if (!active) return;
          if (res.instrumental) {
            setLyricsInstrumentalMap((prev) => ({ ...prev, [trackId]: true }));
          }
          if (res.syncedLyrics.length > 0 || res.lyrics.length > 0) {
            setCurrentTrackList((prev) =>
              prev.map((t) =>
                t.id === trackId
                  ? {
                      ...t,
                      syncedLyrics:
                        res.syncedLyrics.length > 0 ? res.syncedLyrics : t.syncedLyrics,
                      lyrics: res.lyrics.length > 0 ? res.lyrics : t.lyrics,
                    }
                  : t
              )
            );
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setIsLyricsLoading(false);
        });
    } else {
      setIsLyricsLoading(false);
    }

    if (!currentTrack.syncedLyrics) {
      getTrackDetails(trackId)
        .then((details) => {
          if (!active || !details) return;
          setCurrentTrackList((prev) =>
            prev.map((t) =>
              t.id === details.id
                ? {
                    ...t,
                    syncedLyrics: t.syncedLyrics || details.syncedLyrics,
                    lyrics: t.lyrics || details.lyrics,
                    dnaSummary: details.dnaSummary || t.dnaSummary,
                    streamUrl: details.streamUrl || t.streamUrl,
                    fallbackStreamUrl: details.fallbackStreamUrl || t.fallbackStreamUrl,
                    duration:
                      loadedMetadataTrackIdRef.current === details.id
                        ? t.duration
                        : details.duration || t.duration,
                  }
                : t
            )
          );
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [currentTrack?.id, isOfflineMode, lyricsRetryNonce]);

  // Close page-blocking overlays when navigating or typing in search
  useEffect(() => {
    setIsLyricsOpen(false);
    setIsFullPlayerOpen(false);
    setIsMobileMenuOpen(false);
  }, [viewState.type, viewState.id, viewState.searchQuery]);

  // Manage HTML5 <audio> element lifecycle + adaptive fallback pre-fetch buffer
  useEffect(() => {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audioRef.current = audio;

    const prefetchBuffer = new StreamPrefetchBuffer({
      maxFallbackCount: STREAM_PREFETCH_DEFAULTS.fallbackCount,
    });
    prefetchBufferRef.current = prefetchBuffer;

    let stallTimestamps: number[] = [];
    let stallStartedAt: number | null = null;
    let loadStartedAt: number | null = null;
    let hasReachedCanPlay = false;
    let lastProgressCheckAt = 0;
    let startupCheckTimer: number | null = null;
    let startupWatchdogTimer: number | null = null;
    let prolongedStallTimer: number | null = null;

    const clearHealthTimers = () => {
      if (startupCheckTimer !== null) {
        window.clearTimeout(startupCheckTimer);
        startupCheckTimer = null;
      }
      if (startupWatchdogTimer !== null) {
        window.clearTimeout(startupWatchdogTimer);
        startupWatchdogTimer = null;
      }
      if (prolongedStallTimer !== null) {
        window.clearTimeout(prolongedStallTimer);
        prolongedStallTimer = null;
      }
    };

    const resetHealthState = () => {
      clearHealthTimers();
      stallTimestamps = [];
      stallStartedAt = null;
      loadStartedAt = null;
      hasReachedCanPlay = false;
      lastProgressCheckAt = 0;
    };

    const evaluateAndPrefetchFallbacks = (forceRecoveryError = false) => {
      const now = Date.now();
      stallTimestamps = pruneStallTimestamps(stallTimestamps, now);
      const assessment = evaluateStreamInstability({
        activeUrl: audio.getAttribute('src'),
        isPlaying: isPlayingRef.current,
        isOffline: isOfflineModeRef.current,
        usingSynthFallback: usingSynthFallbackRef.current,
        currentTime: audio.currentTime,
        duration: audio.duration,
        readyState: audio.readyState,
        bufferedRanges: extractTimeRanges(audio.buffered),
        recentStallTimestamps: stallTimestamps,
        stallStartedAt,
        loadStartedAt,
        hasReachedCanPlay,
        hasRecoveryError: forceRecoveryError,
        now,
      });

      if (assessment.unstable) {
        prefetchBuffer.prefetchNextCandidates(
          playbackCandidatesRef.current,
          playbackCandidateIndexRef.current,
          STREAM_PREFETCH_DEFAULTS.fallbackCount
        );
      }
    };

    const onLoadStart = () => {
      clearHealthTimers();
      hasReachedCanPlay = false;
      stallStartedAt = null;
      loadStartedAt = Date.now();

      if (audio.getAttribute('src')) {
        if (isPlayingRef.current) {
          setIsBuffering(true);
        }
        startupCheckTimer = window.setTimeout(() => {
          startupCheckTimer = null;
          if (!hasReachedCanPlay && isPlayingRef.current) {
            evaluateAndPrefetchFallbacks(false);
          }
        }, STREAM_PREFETCH_DEFAULTS.slowStartupMs);

        // Give local full-track stream resolvers (/gd, /sc) enough headroom (9.5s) to finish
        // upstream resolution/stitching without prematurely failing over to 30s previews.
        const currentSrcAttr = audio.getAttribute('src') || '';
        const watchdogMs =
          currentSrcAttr.startsWith('/api/spotify/stream/gd') ||
          currentSrcAttr.startsWith('/api/spotify/stream/sc')
            ? 9500
            : 5500;
        startupWatchdogTimer = window.setTimeout(() => {
          startupWatchdogTimer = null;
          if (!hasReachedCanPlay && isPlayingRef.current && audio.readyState < 2 && audio.getAttribute('src')) {
            evaluateAndPrefetchFallbacks(true);
            tryAdvanceCandidateRef.current(0);
          }
        }, watchdogMs);
      }
    };

    const onStreamReady = () => {
      hasReachedCanPlay = true;
      stallStartedAt = null;
      setIsBuffering(false);
      clearHealthTimers();
    };

    const onStreamPlaying = () => {
      stallStartedAt = null;
      setIsBuffering(false);
      if (prolongedStallTimer !== null) {
        window.clearTimeout(prolongedStallTimer);
        prolongedStallTimer = null;
      }
    };

    const onStreamInstabilityEvent = () => {
      if (!audio.getAttribute('src') || !isPlayingRef.current) return;
      setIsBuffering(true);
      const now = Date.now();
      stallTimestamps = [...pruneStallTimestamps(stallTimestamps, now), now];
      if (stallStartedAt === null) {
        stallStartedAt = now;
      }

      // Immediately pre-load next 2 fallback candidates if repeated stalls threshold is crossed
      evaluateAndPrefetchFallbacks(false);

      // Schedule prolonged-stall check so a single sustained freeze also triggers fallback pre-loading
      if (prolongedStallTimer === null) {
        prolongedStallTimer = window.setTimeout(() => {
          prolongedStallTimer = null;
          if (stallStartedAt !== null && isPlayingRef.current) {
            evaluateAndPrefetchFallbacks(false);
          }
        }, STREAM_PREFETCH_DEFAULTS.prolongedStallMs);
      }
    };

    const onBufferHealthTick = () => {
      const now = Date.now();
      if (now - lastProgressCheckAt < 1000) return;
      lastProgressCheckAt = now;
      evaluateAndPrefetchFallbacks(false);
    };

    evaluateStreamHealthRef.current = evaluateAndPrefetchFallbacks;
    resetStreamHealthRef.current = resetHealthState;

    audio.addEventListener('loadstart', onLoadStart);
    audio.addEventListener('canplay', onStreamReady);
    audio.addEventListener('canplaythrough', onStreamReady);
    audio.addEventListener('playing', onStreamPlaying);
    audio.addEventListener('waiting', onStreamInstabilityEvent);
    audio.addEventListener('stalled', onStreamInstabilityEvent);
    audio.addEventListener('progress', onBufferHealthTick);
    audio.addEventListener('timeupdate', onBufferHealthTick);

    return () => {
      clearHealthTimers();
      audio.removeEventListener('loadstart', onLoadStart);
      audio.removeEventListener('canplay', onStreamReady);
      audio.removeEventListener('canplaythrough', onStreamReady);
      audio.removeEventListener('playing', onStreamPlaying);
      audio.removeEventListener('waiting', onStreamInstabilityEvent);
      audio.removeEventListener('stalled', onStreamInstabilityEvent);
      audio.removeEventListener('progress', onBufferHealthTick);
      audio.removeEventListener('timeupdate', onBufferHealthTick);
      prefetchBuffer.dispose();
      prefetchBufferRef.current = null;
      audio.pause();
      audio.removeAttribute('src');
      soundEngine.stop();
    };
  }, []);

  // Load new track source when track ID changes (prefer pre-resolved direct CDN URLs)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;

    let cancelled = false;
    candidateAttemptGenRef.current += 1;
    playbackCandidatesRef.current = [];
    playbackCandidateIndexRef.current = 0;
    pendingSeekRef.current = 0;
    sameUrlRetryUsedRef.current = false;
    freshStreamRetryUsedRef.current = false;
    endedTrackIdRef.current = null;
    loadedMetadataTrackIdRef.current = null;
    expectedTrackDurationRef.current =
      typeof currentTrack.duration === 'number' && Number.isFinite(currentTrack.duration)
        ? currentTrack.duration
        : 0;
    setActiveAudioDuration(0);
    prefetchBufferRef.current?.reset();
    clearIntentAudioPreload();
    resetStreamHealthRef.current();
    setUsingSynthFallback(false);
    soundEngine.stop();

    // Immediately silence and clear previous track so rapid track switches never bleed old audio
    audio.pause();
    audio.removeAttribute('src');
    audio.load();

    const tryCandidateAt = (idx: number) => {
      if (cancelled) return;
      const list = playbackCandidatesRef.current;
      const src = list[idx];
      if (!src) {
        setIsBuffering(false);
        if (isOfflineModeRef.current) {
          setUsingSynthFallback(true);
        } else {
          setIsPlaying(false);
        }
        return;
      }
      const attemptGen = ++candidateAttemptGenRef.current;
      playbackCandidateIndexRef.current = idx;
      setActiveAudioDuration(0);
      prefetchBufferRef.current?.releaseUrl(src);
      audio.src = src;
      try {
        audio.currentTime = 0;
      } catch {
        // ignore if metadata not yet loaded
      }
      setCurrentTime(0);
      audio.volume = volumeRef.current;
      if (isPlayingRef.current) {
        setIsBuffering(true);
        audioEnhancer.attachAudioElement(audio);
        audioEnhancer.setPreset(soundPresetRef.current);
        audio.play().catch((err) => {
          if (
            cancelled ||
            err?.name === 'AbortError' ||
            candidateAttemptGenRef.current !== attemptGen
          ) {
            return;
          }
          evaluateStreamHealthRef.current(true);
          if (idx + 1 < list.length) {
            tryCandidateAt(idx + 1);
          } else {
            tryAdvanceCandidateRef.current(0);
          }
        });
      }
    };

    const startPlaybackFlow = async () => {
      // 1. Check local IndexedDB offline download ONLY if known downloaded or offline
      //    (skips unnecessary IndexedDB round-trip on every online track click)
      if (downloadedTrackIdsRef.current.has(currentTrack.id) || isOfflineModeRef.current) {
        const offlineBlobUrl = await getOfflineAudioUrl(currentTrack.id);
        if (cancelled) return;
        if (offlineBlobUrl) {
          playbackCandidatesRef.current = [offlineBlobUrl];
          tryCandidateAt(0);
          return;
        }
      }

      // 2. If strictly offline, skip network candidate calls cleanly
      if (isOfflineMode) {
        const cachedOnly = getCachedTrackStreamCandidates(currentTrack.id, {
          expectedDurationSec: currentTrack.duration,
          allowPreviewOnly: true,
        });
        playbackCandidatesRef.current = cachedOnly;
        if (cachedOnly.length > 0) {
          tryCandidateAt(0);
        } else {
          setIsBuffering(false);
          setUsingSynthFallback(true);
        }
        return;
      }

      // 3. Use online cached candidates ONLY if they are fresh and contain a full-length stream
      //    (for >=60s tracks); otherwise resolve fresh full-length candidates first.
      const cachedList = getCachedTrackStreamCandidates(currentTrack.id, {
        expectedDurationSec: currentTrack.duration,
        allowPreviewOnly: false,
      });
      if (cachedList.length > 0) {
        playbackCandidatesRef.current = cachedList;
        tryCandidateAt(0);
        return;
      }

      if (isPlayingRef.current) {
        setIsBuffering(true);
      }
      const needsPreviewUpgrade = hasOnlyPreviewCachedCandidates(currentTrack.id);
      const resolvedList = await resolveTrackStreamCandidates(currentTrack, {
        forceRefresh: needsPreviewUpgrade,
      }).catch(() => []);
      if (cancelled) return;
      const fallbackList = orderAndFilterStreamCandidates([
        ...resolvedList,
        currentTrack.streamUrl,
        currentTrack.fallbackStreamUrl,
      ]);
      playbackCandidatesRef.current = fallbackList;
      if (fallbackList.length > 0) {
        tryCandidateAt(0);
      } else {
        setIsBuffering(false);
        setIsPlaying(false);
      }
    };

    void startPlaybackFlow();

    if (!isOfflineMode) {
      const upcoming = selectUpcomingQueueTracks(currentTrackList, currentTrackIndex, 4);
      if (upcoming.length > 0) {
        warmTrackStreams(upcoming, { maxTotal: 4, batchSize: 4 });
      }
    }

    return () => {
      cancelled = true;
      candidateAttemptGenRef.current += 1;
    };
  }, [currentTrack?.id]);

  // Sync play/pause state with audio element or synth fallback
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;

    if (usingSynthFallback) {
      setIsBuffering(false);
      if (isPlaying) {
        soundEngine.playTrack(currentTrack.id);
      } else {
        soundEngine.stop();
      }
      return;
    }

    if (isPlaying) {
      audioEnhancer.attachAudioElement(audio);
      audioEnhancer.setPreset(soundPresetRef.current);
      if (audio.paused && audio.getAttribute('src')) {
        if (audio.readyState < 3) {
          setIsBuffering(true);
        }
        const attemptGen = candidateAttemptGenRef.current;
        audio.play().catch((err) => {
          if (err?.name !== 'AbortError' && candidateAttemptGenRef.current === attemptGen) {
            tryAdvanceCandidateRef.current(0);
          }
        });
      }
    } else {
      setIsBuffering(false);
      audio.pause();
      soundEngine.stop();
    }
  }, [isPlaying, usingSynthFallback, currentTrack?.id]);

  // Sync audio enhancer preset
  useEffect(() => {
    audioEnhancer.setPreset(soundPreset);
  }, [soundPreset]);

  // Sync volume
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
    soundEngine.setVolume(volume);
  }, [volume]);

  const handleNext = useCallback(() => {
    if (currentTrackList.length === 0) return;
    const nextIdx = getNextTrackIndex(
      currentTrackIndex,
      currentTrackList.length,
      isShuffle,
      shuffleQueue
    );
    const nextItem = currentTrackList[nextIdx];
    if (nextItem) recordPlayedTrack(nextItem);
    setCurrentTrackIndex(nextIdx);
    setCurrentTime(0);
    setIsPlaying(true);
  }, [currentTrackIndex, currentTrackList, isShuffle, shuffleQueue, recordPlayedTrack]);

  handleNextRef.current = handleNext;

  const handlePrevious = useCallback(() => {
    if (currentTrackList.length === 0) return;
    if (currentTime > 3) {
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
      }
      setCurrentTime(0);
      return;
    }
    const prevIdx = getPreviousTrackIndex(
      currentTrackIndex,
      currentTrackList.length,
      isShuffle,
      shuffleQueue
    );
    const prevItem = currentTrackList[prevIdx];
    if (prevItem) recordPlayedTrack(prevItem);
    setCurrentTrackIndex(prevIdx);
    setCurrentTime(0);
    setIsPlaying(true);
  }, [currentTime, currentTrackIndex, currentTrackList, isShuffle, shuffleQueue, recordPlayedTrack]);

  // Attach HTMLAudio events once using refs to avoid listener teardown mid-song
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const tryAdvanceCandidate = (savedTime: number) => {
      const list = playbackCandidatesRef.current;
      const nextCandidateIdx = playbackCandidateIndexRef.current + 1;
      if (nextCandidateIdx < list.length) {
        const attemptGen = ++candidateAttemptGenRef.current;
        sameUrlRetryUsedRef.current = false;
        playbackCandidateIndexRef.current = nextCandidateIdx;
        setActiveAudioDuration(0);
        const promotedUrl = list[nextCandidateIdx];
        pendingSeekRef.current = computeCandidateFailoverSeekTime(savedTime, promotedUrl);
        prefetchBufferRef.current?.releaseUrl(promotedUrl);
        audio.src = promotedUrl;
        // Keep the next two fallback candidates pre-loaded after failover
        evaluateStreamHealthRef.current(true);
        if (isPlayingRef.current) {
          audio.play().catch((err) => {
            if (err?.name !== 'AbortError' && candidateAttemptGenRef.current === attemptGen) {
              tryAdvanceCandidate(savedTime);
            }
          });
        }
      } else if (!isOfflineModeRef.current && !freshStreamRetryUsedRef.current && currentTrackRef.current) {
        // Evict stale cached stream candidates and try one fresh resolution before giving up
        const failedTrack = currentTrackRef.current;
        const failedTrackId = failedTrack.id;
        const triedSet = new Set(list);
        candidateAttemptGenRef.current += 1;
        freshStreamRetryUsedRef.current = true;
        invalidateCachedTrackStream(failedTrackId);
        void resolveTrackStreamCandidates(failedTrack, { forceRefresh: true })
          .then((freshList) => {
            if (currentTrackIdRef.current !== failedTrackId) return;
            const novel = orderAndFilterStreamCandidates(freshList).filter((u) => !triedSet.has(u));
            if (novel.length > 0) {
              const startIdx = playbackCandidatesRef.current.length;
              playbackCandidatesRef.current = [...playbackCandidatesRef.current, ...novel];
              playbackCandidateIndexRef.current = startIdx - 1;
              tryAdvanceCandidate(savedTime);
            } else {
              setIsPlaying(false);
            }
          })
          .catch(() => {
            if (currentTrackIdRef.current === failedTrackId) {
              setIsPlaying(false);
            }
          });
      } else if (isOfflineModeRef.current) {
        setUsingSynthFallback(true);
      } else {
        setIsPlaying(false);
      }
    };

    tryAdvanceCandidateRef.current = tryAdvanceCandidate;

    const syncAudioDurationMetadata = () => {
      const actualDur = Number.isFinite(audio.duration) && audio.duration > 1
        ? Math.round(audio.duration)
        : 0;
      const tid = currentTrackIdRef.current;
      const activeSrc = audio.getAttribute('src');

      // If an allegedly full-length stream (GD Studio / SoundCloud / Saavn) delivers truncated metadata
      // (e.g. 10s-90s on a 3-4 minute song), reject and recover immediately instead of playing half a song.
      if (
        actualDur > 0 &&
        activeSrc &&
        isTruncatedFullStreamMetadata(actualDur, expectedTrackDurationRef.current, activeSrc)
      ) {
        evaluateStreamHealthRef.current(true);
        if (!sameUrlRetryUsedRef.current) {
          const attemptGen = ++candidateAttemptGenRef.current;
          sameUrlRetryUsedRef.current = true;
          const sep = activeSrc.includes('?') ? '&' : '?';
          audio.src = `${activeSrc}${sep}_retry=${Date.now()}`;
          audio.load();
          if (isPlayingRef.current) {
            audio.play().catch((err) => {
              if (err?.name !== 'AbortError' && candidateAttemptGenRef.current === attemptGen) {
                tryAdvanceCandidate(0);
              }
            });
          }
          return;
        }
        if (tid) {
          invalidateCachedTrackStream(tid);
        }
        tryAdvanceCandidate(0);
        return;
      }

      if (actualDur > 0 && tid) {
        loadedMetadataTrackIdRef.current = tid;
        setActiveAudioDuration(actualDur);
        if (shouldSyncTrackCatalogDuration(actualDur, expectedTrackDurationRef.current, activeSrc)) {
          setCurrentTrackList((prev) =>
            prev.map((t) =>
              t.id === tid && Math.abs(t.duration - actualDur) >= 2
                ? { ...t, duration: actualDur }
                : t
            )
          );
        }
      }

      if (pendingSeekRef.current > 0) {
        const targetSeek = pendingSeekRef.current;
        pendingSeekRef.current = 0;
        if (actualDur > targetSeek + 4) {
          try {
            audio.currentTime = targetSeek;
            setCurrentTime(targetSeek);
          } catch {
            // ignore seek error on non-seekable streams
          }
        }
      }
    };

    const onLoadedMetadata = () => {
      syncAudioDurationMetadata();
    };

    const onDurationChange = () => {
      syncAudioDurationMetadata();
    };

    const onTimeUpdate = () => {
      if (!usingSynthFallbackRef.current) {
        setCurrentTime(Math.floor(audio.currentTime));
      }
    };

    const onEnded = () => {
      const dur = audio.duration;
      const cur = audio.currentTime;
      const activeSrc = audio.getAttribute('src');

      const endDecision = evaluatePrematureStreamEnd({
        currentTimeSec: cur,
        audioDurationSec: dur,
        expectedDurationSec: expectedTrackDurationRef.current,
        activeUrl: activeSrc,
      });

      // Recover if a full-length remote stream ended abnormally early mid-file or half-fetched
      if (endDecision === 'recover-premature-end' && activeSrc) {
        const savedTime = Math.floor(cur);
        if (!sameUrlRetryUsedRef.current) {
          const attemptGen = ++candidateAttemptGenRef.current;
          sameUrlRetryUsedRef.current = true;
          pendingSeekRef.current = savedTime;
          evaluateStreamHealthRef.current(true);
          audio.load();
          if (isPlayingRef.current) {
            audio.play().catch((err) => {
              if (err?.name !== 'AbortError' && candidateAttemptGenRef.current === attemptGen) {
                tryAdvanceCandidate(savedTime);
              }
            });
          }
          return;
        }

        const hasMoreCandidates =
          playbackCandidateIndexRef.current + 1 < playbackCandidatesRef.current.length ||
          (!isOfflineModeRef.current && !freshStreamRetryUsedRef.current);
        if (hasMoreCandidates) {
          evaluateStreamHealthRef.current(true);
          tryAdvanceCandidate(savedTime);
          return;
        }
      }

      const tid = currentTrackIdRef.current;
      if (tid && endedTrackIdRef.current === tid) {
        return;
      }
      endedTrackIdRef.current = tid;

      if (repeatModeRef.current === 'one') {
        endedTrackIdRef.current = null;
        audio.currentTime = 0;
        setCurrentTime(0);
        audio.play().catch(() => {});
      } else {
        handleNextRef.current();
      }
    };

    const onError = () => {
      const currentSrc = audio.getAttribute('src');
      if (!currentSrc) return;
      const savedTime = audio.currentTime > 4 ? Math.floor(audio.currentTime) : 0;

      // Stream failed — immediately pre-load the next two fallback candidates
      evaluateStreamHealthRef.current(true);

      if (savedTime > 4 && !sameUrlRetryUsedRef.current) {
        const attemptGen = ++candidateAttemptGenRef.current;
        sameUrlRetryUsedRef.current = true;
        pendingSeekRef.current = savedTime;
        audio.src = currentSrc;
        audio.load();
        if (isPlayingRef.current) {
          audio.play().catch((err) => {
            if (err?.name !== 'AbortError' && candidateAttemptGenRef.current === attemptGen) {
              tryAdvanceCandidate(savedTime);
            }
          });
        }
        return;
      }

      tryAdvanceCandidate(savedTime);
    };

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, []);

  // Timer fallback only if synth fallback is active
  useEffect(() => {
    if (!usingSynthFallback || !isPlaying || !currentTrack) return;
    const interval = window.setInterval(() => {
      setCurrentTime((prev) => {
        if (prev >= currentTrack.duration) {
          if (repeatMode === 'one') return 0;
          handleNext();
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [usingSynthFallback, isPlaying, currentTrack, repeatMode, handleNext]);

  const handlePlayTrack = (track: Track, newCollection?: Track[]) => {
    if (currentTrack?.id === track.id) {
      if (!isPlaying) {
        recordPlayedTrack(track);
      }
      setIsPlaying((prev) => !prev);
      return;
    }
    const listToUse = newCollection && newCollection.length > 0 ? newCollection : currentTrackList;
    const index = listToUse.findIndex((t) => t.id === track.id);
    if (index !== -1) {
      setCurrentTrackList(listToUse);
      setCurrentTrackIndex(index);
      setCurrentTime(0);
      setIsPlaying(true);
    } else {
      setCurrentTrackList([track, ...listToUse]);
      setCurrentTrackIndex(0);
      setCurrentTime(0);
      setIsPlaying(true);
    }
    recordPlayedTrack(track);
  };

  const handlePlayCollection = (collectionTracks: Track[]) => {
    if (collectionTracks.length === 0) return;
    const isAlreadyPlayingCollection =
      isPlaying && collectionTracks.some((t) => t.id === currentTrack?.id);
    if (isAlreadyPlayingCollection) {
      setIsPlaying(false);
      return;
    }
    setCurrentTrackList(collectionTracks);
    setCurrentTrackIndex(0);
    setCurrentTime(0);
    setIsPlaying(true);
    recordPlayedTrack(collectionTracks[0]);
  };

  const handlePlayPlaylist = async (playlist: Playlist) => {
    if (playlist.tracks.length > 0) {
      handlePlayCollection(playlist.tracks);
      return;
    }
    try {
      const details = await getPlaylistDetails(playlist.id, playlist.title);
      if (details && details.tracks.length > 0) {
        handlePlayCollection(details.tracks);
      }
    } catch {
      // ignore transient failure
    }
  };

  const handlePlayAlbum = async (album: Album) => {
    if (album.tracks.length > 0) {
      handlePlayCollection(album.tracks);
      return;
    }
    const details = await getAlbumDetails(album.id);
    if (details && details.tracks.length > 0) {
      handlePlayCollection(details.tracks);
    }
  };

  const handlePlayArtist = async (artist: Artist) => {
    if (artist.topTracks.length > 0) {
      handlePlayCollection(artist.topTracks);
      return;
    }
    const details = await getArtistDetails(artist.id);
    if (details && details.topTracks.length > 0) {
      handlePlayCollection(details.topTracks);
    }
  };

  const handlePlayPause = () => {
    if (!currentTrack) return;
    if (!isPlaying) {
      recordPlayedTrack(currentTrack);
    }
    setIsPlaying((prev) => !prev);
  };

  const handleSeek = (newTime: number) => {
    setCurrentTime(newTime);
    if (audioRef.current && !usingSynthFallback) {
      audioRef.current.currentTime = newTime;
    }
  };

  const handleToggleShuffle = () => {
    const nextState = !isShuffle;
    setIsShuffle(nextState);
    if (nextState) {
      setShuffleQueue(
        generateShuffleIndices(currentTrackList.length, currentTrackIndex)
      );
    }
  };

  const handleCycleRepeat = () => {
    if (repeatMode === 'off') setRepeatMode('all');
    else if (repeatMode === 'all') setRepeatMode('one');
    else setRepeatMode('off');
  };

  const handleToggleLike = (trackId: string) => {
    const trackObj =
      currentTrackList.find((t) => t.id === trackId) ||
      catalogTracks.find((t) => t.id === trackId) ||
      freshTracks.find((t) => t.id === trackId) ||
      podcastEpisodes.find((t) => t.id === trackId) ||
      currentTrack;

    setLikedTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });

    if (trackObj && trackObj.id === trackId) {
      setLikedTrackMap((prev) => ({
        ...prev,
        [trackId]: trackObj,
      }));
    }
  };

  const handleCreatePlaylist = (title: string, description: string) => {
    const seedTracks = catalogTracks.slice(0, 3);
    const newPlaylist: Playlist = {
      id: `playlist-custom-${Date.now()}`,
      title,
      description: description || 'Playlist created by you',
      coverUrl: seedTracks[0]?.coverUrl || DEFAULT_COVER_SVG,
      fallbackCoverUrl: seedTracks[0]?.fallbackCoverUrl,
      owner: 'Alex',
      followers: `${seedTracks.length} songs`,
      tracks: seedTracks,
      isCustom: true,
    };
    setCustomPlaylists((prev) => [newPlaylist, ...prev]);
    setViewState({ type: 'playlist', id: newPlaylist.id });
  };

  const handleDownloadTrack = useCallback(
    async (track: Track) => {
      if (!track?.id) return;
      if (downloadedTrackIds.has(track.id)) return;
      if (typeof downloadingProgress[track.id] === 'number') return;

      setDownloadingProgress((prev) => ({ ...prev, [track.id]: 5 }));
      try {
        const entry = await downloadTrackForOffline(track, (pct) => {
          setDownloadingProgress((prev) => ({ ...prev, [track.id]: pct }));
        });
        setDownloadedEntries((prev) => [
          entry,
          ...prev.filter((item) => item.id !== entry.id),
        ]);
      } catch {
        // leave downloadable again on failure
      } finally {
        setDownloadingProgress((prev) => {
          const next = { ...prev };
          delete next[track.id];
          return next;
        });
      }
    },
    [downloadedTrackIds, downloadingProgress]
  );

  const handleRemoveDownload = useCallback(async (trackId: string) => {
    await removeDownloadedTrack(trackId);
    setDownloadedEntries((prev) => prev.filter((item) => item.id !== trackId));
  }, []);

  const handleClearAllDownloads = useCallback(async () => {
    await clearDownloadedTracks();
    setDownloadedEntries([]);
  }, []);

  const handleImportLocalFiles = useCallback(async (files: FileList | File[]): Promise<number> => {
    setIsImportingLocal(true);
    try {
      const imported = await importLocalAudioFiles(files);
      if (imported.length > 0) {
        setDownloadedEntries((prev) => [...imported, ...prev]);
        setCurrentTrackList((prev) =>
          prev.length === 0 ? imported.map((item) => item.track) : prev
        );
      }
      return imported.length;
    } finally {
      setIsImportingLocal(false);
    }
  }, []);

  const handleShufflePlayOffline = useCallback(
    (tracksToShuffle: Track[]) => {
      if (tracksToShuffle.length === 0) return;
      const shuffled = [...tracksToShuffle].sort(() => Math.random() - 0.5);
      setIsShuffle(true);
      handlePlayCollection(shuffled);
    },
    []
  );

  // Global keyboard shortcuts & priority-ordered Escape overlay dismissal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isCreateModalOpen) {
          e.preventDefault();
          setIsCreateModalOpen(false);
          return;
        }
        if (isFullPlayerOpen) {
          e.preventDefault();
          setIsFullPlayerOpen(false);
          return;
        }
        if (isLyricsOpen) {
          e.preventDefault();
          setIsLyricsOpen(false);
          return;
        }
        if (isMobileMenuOpen) {
          e.preventDefault();
          setIsMobileMenuOpen(false);
          return;
        }
        if (isRightDrawerOpen) {
          e.preventDefault();
          setIsRightDrawerOpen(false);
          return;
        }
        return;
      }

      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowRight' && (e.metaKey || e.ctrlKey)) {
        handleNext();
      } else if (e.code === 'ArrowLeft' && (e.metaKey || e.ctrlKey)) {
        handlePrevious();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleNext,
    handlePrevious,
    isCreateModalOpen,
    isFullPlayerOpen,
    isLyricsOpen,
    isMobileMenuOpen,
    isRightDrawerOpen,
  ]);

  const nextTrackIndex =
    currentTrackList.length > 0
      ? (currentTrackIndex + 1) % currentTrackList.length
      : 0;
  const nextTrack = currentTrackList[nextTrackIndex] || null;

  // Pre-resolve and warm the upcoming track stream so Skip Next starts instantly
  useEffect(() => {
    if (!nextTrack || isOfflineMode || nextTrack.quality === 'Local File') {
      return;
    }
    void resolveTrackStreamCandidates(nextTrack);
    if (!isPlaying) return;
    const warmTimer = window.setTimeout(() => {
      prefetchTrackOnIntent(nextTrack);
    }, 1200);
    return () => window.clearTimeout(warmTimer);
  }, [nextTrack?.id, isOfflineMode, isPlaying]);

  const offlineStatus = useMemo(
    () => getOfflineStatusSummary(isOnline, isManualOffline, downloadedEntries.length),
    [isOnline, isManualOffline, downloadedEntries.length]
  );

  const localSearchCatalog = useMemo(
    () => ({
      tracks: catalogTracks,
      artists: allArtists,
      albums: catalogAlbums,
      playlists: allPlaylists,
    }),
    [catalogTracks, allArtists, catalogAlbums, allPlaylists]
  );

  const openLyricsOverlay = useCallback(() => {
    setIsFullPlayerOpen(false);
    setIsMobileMenuOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsRightDrawerOpen(false);
    }
    setIsLyricsOpen(true);
  }, []);

  const toggleLyricsOverlay = useCallback(() => {
    setIsFullPlayerOpen(false);
    setIsMobileMenuOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsRightDrawerOpen(false);
    }
    setIsLyricsOpen((prev) => !prev);
  }, []);

  const openFullPlayerOverlay = useCallback(() => {
    setIsLyricsOpen(false);
    setIsMobileMenuOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsRightDrawerOpen(false);
    }
    setIsFullPlayerOpen(true);
  }, []);

  const openCreatePlaylistModal = useCallback(() => {
    setIsMobileMenuOpen(false);
    setIsCreateModalOpen(true);
  }, []);

  return (
    <div className="flex flex-col h-[100dvh] w-screen overflow-hidden bg-[#090C0E] text-[#F4F6F7]">
      {/* Upper Shell: Full-Height Sidebar + Right Workspace (Header + Content + Drawer) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          playlists={allPlaylists}
          artists={allArtists}
          likedCount={likedTrackIds.size}
          downloadedCount={downloadedEntries.length}
          viewState={viewState}
          setViewState={setViewState}
          onCreatePlaylist={openCreatePlaylistModal}
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          isOfflineMode={isOfflineMode}
        />

        <div className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[#090C0E]">
          {/* Subtle Ambient Studio Glow Wash */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[360px] overflow-hidden z-0"
          >
            {currentTrack?.coverUrl ? (
              <img
                src={currentTrack.coverUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover scale-125 blur-[110px] opacity-[0.14] saturate-150 transition-opacity duration-700"
              />
            ) : (
              <div
                className="w-full h-full opacity-50"
                style={{
                  background:
                    'radial-gradient(ellipse 70% 80% at 30% 0%, rgba(72,217,144,0.09) 0%, transparent 70%)',
                }}
              />
            )}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(9,12,14,0.35) 0%, rgba(9,12,14,0.88) 65%, #090C0E 100%)',
              }}
            />
          </div>

          <Header
            viewState={viewState}
            setViewState={setViewState}
            isLoggedIn={isLoggedIn}
            setIsLoggedIn={setIsLoggedIn}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onCreatePlaylist={openCreatePlaylistModal}
            soundPreset={soundPreset}
            onCycleSoundPreset={() => setSoundPreset((prev) => getNextSoundPreset(prev))}
            isOnline={isOnline}
            isOfflineMode={isOfflineMode}
            isManualOffline={isManualOffline}
            onToggleManualOffline={handleToggleManualOffline}
          />

          {offlineStatus.isOfflineMode && (
            <div
              role="status"
              aria-live="polite"
              className="relative z-10 px-4 sm:px-8 py-2 bg-[#101917]/90 backdrop-blur-md border-b border-[#48D990]/25 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <WifiOff className="w-3.5 h-3.5 text-[#48D990] shrink-0" />
                <span className="font-semibold text-[#F4F6F7]">{offlineStatus.headline}</span>
                <span className="text-[#98A4AA] hidden sm:inline">· {offlineStatus.subtext}</span>
              </div>
              <div className="flex items-center gap-2">
                {viewState.type !== 'downloads' && (
                  <button
                    type="button"
                    onClick={() => setViewState({ type: 'downloads' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] font-semibold transition-colors cursor-pointer"
                  >
                    <HardDriveDownload className="w-3 h-3" />
                    <span>Offline Studio</span>
                  </button>
                )}
                {isOnline && isManualOffline && (
                  <button
                    type="button"
                    onClick={handleToggleManualOffline}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[#F4F6F7] font-medium transition-colors cursor-pointer"
                  >
                    <Wifi className="w-3 h-3 text-[#48D990]" />
                    <span>Go Online</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="relative z-10 flex-1 flex min-h-0 overflow-hidden">
            <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">
              {viewState.type === 'home' && (
                <HomeFeed
                  tracks={catalogTracks}
                  freshTracks={freshTracks}
                  recentlyPlayedTracks={recentlyPlayedTracks}
                  artists={catalogArtists}
                  albums={catalogAlbums}
                  playlists={apiPlaylists}
                  likedPlaylist={likedPlaylist}
                  podcastEpisodes={podcastEpisodes}
                  podcastShows={podcastShows}
                  podcastPlaylists={podcastPlaylists}
                  isLoading={isCatalogLoading}
                  isPodcastsLoading={isPodcastsLoading}
                  error={catalogError}
                  podcastsError={podcastsError}
                  onRetry={loadCatalog}
                  onRetryPodcasts={loadPodcasts}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  isTrackLiked={(id) => likedTrackIds.has(id)}
                  onToggleTrackLike={handleToggleLike}
                  isTrackDownloaded={(id) => downloadedTrackIds.has(id)}
                  getDownloadProgress={(id) => downloadingProgress[id]}
                  onDownloadTrack={handleDownloadTrack}
                  downloadedCount={downloadedEntries.length}
                  onPlayTrack={(track, collection) =>
                    handlePlayTrack(track, collection || catalogTracks)
                  }
                  onPlayPlaylist={handlePlayPlaylist}
                  onPlayAlbum={handlePlayAlbum}
                  onPlayArtist={handlePlayArtist}
                  setViewState={setViewState}
                  viewFilterTab={viewState.filterTab}
                  isOfflineMode={isOfflineMode}
                />
              )}

              {viewState.type === 'radio' && (
                <RadioView
                  tracks={catalogTracks}
                  freshTracks={freshTracks}
                  playlists={apiPlaylists}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onPlayTrack={(track, collection) =>
                    handlePlayTrack(track, collection || catalogTracks)
                  }
                  onPlayPlaylist={handlePlayPlaylist}
                  setViewState={setViewState}
                />
              )}

              {viewState.type === 'library' && (
                <LibraryView
                  songs={[...likedPlaylist.tracks, ...catalogTracks.filter((t) => !likedTrackIds.has(t.id))]}
                  playlists={allPlaylists}
                  artists={allArtists}
                  albums={catalogAlbums}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onPlayTrack={(track, collection) => handlePlayTrack(track, collection)}
                  onPlayPlaylist={handlePlayPlaylist}
                  onPlayArtist={handlePlayArtist}
                  onPlayAlbum={handlePlayAlbum}
                  onCreatePlaylist={openCreatePlaylistModal}
                  setViewState={setViewState}
                />
              )}

              {['playlist', 'album', 'artist'].includes(viewState.type) && (
                <DetailView
                  viewState={viewState}
                  playlists={allPlaylists}
                  albums={catalogAlbums}
                  artists={allArtists}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onPlayTrack={(track, collection) => handlePlayTrack(track, collection)}
                  onPlayCollection={handlePlayCollection}
                  likedTrackIds={likedTrackIds}
                  onToggleTrackLike={handleToggleLike}
                  setViewState={setViewState}
                  isOfflineMode={isOfflineMode}
                />
              )}

              {viewState.type === 'search' && (
                <SearchView
                  viewState={viewState}
                  setViewState={setViewState}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onPlayTrack={(track, collection) => handlePlayTrack(track, collection)}
                  onPlayArtist={handlePlayArtist}
                  onPlayAlbum={handlePlayAlbum}
                  onPlayPlaylist={handlePlayPlaylist}
                  localCatalog={localSearchCatalog}
                  isOfflineMode={isOfflineMode}
                  offlineEntries={downloadedEntries}
                />
              )}

              {viewState.type === 'downloads' && (
                <DownloadsView
                  entries={downloadedEntries}
                  isLoading={isDownloadsLoading}
                  isOnline={isOnline}
                  isOfflineMode={isOfflineMode}
                  onToggleOfflineMode={handleToggleManualOffline}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onPlayTrack={(track, collection) => handlePlayTrack(track, collection)}
                  onPlayAll={handlePlayCollection}
                  onShufflePlay={handleShufflePlayOffline}
                  onImportLocalFiles={handleImportLocalFiles}
                  isImportingLocal={isImportingLocal}
                  onRemoveDownload={handleRemoveDownload}
                  onClearAll={handleClearAllDownloads}
                  onSaveFileToDevice={exportDownloadedTrackToDevice}
                  setViewState={setViewState}
                />
              )}

              {isLyricsOpen && (
                <LyricsModal
                  currentTrack={currentTrack}
                  currentTime={currentTime}
                  onSeek={handleSeek}
                  isLoading={isLyricsLoading}
                  isInstrumental={Boolean(currentTrack && lyricsInstrumentalMap[currentTrack.id])}
                  onRetry={() => setLyricsRetryNonce((n) => n + 1)}
                  onClose={() => setIsLyricsOpen(false)}
                />
              )}
            </main>

            {isRightDrawerOpen && currentTrack && (
              <NowPlayingDrawer
                currentTrack={currentTrack}
                onClose={() => setIsRightDrawerOpen(false)}
                isLiked={likedTrackIds.has(currentTrack.id)}
                onToggleLike={() => handleToggleLike(currentTrack.id)}
                isDownloaded={downloadedTrackIds.has(currentTrack.id)}
                downloadProgress={downloadingProgress[currentTrack.id]}
                onDownloadTrack={() => handleDownloadTrack(currentTrack)}
                onOpenDownloads={() => setViewState({ type: 'downloads' })}
                nextTrack={nextTrack}
                onPlayNext={handleNext}
                onPlayTrack={(track) => handlePlayTrack(track)}
                onOpenLyrics={openLyricsOverlay}
              />
            )}
          </div>
        </div>
      </div>

      {/* Persistent Bottom Audio Player */}
      <PlayerControls
        currentTrack={activePlayerTrack}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        isSynthFallback={usingSynthFallback}
        onPlayPause={handlePlayPause}
        onNext={handleNext}
        onPrevious={handlePrevious}
        currentTime={currentTime}
        onSeek={handleSeek}
        volume={volume}
        onVolumeChange={setVolume}
        isShuffle={isShuffle}
        onToggleShuffle={handleToggleShuffle}
        repeatMode={repeatMode}
        onCycleRepeat={handleCycleRepeat}
        isLiked={currentTrack ? likedTrackIds.has(currentTrack.id) : false}
        onToggleLike={() => currentTrack && handleToggleLike(currentTrack.id)}
        isRightDrawerOpen={isRightDrawerOpen}
        onToggleRightDrawer={() => {
          setIsFullPlayerOpen(false);
          setIsMobileMenuOpen(false);
          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setIsLyricsOpen(false);
          }
          setIsRightDrawerOpen((prev) => !prev);
        }}
        isLyricsOpen={isLyricsOpen}
        onToggleLyrics={toggleLyricsOverlay}
        onOpenFullPlayer={openFullPlayerOverlay}
        soundPreset={soundPreset}
        onCycleSoundPreset={() => setSoundPreset((prev) => getNextSoundPreset(prev))}
        onTrackTitleClick={() => {
          if (currentTrack?.albumId) {
            setViewState({ type: 'album', id: currentTrack.albumId });
          }
        }}
        onArtistClick={() => {
          if (currentTrack?.artistId) {
            setViewState({ type: 'artist', id: currentTrack.artistId });
          }
        }}
        viewState={viewState}
        setViewState={setViewState}
      />

      {/* Expanded Full Player Card */}
      {activePlayerTrack && currentTrack && (
        <FullPlayerCard
          isOpen={isFullPlayerOpen}
          currentTrack={activePlayerTrack}
          trackList={currentTrackList}
          isPlaying={isPlaying}
          onPlayPause={handlePlayPause}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onSelectTrack={(track) => handlePlayTrack(track, currentTrackList)}
          currentTime={currentTime}
          onSeek={handleSeek}
          volume={volume}
          onVolumeChange={setVolume}
          isShuffle={isShuffle}
          onToggleShuffle={handleToggleShuffle}
          repeatMode={repeatMode}
          onCycleRepeat={handleCycleRepeat}
          isLiked={likedTrackIds.has(currentTrack.id)}
          onToggleLike={() => handleToggleLike(currentTrack.id)}
          soundPreset={soundPreset}
          onSelectSoundPreset={setSoundPreset}
          onArtistClick={() => {
            if (currentTrack.artistId) {
              setViewState({ type: 'artist', id: currentTrack.artistId });
            }
          }}
          onAlbumClick={() => {
            if (currentTrack.albumId) {
              setViewState({ type: 'album', id: currentTrack.albumId });
            }
          }}
          isDownloaded={downloadedTrackIds.has(currentTrack.id)}
          downloadProgress={downloadingProgress[currentTrack.id]}
          onDownloadTrack={() => handleDownloadTrack(currentTrack)}
          onOpenDownloads={() => setViewState({ type: 'downloads' })}
          isLyricsLoading={isLyricsLoading}
          isLyricsInstrumental={Boolean(lyricsInstrumentalMap[currentTrack.id])}
          onRetryLyrics={() => setLyricsRetryNonce((n) => n + 1)}
          onClose={() => setIsFullPlayerOpen(false)}
        />
      )}

      <CreatePlaylistModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreate={handleCreatePlaylist}
      />
    </div>
  );
}
