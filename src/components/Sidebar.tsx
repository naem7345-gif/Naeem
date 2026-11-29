import React, { useMemo, useState } from 'react';
import {
  Home,
  Compass,
  Radio,
  Library,
  Heart,
  Plus,
  ChevronsLeft,
  ChevronsRight,
  X,
  Download,
} from 'lucide-react';
import { Artist, Playlist, ViewState } from '../types/spotify';
import { CoverArt } from './CoverArt';

interface SidebarProps {
  playlists: Playlist[];
  artists: Artist[];
  likedCount: number;
  downloadedCount: number;
  viewState: ViewState;
  setViewState: React.Dispatch<React.SetStateAction<ViewState>>;
  onCreatePlaylist: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isOfflineMode?: boolean;
}

interface SidebarLibraryRow {
  id: string;
  title: string;
  subtitle: string;
  imageUrl?: string;
  fallbackImageUrl?: string;
  target: ViewState;
  isActive: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  playlists,
  artists,
  likedCount,
  downloadedCount,
  viewState,
  setViewState,
  onCreatePlaylist,
  isMobileOpen,
  onCloseMobile,
  isOfflineMode = false,
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false);

  const navigate = (next: ViewState) => {
    setViewState(next);
    if (isMobileOpen) {
      onCloseMobile();
    }
  };

  const libraryRows = useMemo<SidebarLibraryRow[]>(() => {
    const artistRows: SidebarLibraryRow[] = artists.slice(0, 4).map((artist) => ({
      id: `artist-${artist.id}`,
      title: artist.name,
      subtitle: 'Artist',
      imageUrl: artist.avatarUrl,
      fallbackImageUrl: artist.fallbackAvatarUrl,
      target: { type: 'artist', id: artist.id },
      isActive: viewState.type === 'artist' && viewState.id === artist.id,
    }));

    const playlistRows: SidebarLibraryRow[] = playlists
      .filter((p) => p.id !== 'playlist-liked')
      .slice(0, 8)
      .map((pl) => ({
        id: `playlist-${pl.id}`,
        title: pl.title,
        subtitle: pl.followers ? `Playlist · ${pl.followers}` : `Playlist · ${pl.owner}`,
        imageUrl: pl.coverUrl,
        fallbackImageUrl: pl.fallbackCoverUrl,
        target: { type: 'playlist', id: pl.id },
        isActive: viewState.type === 'playlist' && viewState.id === pl.id,
      }));

    // Interleave top artists first (matching reference layout), then playlists
    return [...artistRows, ...playlistRows];
  }, [artists, playlists, viewState.type, viewState.id]);

  const primaryNav = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      isActive: viewState.type === 'home',
      onClick: () => navigate({ type: 'home', filterTab: 'all' }),
    },
    {
      id: 'browse',
      label: 'Browse',
      icon: Compass,
      isActive: viewState.type === 'search',
      onClick: () => navigate({ type: 'search', searchQuery: '' }),
    },
    {
      id: 'radio',
      label: 'Radio',
      icon: Radio,
      isActive: viewState.type === 'radio',
      onClick: () => navigate({ type: 'radio' }),
    },
  ];

  const secondaryNav = [
    {
      id: 'library',
      label: 'Library',
      icon: Library,
      isActive: viewState.type === 'library',
      onClick: () => navigate({ type: 'library' }),
    },
    {
      id: 'liked',
      label: 'Liked Songs',
      icon: Heart,
      isActive: viewState.type === 'playlist' && viewState.id === 'playlist-liked',
      onClick: () => navigate({ type: 'playlist', id: 'playlist-liked' }),
      badge: likedCount > 0 ? String(likedCount) : undefined,
    },
    {
      id: 'downloads',
      label: isOfflineMode ? 'Offline Player' : 'Downloads',
      icon: Download,
      isActive: viewState.type === 'downloads',
      onClick: () => navigate({ type: 'downloads' }),
      badge: downloadedCount > 0 ? String(downloadedCount) : undefined,
    },
  ];

  const renderSidebarBody = (collapsed: boolean, mobileDrawer = false) => (
    <div className="flex flex-col h-full min-h-0 bg-[#101719] select-none">
      {/* Brand Row */}
      <div
        className={`h-16 sm:h-[68px] flex items-center shrink-0 ${
          collapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <button
          onClick={() => navigate({ type: 'home', filterTab: 'all' })}
          aria-label="Spotify Home"
          className={`flex items-center gap-2.5 min-w-0 cursor-pointer group ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          {/* Minimalist audio waveform mark */}
          <span
            aria-hidden="true"
            className="w-7 h-7 flex items-center justify-center gap-[3px] shrink-0"
          >
            <span className="w-[3px] h-2.5 rounded-full bg-[#48D990]" />
            <span className="w-[3px] h-5 rounded-full bg-[#48D990]" />
            <span className="w-[3px] h-3.5 rounded-full bg-[#48D990]" />
            <span className="w-[3px] h-4 rounded-full bg-[#48D990]" />
          </span>
        </button>

        {mobileDrawer ? (
          <button
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#747F83] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          !collapsed && (
            <button
              onClick={() => setIsCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#747F83] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      {collapsed && !mobileDrawer && (
        <div className="px-3 pb-2 flex justify-center">
          <button
            onClick={() => setIsCollapsed(false)}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="w-10 h-8 rounded-[8px] flex items-center justify-center text-[#747F83] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <ChevronsRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Primary Navigation */}
      <nav aria-label="Main navigation" className="px-3 space-y-1 shrink-0">
        {primaryNav.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={item.onClick}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 h-10 rounded-[10px] text-[14px] font-medium transition-colors duration-150 cursor-pointer ${
                collapsed ? 'justify-center px-0' : 'px-3'
              } ${
                item.isActive
                  ? 'bg-[#48D990]/[0.12] text-[#F5F6F5]'
                  : 'text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-white/[0.04]'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] shrink-0 ${
                  item.isActive ? 'text-[#48D990]' : 'text-[#A5ADB0]'
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}

        <div className="my-3 mx-1 border-t border-white/[0.07]" />

        {secondaryNav.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={item.onClick}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center justify-between gap-2 h-10 rounded-[10px] text-[14px] font-medium transition-colors duration-150 cursor-pointer ${
                collapsed ? 'justify-center px-0' : 'px-3'
              } ${
                item.isActive
                  ? 'bg-[#48D990]/[0.12] text-[#F5F6F5]'
                  : 'text-[#A5ADB0] hover:text-[#F5F6F5] hover:bg-white/[0.04]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    item.isActive ? 'text-[#48D990]' : 'text-[#A5ADB0]'
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && item.badge && (
                <span className="text-[11px] font-medium text-[#747F83] tabular-nums shrink-0">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* YOUR LIBRARY Section */}
      <div className="mt-5 flex-1 min-h-0 flex flex-col">
        {!collapsed ? (
          <div className="px-4 pb-2 flex items-center justify-between shrink-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#747F83]">
              Your Library
            </span>
            <button
              onClick={() => {
                onCreatePlaylist();
                if (mobileDrawer) onCloseMobile();
              }}
              aria-label="Create playlist"
              title="Create playlist"
              className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#747F83] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="px-3 pb-2 flex justify-center shrink-0">
            <button
              onClick={onCreatePlaylist}
              aria-label="Create playlist"
              title="Create playlist"
              className="w-9 h-9 rounded-[8px] flex items-center justify-center text-[#747F83] hover:text-[#F5F6F5] hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-0.5 no-scrollbar">
          {libraryRows.map((row) => (
            <button
              key={row.id}
              onClick={() => navigate(row.target)}
              title={collapsed ? `${row.title} — ${row.subtitle}` : undefined}
              className={`w-full flex items-center gap-3 p-1.5 rounded-[10px] text-left transition-colors duration-150 cursor-pointer ${
                collapsed ? 'justify-center' : ''
              } ${
                row.isActive
                  ? 'bg-white/[0.08]'
                  : 'hover:bg-white/[0.05]'
              }`}
            >
              <div className="w-11 h-11 rounded-[8px] overflow-hidden bg-[#181E21] shrink-0">
                <CoverArt
                  src={row.imageUrl}
                  fallbackSrc={row.fallbackImageUrl}
                  alt={row.title}
                  className="w-full h-full object-cover"
                />
              </div>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[13px] font-medium truncate ${
                      row.isActive ? 'text-[#48D990]' : 'text-[#F5F6F5]'
                    }`}
                  >
                    {row.title}
                  </p>
                  <p className="text-[12px] text-[#747F83] truncate mt-0.5">
                    {row.subtitle}
                  </p>
                </div>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        aria-label="Sidebar navigation"
        className={`hidden md:flex flex-col shrink-0 h-full border-r border-white/[0.07] bg-[#101719] transition-[width] duration-200 ease-out overflow-hidden ${
          isCollapsed ? 'w-[76px]' : 'w-[254px]'
        }`}
      >
        {renderSidebarBody(isCollapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="md:hidden fixed inset-0 z-[60] bg-black/70 flex"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            aria-label="Mobile navigation drawer"
            className="animate-drawer-left w-[276px] max-w-[82vw] h-full border-r border-white/[0.08] shadow-2xl overflow-hidden"
          >
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
