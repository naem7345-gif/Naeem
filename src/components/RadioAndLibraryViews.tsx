import React, { useState } from 'react';
import { Play, Pause, Radio, Plus, Heart, Disc3 } from 'lucide-react';
import { Track, Artist, Album, Playlist, ViewState } from '../types/spotify';
import { CoverArt } from './CoverArt';
import { EqualizerBars } from './EqualizerBars';
import { formatTime } from '../utils/audioUtils';
import { prefetchTrackOnIntent } from '../services/musicApi';

interface RadioViewProps {
  tracks: Track[];
  freshTracks: Track[];
  playlists: Playlist[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, collection?: Track[]) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
}

const RADIO_STATIONS = [
  { id: 'bollywood-romance', title: 'Bollywood Romance Radio', subtitle: 'Arijit Singh, Pritam & soulful melodies', query: 'arijit singh romantic hits' },
  { id: 'punjabi-bangers', title: 'Punjabi Anthems Radio', subtitle: 'Diljit Dosanjh, Karan Aujla & high energy', query: 'punjabi hits diljit karan' },
  { id: '90s-evergreen', title: '90s Evergreen Radio', subtitle: 'Kumar Sanu, Alka Yagnik & Udit Narayan', query: '90s hindi evergreen hits' },
  { id: 'hindi-lofi', title: 'Late Night Lo-Fi Radio', subtitle: 'Slowed, reverb & acoustic chill', query: 'hindi lofi chill' },
  { id: 'sufi-soul', title: 'Sufi & Acoustic Radio', subtitle: 'Deep acoustic sessions', query: 'sufi hindi songs' },
  { id: 'workout-energy', title: 'Workout & Phonk Radio', subtitle: 'High-tempo bass & beats', query: 'workout motivation phonk hindi' },
];

export const RadioView: React.FC<RadioViewProps> = ({
  tracks,
  freshTracks,
  playlists,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onPlayPlaylist,
  setViewState,
}) => {
  const mixTracks = [...tracks, ...freshTracks].slice(0, 12);

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden bg-transparent no-scrollbar">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-[#48D990]">
              Radio &amp; Live Mixes
            </p>
            <h1 className="font-display text-3xl sm:text-[36px] font-bold tracking-[-0.025em] text-[#F4F6F7] mt-1">
              Continuous stations
            </h1>
            <p className="text-sm text-[#98A4AA] mt-1">
              Jump straight into curated mood stations and live catalog mixes.
            </p>
          </div>
          {mixTracks.length > 0 && (
            <button
              type="button"
              onMouseEnter={() => prefetchTrackOnIntent(mixTracks[0])}
              onPointerDown={() => prefetchTrackOnIntent(mixTracks[0], true)}
              onClick={() => onPlayTrack(mixTracks[0], mixTracks)}
              className="btn-fx-primary inline-flex items-center gap-2 px-5 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] font-semibold text-sm shadow-[0_6px_22px_rgba(72,217,144,0.26)] cursor-pointer self-start sm:self-auto"
            >
              <Radio className="w-4 h-4" />
              <span>Start Mix Radio</span>
            </button>
          )}
        </div>

        <section aria-label="Genre radio stations">
          <h2 className="font-display text-[19px] font-semibold text-[#F4F6F7] mb-3.5">
            Mood &amp; Genre Stations
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
            {RADIO_STATIONS.map((station, idx) => {
              const artTrack = mixTracks[idx % Math.max(mixTracks.length, 1)];
              return (
                <div
                  key={station.id}
                  className="group h-[80px] rounded-[13px] studio-card flex items-center pr-3.5"
                >
                  <button
                    type="button"
                    onClick={() => setViewState({ type: 'search', searchQuery: station.query })}
                    className="flex-1 min-w-0 h-full p-2 flex items-center gap-3.5 text-left cursor-pointer"
                  >
                    <div className="w-[62px] h-[62px] rounded-[9px] overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0 flex items-center justify-center">
                      {artTrack ? (
                        <CoverArt
                          src={artTrack.coverUrl}
                          fallbackSrc={artTrack.fallbackCoverUrl}
                          alt={station.title}
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <Disc3 className="w-6 h-6 text-[#48D990]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 pr-2">
                      <p className="text-[14px] font-semibold text-[#F4F6F7] truncate">
                        {station.title}
                      </p>
                      <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                        {station.subtitle}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewState({ type: 'search', searchQuery: station.query })}
                    aria-label={`Open ${station.title}`}
                    className="w-9 h-9 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 transition-all cursor-pointer shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {playlists.length > 0 && (
          <section aria-label="Curated radio playlists">
            <h2 className="font-display text-[19px] font-semibold text-[#F4F6F7] mb-3.5">
              Curated Radio Playlists
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
              {playlists.slice(0, 12).map((playlist) => {
                const isPlPlaying =
                  isPlaying && playlist.tracks.some((t) => t.id === currentTrack?.id);
                return (
                  <div
                    key={playlist.id}
                    className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                  >
                    <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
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
                        className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center transition-all cursor-pointer ${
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
                    <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">
                      {playlist.title}
                    </p>
                    <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">{playlist.owner}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {mixTracks.length > 0 && (
          <section aria-label="Up next in live radio">
            <h2 className="font-display text-[19px] font-semibold text-[#F4F6F7] mb-3">
              Live Catalog Rotation
            </h2>
            <div className="rounded-[16px] bg-[#11171B]/90 border border-white/[0.07] divide-y divide-white/[0.04]">
              {mixTracks.map((track) => {
                const isThisPlaying = isPlaying && currentTrack?.id === track.id;
                return (
                  <button
                    key={`radio-trk-${track.id}`}
                    type="button"
                    data-row-btn
                    onMouseEnter={() => prefetchTrackOnIntent(track)}
                    onPointerDown={() => prefetchTrackOnIntent(track, true)}
                    onClick={() => onPlayTrack(track, mixTracks)}
                    className={`w-full flex items-center justify-between gap-4 px-4 py-2.5 transition-colors cursor-pointer text-left ${
                      isThisPlaying ? 'bg-[#48D990]/[0.07]' : 'hover:bg-white/[0.045]'
                    }`}
                  >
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
                          className={`text-[13.5px] font-medium truncate flex items-center gap-2 ${
                            isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                          }`}
                        >
                          {isThisPlaying && <EqualizerBars className="h-2.5 shrink-0" />}
                          <span className="truncate">{track.title}</span>
                        </p>
                        <p className="text-xs text-[#7D8A90] truncate">{track.artist}</p>
                      </div>
                    </div>
                    <span className="text-xs text-[#727E84] font-mono-tabular shrink-0">
                      {formatTime(track.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

interface LibraryViewProps {
  songs?: Track[];
  playlists: Playlist[];
  artists: Artist[];
  albums: Album[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack?: (track: Track, collection?: Track[]) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onPlayArtist: (artist: Artist) => void;
  onPlayAlbum: (album: Album) => void;
  onCreatePlaylist: () => void;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  songs = [],
  playlists,
  artists,
  albums,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onPlayPlaylist,
  onPlayArtist,
  onPlayAlbum,
  onCreatePlaylist,
  setViewState,
}) => {
  const [tab, setTab] = useState<'all' | 'songs' | 'playlists' | 'artists' | 'albums'>('all');

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden bg-transparent no-scrollbar">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl sm:text-[36px] font-bold tracking-[-0.025em] text-[#F4F6F7]">
              Your Library
            </h1>
            <p className="text-sm text-[#98A4AA] mt-1">
              Saved songs, playlists, artists, and albums
            </p>
          </div>
          <button
            type="button"
            onClick={onCreatePlaylist}
            className="btn-fx-primary inline-flex items-center gap-2 px-4 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] text-sm font-semibold shadow-[0_6px_22px_rgba(72,217,144,0.26)] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Playlist</span>
          </button>
        </div>

        <div className="inline-flex items-center p-1 rounded-[12px] bg-[#12181C]/90 border border-white/[0.07] overflow-x-auto max-w-full no-scrollbar">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'songs', label: `Songs (${songs.length})` },
              { id: 'playlists', label: 'Playlists' },
              { id: 'artists', label: 'Artists' },
              { id: 'albums', label: 'Albums' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 rounded-[8px] text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                tab === item.id
                  ? 'bg-[#F4F6F7] text-[#090C0E] font-semibold'
                  : 'text-[#8E9BA1] hover:text-[#F4F6F7]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {(tab === 'all' || tab === 'songs') && songs.length > 0 && onPlayTrack && (
          <section aria-label="Library single songs" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[19px] font-semibold text-[#F4F6F7]">Songs</h2>
              {tab === 'all' && songs.length > 6 && (
                <button
                  type="button"
                  onClick={() => setTab('songs')}
                  className="text-xs font-medium text-[#8E9BA1] hover:text-[#F4F6F7] cursor-pointer"
                >
                  View all {songs.length}
                </button>
              )}
            </div>
            <div className="rounded-[16px] bg-[#11171B]/90 border border-white/[0.07] divide-y divide-white/[0.04]">
              {(tab === 'all' ? songs.slice(0, 6) : songs).map((track) => {
                const isThisPlaying = isPlaying && currentTrack?.id === track.id;
                return (
                  <button
                    key={`lib-trk-${track.id}`}
                    type="button"
                    data-row-btn
                    onMouseEnter={() => prefetchTrackOnIntent(track)}
                    onPointerDown={() => prefetchTrackOnIntent(track, true)}
                    onClick={() => onPlayTrack(track, songs)}
                    className={`w-full flex items-center justify-between gap-4 px-4 py-2.5 transition-colors cursor-pointer text-left ${
                      isThisPlaying ? 'bg-[#48D990]/[0.07]' : 'hover:bg-white/[0.045]'
                    }`}
                  >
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
                          className={`text-[13.5px] font-medium truncate flex items-center gap-2 ${
                            isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                          }`}
                        >
                          {isThisPlaying && <EqualizerBars className="h-2.5 shrink-0" />}
                          <span className="truncate">{track.title}</span>
                        </p>
                        <p className="text-xs text-[#7D8A90] truncate">{track.artist}</p>
                      </div>
                    </div>
                    <span className="text-xs text-[#727E84] font-mono-tabular shrink-0">
                      {formatTime(track.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {(tab === 'all' || tab === 'playlists') && (
          <section aria-label="Library playlists" className="space-y-3.5">
            <h2 className="font-display text-[19px] font-semibold text-[#F4F6F7]">Playlists</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
              {playlists.map((pl) => {
                const isPlPlaying =
                  isPlaying && pl.tracks.some((t) => t.id === currentTrack?.id);
                const isLiked = pl.id === 'playlist-liked';
                return (
                  <div
                    key={pl.id}
                    className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                  >
                    <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
                      <button
                        type="button"
                        onClick={() => setViewState({ type: 'playlist', id: pl.id })}
                        className="w-full h-full block cursor-pointer"
                      >
                        {isLiked ? (
                          <div className="w-full h-full bg-gradient-to-br from-[#25493E] via-[#1A302C] to-[#11191C] flex items-center justify-center">
                            <Heart className="w-12 h-12 text-[#48D990] fill-[#48D990]" />
                          </div>
                        ) : (
                          <CoverArt
                            src={pl.coverUrl}
                            fallbackSrc={pl.fallbackCoverUrl}
                            alt={pl.title}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayPlaylist(pl)}
                        aria-label={`Play ${pl.title}`}
                        className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] shadow-lg flex items-center justify-center transition-all cursor-pointer ${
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
                    <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">{pl.title}</p>
                    <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">
                      {pl.followers || `By ${pl.owner}`}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {(tab === 'all' || tab === 'artists') && artists.length > 0 && (
          <section aria-label="Library artists" className="space-y-3.5">
            <h2 className="font-display text-[19px] font-semibold text-[#F4F6F7]">Artists</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
              {artists.map((artist) => (
                <div
                  key={artist.id}
                  className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                >
                  <div className="relative aspect-square w-full rounded-full overflow-hidden bg-[#161D21] ring-1 ring-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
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
                  <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">{artist.name}</p>
                  <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">Artist</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {(tab === 'all' || tab === 'albums') && albums.length > 0 && (
          <section aria-label="Library albums" className="space-y-3.5">
            <h2 className="font-display text-[19px] font-semibold text-[#F4F6F7]">Albums</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
              {albums.map((album) => (
                <div
                  key={album.id}
                  className="group flex flex-col p-2.5 rounded-[14px] hover:bg-white/[0.045] transition-colors"
                >
                  <div className="relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#161D21] ring-1 ring-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-2.5">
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
                  <p className="text-[13.5px] font-semibold truncate text-[#F4F6F7]">{album.title}</p>
                  <p className="text-[12px] text-[#7D8A90] truncate mt-0.5">{album.artist}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
