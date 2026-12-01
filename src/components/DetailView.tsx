import React, { useEffect, useState } from 'react';
import { Play, Pause, Heart, Clock3, Check, Loader2 } from 'lucide-react';
import { Track, Playlist, Album, Artist, ViewState } from '../types/spotify';
import { formatTime } from '../utils/audioUtils';
import {
  getPlaylistDetails,
  getAlbumDetails,
  getArtistDetails,
  warmTrackStreams,
  prefetchTrackOnIntent,
  DEFAULT_COVER_SVG,
} from '../services/musicApi';
import { CoverArt } from './CoverArt';
import { EqualizerBars } from './EqualizerBars';

interface DetailViewProps {
  viewState: ViewState;
  playlists: Playlist[];
  albums: Album[];
  artists: Artist[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, collection?: Track[]) => void;
  onPlayCollection: (tracks: Track[]) => void;
  likedTrackIds: Set<string>;
  onToggleTrackLike: (trackId: string) => void;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
  isOfflineMode?: boolean;
}

export const DetailView: React.FC<DetailViewProps> = ({
  viewState,
  playlists,
  albums,
  artists,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onPlayCollection,
  likedTrackIds,
  onToggleTrackLike,
  setViewState,
  isOfflineMode = false,
}) => {
  const [fetchedPlaylist, setFetchedPlaylist] = useState<Playlist | null>(null);
  const [fetchedAlbum, setFetchedAlbum] = useState<Album | null>(null);
  const [fetchedArtist, setFetchedArtist] = useState<Artist | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    let active = true;
    const id = viewState.id;
    if (!id) return;

    setFetchedPlaylist(null);
    setFetchedAlbum(null);
    setFetchedArtist(null);

    if (viewState.type === 'playlist') {
      if (id === 'playlist-liked' || id.startsWith('playlist-custom-')) {
        return;
      }
      const localTitle = playlists.find((p) => p.id === id)?.title;
      setIsLoading(true);
      getPlaylistDetails(id, localTitle)
        .then((res) => {
          if (active && res) setFetchedPlaylist(res);
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
    } else if (viewState.type === 'album') {
      setIsLoading(true);
      getAlbumDetails(id)
        .then((res) => {
          if (active && res) setFetchedAlbum(res);
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
    } else if (viewState.type === 'artist') {
      setIsLoading(true);
      getArtistDetails(id)
        .then((res) => {
          if (active && res) setFetchedArtist(res);
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [viewState.type, viewState.id, retryToken]);

  let title = '';
  let subtitle = '';
  let typeLabel = '';
  let coverUrl = DEFAULT_COVER_SVG;
  let fallbackCoverUrl: string | undefined;
  let tracks: Track[] = [];
  let isVerified = false;
  let isPodcastShow = false;
  let followersOrLikes = '';

  if (viewState.type === 'playlist') {
    const localPl = playlists.find((p) => p.id === viewState.id);
    const pl = fetchedPlaylist || localPl || null;
    typeLabel = viewState.id === 'playlist-liked' ? 'Playlist' : 'Public Playlist';
    if (pl) {
      title = pl.title;
      typeLabel = pl.id === 'playlist-liked' ? 'Playlist' : pl.isPodcast ? 'Podcast Series' : 'Public Playlist';
      subtitle = pl.description;
      coverUrl = pl.coverUrl;
      fallbackCoverUrl = pl.fallbackCoverUrl;
      tracks = pl.tracks.length > 0 ? pl.tracks : localPl?.tracks || [];
      const countLabel = `${tracks.length} ${pl.isPodcast ? 'episodes' : 'songs'}`.toLowerCase();
      followersOrLikes =
        pl.followers && pl.followers.trim().toLowerCase() !== countLabel ? pl.followers : '';
    }
  } else if (viewState.type === 'album') {
    const localAlb = albums.find((a) => a.id === viewState.id);
    const alb = fetchedAlbum || localAlb || null;
    typeLabel = 'Album';
    if (alb) {
      title = alb.title;
      tracks = alb.tracks.length > 0 ? alb.tracks : localAlb?.tracks || [];
      subtitle = `${alb.artist} · ${alb.year} · ${tracks.length} songs`;
      coverUrl = alb.coverUrl;
      fallbackCoverUrl = alb.fallbackCoverUrl;
    }
  } else if (viewState.type === 'artist') {
    const localArt = artists.find((a) => a.id === viewState.id);
    const art = fetchedArtist || localArt || null;
    typeLabel = 'Artist';
    if (art) {
      isPodcastShow =
        art.monthlyListeners === 'Spotify Podcast' || art.bio.includes(' — Podcast by ');
      title = art.name;
      typeLabel = isPodcastShow ? 'Podcast Show' : 'Artist';
      subtitle = `${art.monthlyListeners}`;
      coverUrl = art.avatarUrl;
      fallbackCoverUrl = art.fallbackAvatarUrl;
      tracks = art.topTracks.length > 0 ? art.topTracks : localArt?.topTracks || [];
      isVerified = art.verified;
    }
  }

  const isCollectionPlaying =
    isPlaying && tracks.some((t) => t.id === currentTrack?.id);

  const totalDurationSeconds = tracks.reduce((acc, t) => acc + t.duration, 0);
  const isLikedCollection = viewState.type === 'playlist' && viewState.id === 'playlist-liked';

  const trackWarmSignature = tracks
    .slice(0, 16)
    .map((t) => t.id)
    .join(',');

  useEffect(() => {
    if (isOfflineMode || tracks.length === 0) return;
    warmTrackStreams(tracks, { maxTotal: 16, batchSize: 6 });
  }, [isOfflineMode, trackWarmSignature]);

  const handleIntentPrefetch = (track: Track, immediate = false) => {
    if (!isOfflineMode) {
      prefetchTrackOnIntent(track, immediate);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden bg-transparent no-scrollbar">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-6 space-y-6">
        {/* Editorial Atmospheric Header Card */}
        <div className="relative rounded-[20px] overflow-hidden bg-[#10161A] border border-white/[0.09] p-5 sm:p-7 flex flex-col md:flex-row items-center md:items-end text-center md:text-left gap-6 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
          {/* Dynamic Blurred Artwork Atmospheric Backdrop */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {!isLikedCollection && (
              <div className="absolute -inset-12 scale-125 blur-[56px] opacity-[0.38] saturate-150">
                <CoverArt
                  src={coverUrl}
                  fallbackSrc={fallbackCoverUrl}
                  alt=""
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div
              className="absolute inset-0"
              style={{
                background: isLikedCollection
                  ? 'linear-gradient(125deg, rgba(24,52,44,0.92) 0%, rgba(14,22,25,0.95) 60%, rgba(10,14,17,0.98) 100%)'
                  : 'linear-gradient(110deg, rgba(10,14,17,0.88) 0%, rgba(12,17,21,0.78) 55%, rgba(10,14,17,0.9) 100%)',
              }}
            />
          </div>

          <div className="relative z-10 shrink-0">
            {isLikedCollection ? (
              <div className="w-36 h-36 sm:w-48 sm:h-48 rounded-[14px] bg-gradient-to-br from-[#25493E] via-[#1A302C] to-[#11191C] ring-1 ring-white/15 flex items-center justify-center shadow-[0_18px_40px_rgba(0,0,0,0.55)]">
                <Heart className="w-16 h-16 text-[#48D990] fill-[#48D990]" />
              </div>
            ) : (
              <div
                className={`w-36 h-36 sm:w-48 sm:h-48 overflow-hidden bg-[#181E21] shadow-[0_18px_40px_rgba(0,0,0,0.55)] ring-1 ring-white/15 ${
                  viewState.type === 'artist' && !isPodcastShow ? 'rounded-full' : 'rounded-[14px]'
                }`}
              >
                <CoverArt
                  src={coverUrl}
                  fallbackSrc={fallbackCoverUrl}
                  alt={title}
                  className="w-full h-full object-cover"
                />
              </div>
            )}
          </div>

          <div className="relative z-10 flex-1 min-w-0 flex flex-col items-center md:items-start gap-2 w-full">
            <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-[#48D990]">
              {typeLabel}
            </span>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[46px] font-bold tracking-[-0.025em] text-[#F4F6F7] leading-[1.08] break-words">
              {title || (isLoading ? 'Loading...' : 'Collection unavailable')}
            </h1>
            {subtitle && (
              <p className="text-sm text-[#B7C0C4] mt-0.5 line-clamp-2 max-w-2xl">{subtitle}</p>
            )}
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#8E9BA1] mt-1 font-mono-tabular">
              {isVerified && (
                <span className="inline-flex items-center gap-1 text-[#48D990] font-sans font-medium">
                  <Check className="w-3.5 h-3.5" />
                  {isPodcastShow ? 'Verified Podcast' : 'Verified Artist'}
                </span>
              )}
              {followersOrLikes && (
                <span>
                  {isVerified ? '· ' : ''}
                  {followersOrLikes}
                </span>
              )}
              <span>
                {isVerified || followersOrLikes ? '· ' : ''}
                {tracks.length} {isPodcastShow ? 'episodes' : 'songs'}
              </span>
              <span>· {Math.max(1, Math.ceil(totalDurationSeconds / 60))} min</span>
            </div>

            <div className="pt-2.5 flex items-center gap-3">
              <button
                type="button"
                onMouseEnter={() => tracks[0] && handleIntentPrefetch(tracks[0])}
                onPointerDown={() => tracks[0] && handleIntentPrefetch(tracks[0], true)}
                onClick={() => onPlayCollection(tracks)}
                disabled={tracks.length === 0}
                aria-label={isCollectionPlaying ? 'Pause collection' : 'Play collection'}
                className="btn-fx-primary inline-flex items-center gap-2 px-6 h-11 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] font-semibold text-sm shadow-[0_6px_22px_rgba(72,217,144,0.28)] cursor-pointer disabled:opacity-40"
              >
                {isCollectionPlaying ? (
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
              {!isLoading && tracks.length === 0 && (
                <button
                  type="button"
                  onClick={() => setRetryToken((prev) => prev + 1)}
                  className="px-4 h-10 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-[#F4F6F7] text-xs font-semibold transition-colors cursor-pointer"
                >
                  Retry fetch
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Tracklist Table */}
        <div className="rounded-[16px] bg-[#11171B]/90 border border-white/[0.07] overflow-hidden">
          <div className="grid grid-cols-[24px_1fr_auto] md:grid-cols-[32px_4fr_3fr_72px_92px] gap-3 sm:gap-4 px-4 py-3 border-b border-white/[0.06] text-[10.5px] font-semibold text-[#727E84] uppercase tracking-[0.1em]">
            <span className="text-center">#</span>
            <span>Title</span>
            <span className="hidden md:inline">{isPodcastShow ? 'Show' : 'Album'}</span>
            <span className="hidden md:inline">Year</span>
            <span className="flex justify-end pr-1">
              <Clock3 className="w-3.5 h-3.5" />
            </span>
          </div>

          {isLoading && tracks.length === 0 ? (
            <div className="flex items-center justify-center py-16 text-[#A6B0B5] gap-2.5">
              <Loader2 className="w-5 h-5 animate-spin text-[#48D990]" />
              <span className="text-sm">Loading tracks...</span>
            </div>
          ) : tracks.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-[#727E84]">
                No tracks available in this collection yet.
              </p>
              <button
                type="button"
                onClick={() => setRetryToken((prev) => prev + 1)}
                className="px-4 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-[#F4F6F7] text-xs font-semibold transition-colors cursor-pointer"
              >
                Try loading again
              </button>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {tracks.map((track, idx) => {
                const isThisTrackPlaying = isPlaying && currentTrack?.id === track.id;
                const isThisTrackCurrent = currentTrack?.id === track.id;
                const isTrackLiked = likedTrackIds.has(track.id);

                return (
                  <div
                    key={`${track.id}-${idx}`}
                    onMouseEnter={() => handleIntentPrefetch(track)}
                    onPointerDown={() => handleIntentPrefetch(track, true)}
                    className={`group grid grid-cols-[24px_1fr_auto] md:grid-cols-[32px_4fr_3fr_72px_92px] gap-3 sm:gap-4 px-4 py-2.5 items-center transition-colors duration-150 ${
                      isThisTrackCurrent ? 'bg-[#48D990]/[0.07]' : 'hover:bg-white/[0.045]'
                    }`}
                  >
                    <div className="flex items-center justify-center text-xs font-mono-tabular text-[#727E84]">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, tracks)}
                        aria-label={`${isThisTrackPlaying ? 'Pause' : 'Play'} ${track.title}`}
                        className="w-6 h-6 flex items-center justify-center cursor-pointer"
                      >
                        <span className="group-hover:hidden flex items-center justify-center">
                          {isThisTrackPlaying ? (
                            <EqualizerBars className="h-3" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <span className="hidden group-hover:flex items-center justify-center text-[#F4F6F7]">
                          {isThisTrackPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-current stroke-none" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current stroke-none" />
                          )}
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center gap-3 min-w-0 pr-2">
                      <button
                        type="button"
                        data-row-btn
                        onClick={() => onPlayTrack(track, tracks)}
                        className="w-10 h-10 rounded-[8px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0 cursor-pointer"
                      >
                        <CoverArt
                          src={track.coverUrl}
                          fallbackSrc={track.fallbackCoverUrl}
                          alt={track.title}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <div className="flex flex-col min-w-0">
                        <button
                          type="button"
                          data-row-btn
                          onClick={() => onPlayTrack(track, tracks)}
                          className={`text-left text-[13.5px] font-medium truncate cursor-pointer ${
                            isThisTrackCurrent ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                          }`}
                        >
                          {track.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (track.artistId) {
                              setViewState({ type: 'artist', id: track.artistId });
                            }
                          }}
                          className="text-left text-xs text-[#8E9BA1] truncate hover:text-[#F4F6F7] hover:underline cursor-pointer"
                        >
                          {track.artist}
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (track.albumId) {
                          setViewState({ type: 'album', id: track.albumId });
                        }
                      }}
                      className="hidden md:block text-left text-xs text-[#7D8A90] truncate hover:text-[#F4F6F7] hover:underline cursor-pointer"
                    >
                      {track.album}
                    </button>

                    <span className="hidden md:inline text-xs text-[#727E84] font-mono-tabular">
                      {track.releaseYear || '2024'}
                    </span>

                    <div className="flex items-center justify-end gap-3 text-xs text-[#727E84]">
                      <button
                        type="button"
                        onClick={() => onToggleTrackLike(track.id)}
                        aria-label={isTrackLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                        className={`p-1 transition-opacity cursor-pointer ${
                          isTrackLiked
                            ? 'opacity-100 text-[#48D990]'
                            : 'opacity-0 group-hover:opacity-100 text-[#8E9BA1] hover:text-[#F4F6F7]'
                        }`}
                      >
                        <Heart
                          className={`w-4 h-4 ${
                            isTrackLiked ? 'fill-[#48D990]' : ''
                          }`}
                        />
                      </button>
                      <span className="font-mono-tabular">{formatTime(track.duration)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
