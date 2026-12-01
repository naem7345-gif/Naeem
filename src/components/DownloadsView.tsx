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
import { EqualizerBars } from './EqualizerBars';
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
      className="flex-1 overflow-y-auto overflow-x-hidden bg-transparent no-scrollbar relative"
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
        <div className="fixed inset-0 z-50 bg-[#090C0E]/88 backdrop-blur-md border-2 border-dashed border-[#48D990] flex flex-col items-center justify-center p-6 pointer-events-none">
          <FolderPlus className="w-12 h-12 text-[#48D990] mb-3" />
          <p className="font-display text-lg font-bold text-[#F4F6F7]">Drop audio files to save offline</p>
          <p className="text-xs text-[#98A4AA] mt-1">MP3, M4A, WAV, OGG, FLAC &amp; AAC supported</p>
        </div>
      )}

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-6 space-y-6">
        {/* Offline Studio Header Hero */}
        <div className="relative rounded-[20px] overflow-hidden bg-[#10161A] border border-white/[0.09] p-5 sm:p-7 flex flex-col md:flex-row items-center md:items-end text-center md:text-left gap-6 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 12% 35%, rgba(72,217,144,0.14) 0%, transparent 55%), linear-gradient(120deg, rgba(16,25,24,0.95) 0%, rgba(12,17,20,0.98) 100%)',
            }}
          />

          <div className="relative z-10 w-32 h-32 sm:w-40 sm:h-40 rounded-[14px] bg-gradient-to-br from-[#214237] via-[#172B27] to-[#11181C] ring-1 ring-[#48D990]/25 flex items-center justify-center shadow-[0_18px_40px_rgba(0,0,0,0.5)] shrink-0">
            <HardDriveDownload className="w-14 h-14 text-[#48D990]" />
          </div>

          <div className="relative z-10 flex-1 min-w-0">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 mb-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#48D990]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Offline Player</span>
              </span>
              {isOfflineMode && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-amber-300">
                  <span className="text-white/25" aria-hidden="true">·</span>
                  <WifiOff className="w-3 h-3" />
                  <span>{!isOnline ? 'No Internet · Offline Active' : 'Offline Mode Active'}</span>
                </span>
              )}
            </div>

            <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.025em] text-[#F4F6F7] leading-tight">
              Offline Music Studio
            </h1>

            <p className="text-sm text-[#98A4AA] mt-1.5 max-w-2xl">
              Play downloaded tracks or import local MP3, WAV &amp; M4A files directly from your device — works completely without internet.
            </p>

            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#98A4AA] mt-3 font-mono-tabular">
              <span className="text-[#F4F6F7] font-semibold">
                {summary.count} {summary.count === 1 ? 'track' : 'tracks'}
              </span>
              <span className="text-white/25">·</span>
              <span>{summary.formattedSize} stored locally</span>
              {localCount > 0 && (
                <>
                  <span className="text-white/25">·</span>
                  <span>{localCount} imported</span>
                </>
              )}
              {summary.totalDurationSec > 0 && (
                <>
                  <span className="text-white/25">·</span>
                  <span>{Math.max(1, Math.round(summary.totalDurationSec / 60))} min</span>
                </>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isImportingLocal}
                className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] disabled:opacity-60 text-[#090C0E] font-semibold text-xs sm:text-sm shadow-[0_6px_22px_rgba(72,217,144,0.25)] transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{isImportingLocal ? 'Importing...' : 'Import Local Audio'}</span>
              </button>

              {isOnline && (
                <button
                  type="button"
                  onClick={onToggleOfflineMode}
                  className={`inline-flex items-center gap-2 px-4 h-10 rounded-full border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    isOfflineMode
                      ? 'bg-[#48D990]/14 border-[#48D990]/40 text-[#48D990] hover:bg-[#48D990]/22'
                      : 'bg-white/[0.06] border-white/[0.12] text-[#F4F6F7] hover:bg-white/[0.11]'
                  }`}
                >
                  {isOfflineMode ? (
                    <>
                      <Wifi className="w-4 h-4" />
                      <span>Switch to Online</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-4 h-4 text-[#98A4AA]" />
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
          <div className="rounded-[12px] bg-[#48D990]/10 border border-[#48D990]/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[#F4F6F7]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#48D990] shrink-0" />
              <span>{importFeedback}</span>
            </span>
            <button
              type="button"
              onClick={() => setImportFeedback(null)}
              aria-label="Dismiss notification"
              className="text-[#98A4AA] hover:text-[#F4F6F7] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Controls Bar */}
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
                  className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] font-semibold text-sm transition-colors cursor-pointer"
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
                  className="inline-flex items-center gap-2 px-4 h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[#F4F6F7] font-medium text-sm transition-colors cursor-pointer"
                >
                  <Shuffle className="w-4 h-4 text-[#48D990]" />
                  <span>Shuffle</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-[10px] bg-white/[0.04] hover:bg-red-500/12 border border-white/[0.08] text-xs font-medium text-[#98A4AA] hover:text-red-300 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear all</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex items-center p-1 rounded-[12px] bg-[#12181C]/90 border border-white/[0.07] self-start overflow-x-auto max-w-full no-scrollbar">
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
                    className={`px-3.5 py-1.5 rounded-[8px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      filterTab === tab.id
                        ? 'bg-[#F4F6F7] text-[#090C0E] font-semibold'
                        : 'text-[#8E9BA1] hover:text-[#F4F6F7]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="w-full sm:w-72 flex items-center gap-2 h-9 px-3 rounded-full bg-white/[0.045] border border-white/[0.08] focus-within:border-[#48D990]/50">
                <Search className="w-3.5 h-3.5 text-[#727E84] shrink-0" />
                <input
                  type="text"
                  value={localQuery}
                  onChange={(e) => setLocalQuery(e.target.value)}
                  placeholder="Filter offline songs..."
                  aria-label="Filter offline songs"
                  className="bg-transparent border-none outline-none w-full text-xs text-[#F4F6F7] placeholder-[#727E84]"
                />
                {localQuery && (
                  <button
                    type="button"
                    onClick={() => setLocalQuery('')}
                    aria-label="Clear filter"
                    className="text-[#727E84] hover:text-[#F4F6F7] cursor-pointer"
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
          <div className="rounded-[16px] bg-[#11171B] border border-white/[0.06] p-8 text-center text-sm text-[#98A4AA]">
            Loading offline library...
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-[18px] bg-[#11171B]/90 border border-dashed border-white/[0.12] px-6 py-14 flex flex-col items-center justify-center text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#182226] border border-white/[0.08] flex items-center justify-center mb-4">
              <Music className="w-6 h-6 text-[#48D990]" />
            </div>
            <h2 className="font-display text-xl font-semibold text-[#F4F6F7]">
              Your Offline Player is ready
            </h2>
            <p className="text-sm text-[#98A4AA] max-w-md mt-1.5 leading-relaxed">
              Import MP3, M4A, or WAV songs from your device — or tap{' '}
              <span className="text-[#F4F6F7] font-medium">Download</span> on any track to keep it playable offline.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#090C0E] font-semibold text-sm transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Import Local Audio</span>
              </button>
              {isOnline && (
                <button
                  type="button"
                  onClick={() => setViewState({ type: 'home', filterTab: 'all' })}
                  className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[#F4F6F7] font-medium text-sm transition-colors cursor-pointer"
                >
                  <Compass className="w-4 h-4 text-[#48D990]" />
                  <span>Explore Music</span>
                </button>
              )}
            </div>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="rounded-[16px] bg-[#11171B] border border-white/[0.06] p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-[#F4F6F7]">No matching offline tracks</p>
            <p className="text-xs text-[#727E84]">
              Try clearing your filter or switching tabs.
            </p>
          </div>
        ) : (
          <div className="rounded-[16px] bg-[#11171B]/90 border border-white/[0.07] overflow-hidden">
            <div className="grid grid-cols-[36px_1fr_auto] md:grid-cols-[44px_1.6fr_1fr_140px_118px] items-center gap-3 px-4 py-3 border-b border-white/[0.06] text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#727E84]">
              <span className="text-center">#</span>
              <span>Title</span>
              <span className="hidden md:block">Album / Source</span>
              <span className="hidden md:block">Local Storage</span>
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
                    className={`group grid grid-cols-[36px_1fr_auto] md:grid-cols-[44px_1.6fr_1fr_140px_118px] items-center gap-3 px-4 py-2.5 transition-colors ${
                      isThisPlaying ? 'bg-[#48D990]/[0.07]' : 'hover:bg-white/[0.045]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, visibleTracks)}
                      aria-label={isThisPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                      className="w-8 h-8 mx-auto flex items-center justify-center rounded-full cursor-pointer text-xs font-mono-tabular text-[#8E9BA1] hover:text-[#F4F6F7]"
                    >
                      {isThisPlaying ? (
                        <>
                          <span className="group-hover:hidden flex items-center justify-center">
                            <EqualizerBars className="h-3" />
                          </span>
                          <Pause className="w-3.5 h-3.5 hidden group-hover:block text-[#48D990] fill-current stroke-none" />
                        </>
                      ) : (
                        <>
                          <span className="group-hover:hidden">{idx + 1}</span>
                          <Play className="w-3.5 h-3.5 hidden group-hover:block text-[#48D990] fill-current stroke-none translate-x-[0.5px]" />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, visibleTracks)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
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
                          className={`text-[13.5px] font-semibold truncate ${
                            isThisPlaying ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-xs text-[#8E9BA1] truncate">{track.artist}</p>
                      </div>
                    </button>

                    <span className="hidden md:block text-xs text-[#7D8A90] truncate">
                      {isLocal ? 'Local File' : track.album}
                    </span>

                    <div className="hidden md:flex items-center gap-1.5 text-xs font-mono-tabular text-[#8E9BA1]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#48D990] shrink-0" />
                      <span>{formatStorageBytes(entry.sizeBytes)}</span>
                    </div>

                    <div className="flex items-center justify-end gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSaveFileToDevice(entry)}
                        title="Save audio file to device"
                        aria-label={`Save ${track.title} file to device`}
                        className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#8E9BA1] hover:text-[#48D990] hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveDownload(entry.id)}
                        title="Remove from offline library"
                        aria-label={`Remove ${track.title} from offline library`}
                        className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#8E9BA1] hover:text-red-400 hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <span className="text-xs text-[#727E84] font-mono-tabular w-10 text-right">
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
