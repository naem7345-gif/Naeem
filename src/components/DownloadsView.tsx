import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Play,
  Pause,
  Trash2,
  Clock3,
  WifiOff,
  CheckCircle2,
  HardDriveDownload,
  Compass,
  FolderPlus,
  Shuffle,
  Search,
  X,
  Wifi,
  Music,
} from 'lucide-react';
import { DownloadedTrackEntry, Track, ViewState } from '../types/spotify';
import { CoverArt } from './CoverArt';
import { PWAInstallButton } from './PWAInstallButton';
import { formatTime } from '../utils/audioUtils';
import { buildDownloadSummary, formatStorageBytes } from '../utils/offlineHelpers';
import {
  OfflineEntryFilter,
  filterOfflineEntries,
  isLocalFileEntry,
} from '../utils/offlineGuiHelpers';

interface DownloadsViewProps {
  entries: DownloadedTrackEntry[];
  isLoading: boolean;
  isOnline: boolean;
  isOfflineMode: boolean;
  onToggleOfflineMode: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, collection: Track[]) => void;
  onPlayAll: (tracks: Track[]) => void;
  onShufflePlay: (tracks: Track[]) => void;
  onImportLocalFiles: (files: FileList | File[]) => Promise<number>;
  isImportingLocal?: boolean;
  onRemoveDownload: (trackId: string) => void;
  onClearAll: () => void;
  onSaveFileToDevice: (entry: DownloadedTrackEntry) => void;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  entries,
  isLoading,
  isOnline,
  isOfflineMode,
  onToggleOfflineMode,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onPlayAll,
  onShufflePlay,
  onImportLocalFiles,
  isImportingLocal = false,
  onRemoveDownload,
  onClearAll,
  onSaveFileToDevice,
  setViewState,
}) => {
  const [filterTab, setFilterTab] = useState<OfflineEntryFilter>('all');
  const [localQuery, setLocalQuery] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const localCount = useMemo(
    () => entries.filter((entry) => isLocalFileEntry(entry)).length,
    [entries]
  );
  const downloadedCount = entries.length - localCount;

  const filteredEntries = useMemo(
    () => filterOfflineEntries(entries, localQuery, filterTab),
    [entries, localQuery, filterTab]
  );

  const visibleTracks = useMemo(() => filteredEntries.map((e) => e.track), [filteredEntries]);
  const allOfflineTracks = useMemo(() => entries.map((e) => e.track), [entries]);

  const summary = buildDownloadSummary(
    entries.map((e) => ({ sizeBytes: e.sizeBytes, duration: e.track.duration || 0 }))
  );
  const isPlayingDownloads =
    isPlaying && allOfflineTracks.some((t) => t.id === currentTrack?.id);

  const handleFilesSelected = async (files: FileList | File[] | null) => {
    const fileArray = files ? Array.from(files) : [];
    if (fileArray.length === 0) return;
    setImportFeedback(null);
    const addedCount = await onImportLocalFiles(fileArray);
    if (addedCount > 0) {
      setImportFeedback(`Added ${addedCount} audio ${addedCount === 1 ? 'file' : 'files'} to Offline Player.`);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleFilesSelected(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
      className="flex-1 overflow-y-auto overflow-x-hidden bg-[#0D1113] no-scrollbar relative"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac,.webm"
        multiple
        aria-label="Import local audio files for offline playback"
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {isDraggingOver && (
        <div className="fixed inset-0 z-50 bg-[#0D1113]/85 border-2 border-dashed border-[#48D990] flex flex-col items-center justify-center p-6 pointer-events-none">
          <FolderPlus className="w-12 h-12 text-[#48D990] mb-3" />
          <p className="text-lg font-bold text-[#F5F6F5]">Drop audio files to save offline</p>
          <p className="text-xs text-[#A5ADB0] mt-1">MP3, M4A, WAV, OGG, FLAC &amp; AAC supported</p>
        </div>
      )}

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-6 space-y-6">
        {/* Offline Studio Header Hero */}
        <div className="rounded-[18px] bg-[#141A1D] border border-white/[0.08] p-5 sm:p-7 flex flex-col md:flex-row items-center md:items-end text-center md:text-left gap-6">
          <div className="w-32 h-32 sm:w-40 sm:h-40 rounded-[14px] bg-gradient-to-br from-[#1C332B] via-[#172623] to-[#12181B] border border-[#48D990]/25 flex items-center justify-center shadow-xl shrink-0">
            <HardDriveDownload className="w-14 h-14 text-[#48D990]" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#48D990]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Offline Player</span>
              </span>
              {isOfflineMode && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-[11px] font-semibold text-amber-300">
                  <WifiOff className="w-3 h-3" />
                  <span>{!isOnline ? 'No Internet · Offline Active' : 'Offline Mode Active'}</span>
                </span>
              )}
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-[40px] font-bold tracking-tight text-[#F5F6F5] leading-tight">
              Offline Music Studio
            </h1>

            <p className="text-sm text-[#A5ADB0] mt-1.5 max-w-2xl">
              Play downloaded tracks or import local MP3, WAV &amp; M4A files directly from your device — works completely without internet.
            </p>

            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#A5ADB0] mt-3 font-medium">
              <span className="text-[#F5F6F5] font-semibold">
                {summary.count} {summary.count === 1 ? 'track' : 'tracks'}
              </span>
              <span className="text-[#747F83]">•</span>
              <span>{summary.formattedSize} stored locally</span>
              {localCount > 0 && (
                <>
                  <span className="text-[#747F83]">•</span>
                  <span>{localCount} imported</span>
                </>
              )}
              {summary.totalDurationSec > 0 && (
                <>
                  <span className="text-[#747F83]">•</span>
                  <span>{Math.max(1, Math.round(summary.totalDurationSec / 60))} min</span>
                </>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isImportingLocal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#48D990] hover:bg-[#65E4A4] disabled:opacity-60 text-[#0D1113] font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{isImportingLocal ? 'Importing...' : 'Import Local Audio'}</span>
              </button>

              {isOnline && (
                <button
                  type="button"
                  onClick={onToggleOfflineMode}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    isOfflineMode
                      ? 'bg-[#20272A] border-[#48D990]/40 text-[#48D990] hover:bg-[#273135]'
                      : 'bg-[#181E21] border-white/[0.1] text-[#F5F6F5] hover:bg-[#20272A]'
                  }`}
                >
                  {isOfflineMode ? (
                    <>
                      <Wifi className="w-4 h-4" />
                      <span>Switch to Online</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-4 h-4 text-[#A5ADB0]" />
                      <span>Run Offline Mode</span>
                    </>
                  )}
                </button>
              )}

              <PWAInstallButton />
            </div>
          </div>
        </div>

        {importFeedback && (
          <div className="rounded-[12px] bg-[#48D990]/10 border border-[#48D990]/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[#F5F6F5]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#48D990] shrink-0" />
              <span>{importFeedback}</span>
            </span>
            <button
              type="button"
              onClick={() => setImportFeedback(null)}
              aria-label="Dismiss notification"
              className="text-[#A5ADB0] hover:text-[#F5F6F5] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Controls Bar: Play / Shuffle / Filter Tabs / Search / Clear */}
        {entries.length > 0 && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const targetTracks = visibleTracks.length > 0 ? visibleTracks : allOfflineTracks;
                    if (isPlayingDownloads) {
                      const active =
                        targetTracks.find((t) => t.id === currentTrack?.id) || targetTracks[0];
                      onPlayTrack(active, targetTracks);
                    } else {
                      onPlayAll(targetTracks);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] font-semibold text-sm transition-colors cursor-pointer"
                >
                  {isPlayingDownloads ? (
                    <>
                      <Pause className="w-4 h-4 fill-current stroke-none" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current stroke-none translate-x-[0.5px]" />
                      <span>Play Offline</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onShufflePlay(visibleTracks.length > 0 ? visibleTracks : allOfflineTracks)
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#181E21] hover:bg-[#20272A] border border-white/[0.08] text-[#F5F6F5] font-semibold text-sm transition-colors cursor-pointer"
                >
                  <Shuffle className="w-4 h-4 text-[#48D990]" />
                  <span>Shuffle</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#181E21] hover:bg-[#20272A] border border-white/[0.08] text-xs font-medium text-[#A5ADB0] hover:text-red-300 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear all</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'all', label: `All (${entries.length})` },
                    { id: 'downloaded', label: `Downloaded (${downloadedCount})` },
                    { id: 'local', label: `Local Files (${localCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      filterTab === tab.id
                        ? 'bg-[#F5F6F5] text-[#0D1113] border-[#F5F6F5] font-semibold'
                        : 'bg-[#181E21] border-white/[0.08] text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-[#20272A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="w-full sm:w-72 flex items-center gap-2 h-9 px-3 rounded-full bg-[#151B1E] border border-white/[0.08] focus-within:border-[#48D990]/50">
                <Search className="w-3.5 h-3.5 text-[#747F83] shrink-0" />
                <input
                  type="text"
                  value={localQuery}
                  onChange={(e) => setLocalQuery(e.target.value)}
                  placeholder="Filter offline songs..."
                  aria-label="Filter offline songs"
                  className="bg-transparent border-none outline-none w-full text-xs text-[#F5F6F5] placeholder-[#747F83]"
                />
                {localQuery && (
                  <button
                    type="button"
                    onClick={() => setLocalQuery('')}
                    aria-label="Clear filter"
                    className="text-[#747F83] hover:text-[#F5F6F5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Track List or Empty State */}
        {isLoading ? (
          <div className="rounded-[14px] bg-[#181E21] border border-white/[0.06] p-8 text-center text-sm text-[#A5ADB0]">
            Loading offline library...
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-[16px] bg-[#181E21] border border-dashed border-white/[0.12] px-6 py-14 flex flex-col items-center justify-center text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#20272A] border border-white/[0.08] flex items-center justify-center mb-4">
              <Music className="w-6 h-6 text-[#48D990]" />
            </div>
            <h2 className="text-lg font-semibold text-[#F5F6F5]">Your Offline Player is ready</h2>
            <p className="text-sm text-[#A5ADB0] max-w-md mt-1.5 leading-relaxed">
              Import MP3, M4A, or WAV songs from your device — or tap{' '}
              <span className="text-[#F5F6F5] font-medium">Download</span> on any track to keep it playable offline.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] font-semibold text-sm transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Import Local Audio</span>
              </button>
              {isOnline && (
                <button
                  type="button"
                  onClick={() => setViewState({ type: 'home', filterTab: 'all' })}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#20272A] hover:bg-[#283135] border border-white/[0.08] text-[#F5F6F5] font-semibold text-sm transition-colors cursor-pointer"
                >
                  <Compass className="w-4 h-4 text-[#48D990]" />
                  <span>Explore Music</span>
                </button>
              )}
            </div>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="rounded-[14px] bg-[#181E21] border border-white/[0.06] p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-[#F5F6F5]">No matching offline tracks</p>
            <p className="text-xs text-[#747F83]">
              Try clearing your filter or switching tabs.
            </p>
          </div>
        ) : (
          <div className="rounded-[14px] bg-[#141A1D] border border-white/[0.06] overflow-hidden">
            <div className="grid grid-cols-[36px_1fr_auto] md:grid-cols-[44px_1.6fr_1fr_150px_110px] items-center gap-3 px-4 py-2.5 border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-[0.06em] text-[#747F83]">
              <span className="text-center">#</span>
              <span>Title</span>
              <span className="hidden md:block">Album / Source</span>
              <span className="hidden md:block">Offline Storage</span>
              <span className="flex items-center justify-end pr-2">
                <Clock3 className="w-3.5 h-3.5" />
              </span>
            </div>

            <div className="divide-y divide-white/[0.04]">
              {filteredEntries.map((entry, idx) => {
                const { track } = entry;
                const isThisPlaying = isPlaying && currentTrack?.id === track.id;
                const isLocal = isLocalFileEntry(entry);
                return (
                  <div
                    key={entry.id}
                    className={`group grid grid-cols-[36px_1fr_auto] md:grid-cols-[44px_1.6fr_1fr_150px_110px] items-center gap-3 px-4 py-2.5 transition-colors ${
                      isThisPlaying ? 'bg-[#1D272B]' : 'hover:bg-[#1B2226]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, visibleTracks)}
                      aria-label={isThisPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                      className="w-8 h-8 mx-auto flex items-center justify-center rounded-full cursor-pointer text-xs font-medium text-[#A5ADB0] hover:text-[#F5F6F5]"
                    >
                      {isThisPlaying ? (
                        <Pause className="w-4 h-4 text-[#48D990] fill-current stroke-none" />
                      ) : (
                        <>
                          <span className="group-hover:hidden tabular-nums">{idx + 1}</span>
                          <Play className="w-4 h-4 hidden group-hover:block text-[#48D990] fill-current stroke-none translate-x-[0.5px]" />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, visibleTracks)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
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
                          className={`text-sm font-semibold truncate ${
                            isThisPlaying ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-xs text-[#A5ADB0] truncate">{track.artist}</p>
                      </div>
                    </button>

                    <span className="hidden md:block text-xs text-[#747F83] truncate">
                      {isLocal ? 'Local File' : track.album}
                    </span>

                    <div className="hidden md:flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#48D990]/10 border border-[#48D990]/25 text-[11px] font-medium text-[#48D990] tabular-nums">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>{formatStorageBytes(entry.sizeBytes)}</span>
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSaveFileToDevice(entry)}
                        title="Save audio file to device"
                        aria-label={`Save ${track.title} file to device`}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-[#48D990] hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveDownload(entry.id)}
                        title="Remove from offline library"
                        aria-label={`Remove ${track.title} from offline library`}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[#A5ADB0] hover:text-red-400 hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <span className="text-xs text-[#747F83] tabular-nums w-10 text-right">
                        {formatTime(track.duration)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
