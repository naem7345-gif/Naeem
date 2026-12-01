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
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex justify-end lg:static lg:inset-auto lg:z-auto lg:bg-transparent lg:backdrop-blur-none"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        aria-label="Queue and track details"
        className="animate-drawer-right w-full max-w-[340px] lg:w-[324px] h-full bg-[#0D1215] border-l border-white/[0.07] p-4 flex flex-col gap-4 overflow-y-auto no-scrollbar select-none shrink-0"
      >
        <div className="flex items-center justify-between text-[#F4F6F7]">
          <div className="min-w-0 pr-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#727E84]">
              Now Playing
            </p>
            <h2 className="font-semibold text-[13.5px] truncate mt-0.5">{currentTrack.album}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue panel"
            className="w-8 h-8 hover:bg-white/[0.07] rounded-[8px] flex items-center justify-center text-[#727E84] hover:text-[#F4F6F7] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-[14px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.12] shadow-[0_14px_34px_rgba(0,0,0,0.45)] aspect-square w-full shrink-0">
          <CoverArt
            src={currentTrack.coverUrl}
            fallbackSrc={currentTrack.fallbackCoverUrl}
            alt={currentTrack.title}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="font-display font-bold text-[19px] tracking-[-0.015em] text-[#F4F6F7] truncate">
              {currentTrack.title}
            </h3>
            <p className="text-[13px] text-[#98A4AA] truncate">{currentTrack.artist}</p>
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
                className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#98A4AA] hover:text-[#48D990] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
              >
                {typeof downloadProgress === 'number' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#48D990]" />
                ) : isDownloaded ? (
                  <CheckCircle2 className="w-4.5 h-4.5 text-[#48D990]" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#98A4AA] hover:text-[#F4F6F7] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <Heart
                className={`w-4.5 h-4.5 ${
                  isLiked ? 'text-[#48D990] fill-[#48D990]' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {/* Artist Info Card */}
        <div className="studio-card rounded-[14px] overflow-hidden shrink-0">
          <div className="h-36 relative">
            <CoverArt
              src={artistAvatar}
              fallbackSrc={artistFallbackAvatar}
              alt={artistName}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#12181C] via-[#12181C]/25 to-black/35" />
            <span className="absolute top-3 left-3 text-[10.5px] font-semibold uppercase tracking-[0.11em] text-[#F4F6F7]/90">
              About the artist
            </span>
          </div>

          <div className="p-3.5 space-y-1.5">
            <h4 className="font-semibold text-sm text-[#F4F6F7]">{artistName}</h4>
            <p className="text-xs text-[#98A4AA]">{artistListeners}</p>
            <p className="text-xs text-[#727E84] line-clamp-3 leading-relaxed">{artistBio}</p>
          </div>
        </div>

        {/* Next In Queue */}
        {queueTrack && (
          <div className="studio-card p-3 rounded-[14px] space-y-2 shrink-0">
            <div className="flex items-center justify-between text-xs font-semibold text-[#98A4AA] px-1">
              <span className="text-[11px] uppercase tracking-[0.09em]">Next in queue</span>
              <button
                type="button"
                onClick={() => (nextTrack ? onPlayNext() : onPlayTrack(queueTrack))}
                className="text-[#48D990] hover:underline cursor-pointer font-medium"
              >
                Play next
              </button>
            </div>
            <button
              type="button"
              onClick={() => (nextTrack ? onPlayNext() : onPlayTrack(queueTrack))}
              className="w-full flex items-center gap-3 p-1.5 rounded-[9px] hover:bg-white/[0.06] transition-colors cursor-pointer text-left group"
            >
              <div className="relative w-10 h-10 shrink-0 rounded-[8px] overflow-hidden bg-[#181E21] ring-1 ring-white/10">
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
                <p className="text-[13px] font-medium text-[#F4F6F7] truncate">{queueTrack.title}</p>
                <p className="text-xs text-[#727E84] truncate">{queueTrack.artist}</p>
              </div>
            </button>
          </div>
        )}

        {/* Lyrics Preview */}
        <button
          type="button"
          onClick={onOpenLyrics}
          className="text-left studio-card p-3.5 rounded-[14px] cursor-pointer transition-colors shrink-0"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-[#F4F6F7] mb-1.5">
            <span className="text-[11px] uppercase tracking-[0.09em] text-[#98A4AA]">Lyrics</span>
            <span className="text-[#48D990] font-medium">Open full</span>
          </div>
          {currentTrack.lyrics && currentTrack.lyrics.length > 0 ? (
            <>
              <p className="text-sm font-semibold text-[#F4F6F7] leading-snug">
                "{currentTrack.lyrics[0]}"
              </p>
              {currentTrack.lyrics[1] && (
                <p className="text-xs text-[#98A4AA] mt-1">{currentTrack.lyrics[1]}</p>
              )}
            </>
          ) : (
            <p className="text-xs text-[#98A4AA]">Open synced lyrics view</p>
          )}
        </button>
      </aside>
    </div>
  );
};
