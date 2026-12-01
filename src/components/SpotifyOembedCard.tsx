import React, { useState } from 'react';
import { Play, Pause, ExternalLink, Link2, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';
import type { Album, Artist, Playlist, Track } from '../types/spotify';
import type { SpotifyOembedResolution } from '../services/musicApi';
import { CoverArt } from './CoverArt';
import { formatTime } from '../utils/audioUtils';
import { formatSpotifyEntityLabel, parseSpotifyLink } from '../utils/spotifyLinkUtils';

interface SpotifyOembedCardProps {
  resolution: SpotifyOembedResolution;
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, collection?: Track[]) => void;
  onPlayAlbum: (album: Album) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onPlayArtist: (artist: Artist) => void;
  onOpenDetail?: (type: 'album' | 'playlist' | 'artist', id: string) => void;
  onIntentPrefetch?: (track: Track, immediate?: boolean) => void;
}

export const SpotifyOembedCard: React.FC<SpotifyOembedCardProps> = ({
  resolution,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onPlayAlbum,
  onPlayPlaylist,
  onPlayArtist,
  onOpenDetail,
  onIntentPrefetch,
}) => {
  const [showEmbed, setShowEmbed] = useState(false);
  const { oembed, track, album, playlist, artist, relatedTracks } = resolution;

  const entityLabel = formatSpotifyEntityLabel(oembed.type);
  const displayTitle =
    track?.title || album?.title || playlist?.title || artist?.name || oembed.title;
  const displaySubtitle =
    track?.artist ||
    album?.artist ||
    (playlist ? playlist.owner : undefined) ||
    artist?.monthlyListeners ||
    oembed.providerName;

  const coverUrl =
    track?.coverUrl ||
    album?.coverUrl ||
    playlist?.coverUrl ||
    artist?.avatarUrl ||
    oembed.thumbnailUrl;
  const fallbackCoverUrl =
    track?.fallbackCoverUrl ||
    album?.fallbackCoverUrl ||
    playlist?.fallbackCoverUrl ||
    artist?.fallbackAvatarUrl ||
    oembed.thumbnailUrl;

  const isTrackEntity = oembed.type === 'track' || oembed.type === 'episode';
  const isActiveTrackPlaying = Boolean(
    isPlaying && track && currentTrack && currentTrack.id === track.id
  );

  const metaParts: string[] = [entityLabel];
  if (track?.album && track.album !== track.title) {
    metaParts.push(track.album);
  }
  if (track?.duration && track.duration > 0) {
    metaParts.push(formatTime(track.duration));
  } else if (album && album.tracks.length > 0) {
    metaParts.push(`${album.tracks.length} tracks`);
  } else if (playlist && playlist.tracks.length > 0) {
    metaParts.push(`${playlist.tracks.length} tracks`);
  }
  metaParts.push('Spotify oEmbed');

  const handlePrimaryPlay = () => {
    if (track) {
      const queue = [track, ...relatedTracks.filter((t) => t.id !== track.id)];
      onPlayTrack(track, queue);
      return;
    }
    if (album) {
      onPlayAlbum(album);
      return;
    }
    if (playlist) {
      onPlayPlaylist(playlist);
      return;
    }
    if (artist) {
      onPlayArtist(artist);
    }
  };

  const detailAction =
    album && onOpenDetail
      ? { label: 'Open Album', onClick: () => onOpenDetail('album', album.id) }
      : playlist && onOpenDetail
        ? { label: 'Open Playlist', onClick: () => onOpenDetail('playlist', playlist.id) }
        : artist && onOpenDetail
          ? {
              label: oembed.type === 'show' ? 'Open Show' : 'Open Artist',
              onClick: () => onOpenDetail('artist', artist.id),
            }
          : null;

  const primaryButtonLabel = isTrackEntity
    ? isActiveTrackPlaying
      ? 'Pause'
      : 'Play Track'
    : `Play ${entityLabel}`;

  const embedHeight = isTrackEntity ? 152 : 352;
  const generatorEmbedUrl = oembed.embedUrl.replace(
    'utm_source=oembed&theme=0',
    'utm_source=generator'
  );

  return (
    <section
      aria-label="Resolved Spotify link"
      data-testid="spotify-oembed-card"
      className="relative overflow-hidden rounded-[18px] bg-[#11171B] border border-white/[0.09] shadow-[0_18px_46px_rgba(0,0,0,0.45)]"
    >
      {/* Subtle ambient artwork glow */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -inset-12 scale-125 blur-[56px] opacity-[0.24] saturate-150">
          <CoverArt
            src={coverUrl}
            fallbackSrc={fallbackCoverUrl}
            alt=""
            className="w-full h-full object-cover"
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-r from-[#0C1114]/94 via-[#0F1519]/84 to-[#0C1114]/92" />
      </div>

      <div className="relative z-10 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-[12px] overflow-hidden bg-[#181E21] ring-1 ring-white/15 shadow-2xl shrink-0">
            <CoverArt
              src={coverUrl}
              fallbackSrc={fallbackCoverUrl}
              alt={displayTitle}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <p className="text-xs text-[#98A4AA] font-mono-tabular truncate">
              {metaParts.join(' · ')}
            </p>

            <h2 className="font-display text-2xl sm:text-[30px] font-bold text-[#F4F6F7] tracking-[-0.025em] leading-tight truncate">
              {displayTitle}
            </h2>

            <p className="text-sm text-[#B7C0C4] truncate">{displaySubtitle}</p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1.5">
              <button
                type="button"
                onMouseEnter={() => track && onIntentPrefetch?.(track, false)}
                onPointerDown={() => track && onIntentPrefetch?.(track, true)}
                onClick={handlePrimaryPlay}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-[#48D990] hover:bg-[#65E4A4] active:scale-[0.98] text-[#090C0E] text-[13px] font-semibold shadow-[0_8px_24px_rgba(72,217,144,0.3)] transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                {isActiveTrackPlaying ? (
                  <Pause className="w-4 h-4 fill-current stroke-none" />
                ) : (
                  <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                )}
                <span>{primaryButtonLabel}</span>
              </button>

              {detailAction && (
                <button
                  type="button"
                  onClick={detailAction.onClick}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[#F4F6F7] text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{detailAction.label}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                aria-expanded={showEmbed}
                onClick={() => setShowEmbed((prev) => !prev)}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-white/[0.045] hover:bg-white/[0.09] border border-white/[0.1] text-[#D7E0E4] text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{showEmbed ? 'Hide Spotify Embed' : 'Spotify Embed'}</span>
                {showEmbed ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#8E9BA1]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8E9BA1]" />
                )}
              </button>

              <a
                href={oembed.canonicalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full text-[#98A4AA] hover:text-[#F4F6F7] text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <span>Open on Spotify</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>

        {showEmbed && (
          <div
            data-testid="spotify-oembed-iframe-container"
            className="pt-4 border-t border-white/[0.07]"
          >
            <div className="overflow-hidden rounded-[12px] bg-[#12181C]">
              <iframe
                key={generatorEmbedUrl}
                title={`Spotify Embed: ${displayTitle}`}
                src={generatorEmbedUrl}
                width="100%"
                height={embedHeight}
                frameBorder="0"
                allowFullScreen
                loading="lazy"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                className="w-full block border-0 rounded-[12px] bg-transparent"
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

interface SpotifyLinkQuickBarProps {
  onResolveUrl: (url: string, autoPlay?: boolean) => void;
  disabled?: boolean;
}

const SAMPLE_TRACK_URL = 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b';

export const SpotifyLinkQuickBar: React.FC<SpotifyLinkQuickBarProps> = ({
  onResolveUrl,
  disabled = false,
}) => {
  const [linkInput, setLinkInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkInput.trim();
    if (!trimmed) {
      setErrorMsg('Paste a Spotify track, album, playlist, artist, or oEmbed URL.');
      return;
    }
    if (!parseSpotifyLink(trimmed)) {
      setErrorMsg('Enter a valid open.spotify.com URL, oEmbed link, or spotify: URI.');
      return;
    }
    setErrorMsg(null);
    onResolveUrl(trimmed, true);
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Open a Spotify link or oEmbed URL"
      className="rounded-[16px] bg-[#11171B]/90 border border-white/[0.07] p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-[#F4F6F7]">
          <Link2 className="w-4 h-4 text-[#48D990] shrink-0" aria-hidden="true" />
          <span>Play any Spotify track or link instantly</span>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onResolveUrl(SAMPLE_TRACK_URL, true)}
          className="text-xs font-medium text-[#48D990] hover:text-[#65E4A4] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          Play Blinding Lights
        </button>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <input
          type="text"
          inputMode="url"
          value={linkInput}
          disabled={disabled}
          onChange={(e) => {
            setLinkInput(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder="https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b"
          aria-label="Spotify link or oEmbed URL"
          className="flex-1 min-w-0 h-10 px-3.5 rounded-[10px] bg-white/[0.04] border border-white/[0.09] focus:border-[#48D990]/55 focus:bg-[#131A1E] outline-none text-[13px] text-[#F4F6F7] placeholder-[#727E84]"
        />
        <button
          type="submit"
          disabled={disabled}
          className="h-10 px-5 rounded-[10px] bg-[#48D990] hover:bg-[#65E4A4] active:scale-[0.98] text-[#090C0E] text-[13px] font-semibold transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          Load &amp; Play
        </button>
      </div>

      {errorMsg && <p className="text-xs text-[#F59E0B]">{errorMsg}</p>}
    </form>
  );
};
