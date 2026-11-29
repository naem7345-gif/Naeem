import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  X,
  Menu,
  ChevronDown,
  Heart,
  Plus,
  AudioLines,
  LogOut,
  LogIn,
  Wifi,
  WifiOff,
  HardDriveDownload,
} from 'lucide-react';
import { ViewState } from '../types/spotify';
import { shouldTriggerSearchShortcut } from '../utils/searchShortcut';
import { SoundPresetId, getPresetConfig } from '../services/audioEnhancer';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  viewState: ViewState;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
  isLoggedIn: boolean;
  setIsLoggedIn: React.Dispatch<React.SetStateAction<boolean>>;
  onOpenMobileMenu: () => void;
  onCreatePlaylist: () => void;
  soundPreset: SoundPresetId;
  onCycleSoundPreset: () => void;
  isOnline: boolean;
  isOfflineMode: boolean;
  isManualOffline: boolean;
  onToggleManualOffline: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  viewState,
  setViewState,
  isLoggedIn,
  setIsLoggedIn,
  onOpenMobileMenu,
  onCreatePlaylist,
  soundPreset,
  onCycleSoundPreset,
  isOnline,
  isOfflineMode,
  isManualOffline,
  onToggleManualOffline,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [isAccountOpen, setIsAccountOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        shouldTriggerSearchShortcut({
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          targetTagName: target?.tagName,
          isContentEditable: target?.isContentEditable,
        })
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setIsAccountOpen(false);
  }, [viewState.type, viewState.id]);

  useEffect(() => {
    if (!isAccountOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsAccountOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setIsAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
    };
  }, [isAccountOpen]);

  const handleSearchFocus = () => {
    if (viewState.type !== 'search') {
      setViewState({ type: 'search', searchQuery: viewState.searchQuery || '' });
    }
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setViewState({
      type: 'search',
      searchQuery: e.target.value,
    });
  };

  const clearSearch = () => {
    setViewState({
      type: 'search',
      searchQuery: '',
    });
    inputRef.current?.focus();
  };

  const presetLabel = getPresetConfig(soundPreset).label;
  const searchPlaceholder = isOfflineMode
    ? 'Search offline songs, local files & saved library'
    : 'Search for songs, artists, albums, or podcasts';

  return (
    <header className="h-16 sm:h-[68px] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 bg-[#0D1113] border-b border-white/[0.06] select-none relative z-30 shrink-0">
      {/* Left: Mobile Drawer Toggle (hidden on md+ so search gets full breathing room on tablets) */}
      <div className="flex md:hidden items-center shrink-0">
        <button
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="w-10 h-10 rounded-[10px] bg-[#181E21] border border-white/[0.08] flex items-center justify-center text-[#A5ADB0] hover:text-[#F5F6F5] transition-colors cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {/* Center: Clean Search Field */}
      <div className="flex-1 flex justify-center min-w-0">
        <div className="w-full max-w-[520px] flex items-center gap-2.5 h-10 sm:h-11 px-3.5 sm:px-4 rounded-full bg-[#151B1E] border border-white/[0.09] focus-within:border-[#48D990]/55 focus-within:bg-[#182024] transition-colors duration-150">
          <Search className="w-4 h-4 text-[#747F83] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={viewState.type === 'search' ? viewState.searchQuery || '' : ''}
            onFocus={handleSearchFocus}
            onChange={handleSearchChange}
            className="bg-transparent border-none outline-none w-full min-w-0 text-[13px] sm:text-sm text-[#F5F6F5] placeholder-[#747F83] font-normal"
          />
          {viewState.type === 'search' && viewState.searchQuery ? (
            <button
              onClick={clearSearch}
              aria-label="Clear search"
              className="p-1 rounded-full text-[#747F83] hover:text-[#F5F6F5] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[11px] font-medium text-[#747F83] whitespace-nowrap shrink-0"
            >
              ⌘ K
            </kbd>
          )}
        </div>
      </div>

      {/* Right: Offline Mode Toggle + PWA Install + Account Menu */}
      <div ref={menuRef} className="relative flex items-center justify-end gap-2 shrink-0">
        <PWAInstallButton compact className="hidden sm:inline-flex" />

        <button
          type="button"
          onClick={onToggleManualOffline}
          aria-pressed={isOfflineMode}
          aria-label={
            !isOnline
              ? 'Network disconnected — Offline Mode active'
              : isManualOffline
              ? 'Switch to Online Mode'
              : 'Switch to Offline Mode'
          }
          title={
            !isOnline
              ? 'No network connection — Offline Player active'
              : isManualOffline
              ? 'Offline Mode active (click to go Online)'
              : 'Switch to Offline Mode'
          }
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isOfflineMode
              ? 'bg-[#48D990]/15 border-[#48D990]/40 text-[#48D990] hover:bg-[#48D990]/25'
              : 'bg-[#151B1E] border-white/[0.08] text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-[#1E262A]'
          }`}
        >
          {isOfflineMode ? (
            <>
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Offline</span>
            </>
          ) : (
            <>
              <Wifi className="w-3.5 h-3.5 shrink-0 text-[#48D990]" />
              <span className="hidden lg:inline">Go Offline</span>
            </>
          )}
        </button>

        <button
          onClick={() => setIsAccountOpen((prev) => !prev)}
          aria-expanded={isAccountOpen}
          aria-haspopup="menu"
          aria-label="Account menu"
          className="flex items-center gap-1.5 p-1 pr-2 rounded-full bg-[#151B1E] hover:bg-[#1E262A] border border-white/[0.08] transition-colors duration-150 cursor-pointer"
        >
          <span className="w-7 h-7 rounded-full bg-[#242D32] text-[#F5F6F5] text-xs font-semibold flex items-center justify-center">
            {isLoggedIn ? 'A' : 'G'}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#A5ADB0] transition-transform duration-150 ${
              isAccountOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {isAccountOpen && (
          <div
            role="menu"
            className="animate-modal-pop absolute right-0 top-12 w-56 rounded-[14px] bg-[#181E21] border border-white/[0.1] shadow-[0_16px_40px_rgba(0,0,0,0.65)] p-1.5 z-50"
          >
            <div className="px-3 py-2 border-b border-white/[0.07] mb-1">
              <p className="text-[13px] font-semibold text-[#F5F6F5] truncate">
                {isLoggedIn ? 'Alex' : 'Guest Session'}
              </p>
              <p className="text-[11px] text-[#747F83] truncate">
                {isOfflineMode
                  ? 'Offline Player active'
                  : isLoggedIn
                  ? 'Active listener'
                  : 'Local catalog mode'}
              </p>
            </div>

            <button
              role="menuitem"
              onClick={() => {
                setViewState({ type: 'downloads' });
                setIsAccountOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-[8px] text-[13px] text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer text-left"
            >
              <HardDriveDownload className="w-4 h-4 text-[#48D990] shrink-0" />
              <span>Offline Player Hub</span>
            </button>

            <button
              role="menuitem"
              onClick={() => {
                onCycleSoundPreset();
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] text-[13px] text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer text-left"
            >
              <span className="flex items-center gap-2 truncate">
                <AudioLines className="w-4 h-4 text-[#48D990] shrink-0" />
                <span className="truncate">Audio: {presetLabel}</span>
              </span>
            </button>

            <button
              role="menuitem"
              onClick={() => {
                setViewState({ type: 'playlist', id: 'playlist-liked' });
                setIsAccountOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-[8px] text-[13px] text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer text-left"
            >
              <Heart className="w-4 h-4 shrink-0" />
              <span>Liked Songs</span>
            </button>

            <button
              role="menuitem"
              onClick={() => {
                onCreatePlaylist();
                setIsAccountOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-[8px] text-[13px] text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer text-left"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Create Playlist</span>
            </button>

            <div className="my-1 border-t border-white/[0.07]" />

            <button
              role="menuitem"
              onClick={() => {
                setIsLoggedIn((prev) => !prev);
                setIsAccountOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-[8px] text-[13px] text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer text-left"
            >
              {isLoggedIn ? (
                <>
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Switch to Guest</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>Sign in as Alex</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
