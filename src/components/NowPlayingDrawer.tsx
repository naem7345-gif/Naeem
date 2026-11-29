import React, { useEffect, useState } from 'react';
import { X, Heart, Play, Download, CheckCircle2, Loader2 } from 'lucide-react';
import { Track, Artist } from '../types/spotify';
import { getArtistDetails, getRelatedTracks } from '../services/musicApi';
import { CoverArt } from './CoverArt';

interface NowPlayingDrawerProps {
  currentTrack: Track | null;
  onClose: () => void;
  isLiked: boolean;
  onToggleLike: () => void;
  isDownloaded?: boolean;
  downloadProgress?: number;
  onDownloadTrack?: () => void;
  onOpenDownloads?: () => void;
  nextTrack: Track | null;
  onPlayNext: () => void;
  onPlayTrack: (track: Track) => void;
  onOpenLyrics: () => void;
}

export const NowPlayingDrawer: React.FC<NowPlayingDrawerProps> = ({
  currentTrack,
  onClose,
  isLiked,
  onToggleLike,
  isDownloaded = false,
  downloadProgress,
  onDownloadTrack,
  onOpenDownloads,
  nextTrack,
  onPlayNext,
  onPlayTrack,
  onOpenLyrics,
}) => {
  const [artistDetails, setArtistDetails] = useState<Artist | null>(null);
  const [relatedNext, setRelatedNext] = useState<Track | null>(null);

  useEffect(() => {
    let active = true;
    if (!currentTrack) return;

    setArtistDetails(null);
    setRelatedNext(null);

    if (currentTrack.artistId) {
      getArtistDetails(currentTrack.artistId).then((art) => {
        if (active && art) setArtistDetails(art);
      });
    }

    getRelatedTracks(currentTrack.id).then((tracks) => {
      if (active && tracks.length > 0) {
        setRelatedNext(tracks[0]);
      }
    });

    return () => {
      active = false;
    };
  }, [currentTrack?.id, currentTrack?.artistId]);

  if (!currentTrack) return null;

  const artistName = artistDetails?.name || currentTrack.artist;
  const artistAvatar = artistDetails?.avatarUrl || currentTrack.coverUrl;
  const artistFallbackAvatar = artistDetails?.fallbackAvatarUrl || currentTrack.fallbackCoverUrl;
  const artistListeners = artistDetails?.monthlyListeners || 'Verified Artist';
  const artistBio =
    artistDetails?.bio ||
    currentTrack.dnaSummary ||
    'Streaming directly from live catalog.';

  const queueTrack = nextTrack || relatedNext;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/70 flex justify-end lg:static lg:inset-auto lg:z-auto lg:bg-transparent"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        aria-label="Queue and track details"
        className="animate-drawer-right w-full max-w-[340px] lg:w-[320px] h-full bg-[#101719] border-l border-white/[0.08] p-4 flex flex-col gap-4 overflow-y-auto no-scrollbar select-none shrink-0"
      >
        <div className="flex items-center justify-between text-[#F5F6F5]">
          <h2 className="font-semibold text-sm truncate pr-2">{currentTrack.album}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue panel"
            className="p-1.5 hover:bg-white/[0.07] rounded-lg text-[#747F83] hover:text-[#F5F6F5] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-[12px] overflow-hidden bg-[#181E21] aspect-square w-full">
          <CoverArt
            src={currentTrack.coverUrl}
            fallbackSrc={currentTrack.fallbackCoverUrl}
            alt={currentTrack.title}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold text-lg text-[#F5F6F5] truncate">{currentTrack.title}</h3>
            <p className="text-[13px] text-[#A5ADB0] truncate">{currentTrack.artist}</p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onDownloadTrack && (
              <button
                type="button"
                onClick={() => {
                  if (isDownloaded) {
                    onOpenDownloads?.();
                  } else if (typeof downloadProgress !== 'number') {
                    onDownloadTrack();
                  }
                }}
                disabled={typeof downloadProgress === 'number'}
                title={isDownloaded ? 'Downloaded offline — Open Downloads' : 'Download for offline'}
                aria-label={isDownloaded ? 'Downloaded offline' : 'Download for offline'}
                className="p-2 text-[#A5ADB0] hover:text-[#48D990] cursor-pointer shrink-0"
              >
                {typeof downloadProgress === 'number' ? (
                  <Loader2 className="w-4.5 h-4.5 animate-spin text-[#48D990]" />
                ) : isDownloaded ? (
                  <CheckCircle2 className="w-5 h-5 text-[#48D990]" />
                ) : (
                  <Download className="w-4.5 h-4.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              className="p-2 text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer shrink-0"
            >
              <Heart
                className={`w-5 h-5 ${
                  isLiked ? 'text-[#48D990] fill-[#48D990]' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {/* Artist Info Card */}
        <div className="bg-[#181E21] border border-white/[0.06] rounded-[12px] overflow-hidden">
          <div className="h-40 relative">
            <CoverArt
              src={artistAvatar}
              fallbackSrc={artistFallbackAvatar}
              alt={artistName}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#181E21] via-transparent to-black/30" />
            <span className="absolute top-3 left-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#F5F6F5]">
              About the artist
            </span>
          </div>

          <div className="p-3.5 space-y-2">
            <h4 className="font-semibold text-sm text-[#F5F6F5]">{artistName}</h4>
            <p className="text-xs text-[#A5ADB0]">{artistListeners}</p>
            <p className="text-xs text-[#747F83] line-clamp-3 leading-relaxed">{artistBio}</p>
          </div>
        </div>

        {/* Next In Queue */}
        {queueTrack && (
          <div className="bg-[#181E21] border border-white/[0.06] p-3 rounded-[12px] space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#A5ADB0]">
              <span>Next in queue</span>
              <button
                type="button"
                onClick={() => (nextTrack ? onPlayNext() : onPlayTrack(queueTrack))}
                className="text-[#48D990] hover:underline cursor-pointer"
              >
                Play next
              </button>
            </div>
            <button
              type="button"
              onClick={() => (nextTrack ? onPlayNext() : onPlayTrack(queueTrack))}
              className="w-full flex items-center gap-3 p-1.5 rounded-[8px] hover:bg-[#20272A] transition-colors cursor-pointer text-left group"
            >
              <div className="relative w-10 h-10 shrink-0 rounded-[8px] overflow-hidden bg-[#20272A]">
                <CoverArt
                  src={queueTrack.coverUrl}
                  fallbackSrc={queueTrack.fallbackCoverUrl}
                  alt={queueTrack.title}
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-0 bg-black/50 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                  <Play className="w-3.5 h-3.5 fill-current" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-[#F5F6F5] truncate">{queueTrack.title}</p>
                <p className="text-xs text-[#747F83] truncate">{queueTrack.artist}</p>
              </div>
            </button>
          </div>
        )}

        {/* Lyrics Preview */}
        <button
          type="button"
          onClick={onOpenLyrics}
          className="text-left bg-[#181E21] hover:bg-[#20272A] border border-white/[0.06] p-3.5 rounded-[12px] cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-[#F5F6F5] mb-1.5">
            <span>Lyrics</span>
            <span className="text-[#48D990]">Show full</span>
          </div>
          {currentTrack.lyrics && currentTrack.lyrics.length > 0 ? (
            <>
              <p className="text-sm font-semibold text-[#F5F6F5] leading-snug">
                "{currentTrack.lyrics[0]}"
              </p>
              {currentTrack.lyrics[1] && (
                <p className="text-xs text-[#A5ADB0] mt-1">{currentTrack.lyrics[1]}</p>
              )}
            </>
          ) : (
            <p className="text-xs text-[#A5ADB0]">Open synced lyrics view</p>
          )}
        </button>
      </aside>
    </div>
  );
};
