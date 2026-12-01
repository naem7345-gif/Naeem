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
  kind: 'artist' | 'playlist';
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
      kind: 'artist',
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
        kind: 'playlist',
        imageUrl: pl.coverUrl,
        fallbackImageUrl: pl.fallbackCoverUrl,
        target: { type: 'playlist', id: pl.id },
        isActive: viewState.type === 'playlist' && viewState.id === pl.id,
      }));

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
    <div className="flex flex-col h-full min-h-0 bg-[#0D1215] select-none">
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
          {/* Minimalist studio audio waveform mark */}
          <span
            aria-hidden="true"
            className="w-8 h-8 rounded-[10px] bg-[#48D990]/[0.12] border border-[#48D990]/25 flex items-center justify-center gap-[2.5px] shrink-0 transition-colors duration-150 group-hover:bg-[#48D990]/[0.18]"
          >
            <span className="w-[2.5px] h-2.5 rounded-full bg-[#48D990]" />
            <span className="w-[2.5px] h-4 rounded-full bg-[#48D990]" />
            <span className="w-[2.5px] h-3 rounded-full bg-[#48D990]" />
            <span className="w-[2.5px] h-3.5 rounded-full bg-[#48D990]" />
          </span>
          {!collapsed && (
            <span className="font-display text-[17px] font-bold tracking-[-0.02em] text-[#F4F6F7] truncate">
              Rhythma
            </span>
          )}
        </button>

        {mobileDrawer ? (
          <button
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#727E84] hover:text-[#F4F6F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          !collapsed && (
            <button
              onClick={() => setIsCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#727E84] hover:text-[#F4F6F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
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
            className="w-10 h-8 rounded-[8px] flex items-center justify-center text-[#727E84] hover:text-[#F4F6F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <ChevronsRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Primary Navigation */}
      <nav aria-label="Main navigation" className="px-3 space-y-0.5 shrink-0">
        {primaryNav.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={item.onClick}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 h-10 rounded-[10px] text-[13.5px] font-medium transition-colors duration-150 cursor-pointer ${
                collapsed ? 'justify-center px-0' : 'px-3'
              } ${
                item.isActive
                  ? 'bg-white/[0.08] text-[#F4F6F7] font-semibold'
                  : 'text-[#A6B0B5] hover:text-[#F4F6F7] hover:bg-white/[0.04]'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                  item.isActive ? 'text-[#48D990]' : 'text-[#879399]'
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}

        <div className="my-3 mx-2 border-t border-white/[0.06]" />

        {secondaryNav.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={item.onClick}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center justify-between gap-2 h-10 rounded-[10px] text-[13.5px] font-medium transition-colors duration-150 cursor-pointer ${
                collapsed ? 'justify-center px-0' : 'px-3'
              } ${
                item.isActive
                  ? 'bg-white/[0.08] text-[#F4F6F7] font-semibold'
                  : 'text-[#A6B0B5] hover:text-[#F4F6F7] hover:bg-white/[0.04]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                    item.isActive ? 'text-[#48D990]' : 'text-[#879399]'
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && item.badge && (
                <span className="text-[11px] font-mono-tabular text-[#727E84] shrink-0">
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
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#727E84]">
              Your Library
            </span>
            <button
              onClick={() => {
                onCreatePlaylist();
                if (mobileDrawer) onCloseMobile();
              }}
              aria-label="Create playlist"
              title="Create playlist"
              className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#727E84] hover:text-[#F4F6F7] hover:bg-white/[0.07] transition-colors cursor-pointer"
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
              className="w-9 h-9 rounded-[8px] flex items-center justify-center text-[#727E84] hover:text-[#F4F6F7] hover:bg-white/[0.07] transition-colors cursor-pointer"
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
              className={`w-full flex items-center gap-3 p-1.5 rounded-[10px] text-left transition-colors duration-150 cursor-pointer group ${
                collapsed ? 'justify-center' : ''
              } ${
                row.isActive
                  ? 'bg-white/[0.08]'
                  : 'hover:bg-white/[0.045]'
              }`}
            >
              <div
                className={`w-10 h-10 overflow-hidden bg-[#181E21] ring-1 ring-white/[0.09] shrink-0 ${
                  row.kind === 'artist' ? 'rounded-full' : 'rounded-[8px]'
                }`}
              >
                <CoverArt
                  src={row.imageUrl}
                  fallbackSrc={row.fallbackImageUrl}
                  alt={row.title}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              </div>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[13px] font-medium truncate ${
                      row.isActive ? 'text-[#48D990]' : 'text-[#F4F6F7]'
                    }`}
                  >
                    {row.title}
                  </p>
                  <p className="text-[11.5px] text-[#727E84] truncate mt-0.5">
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
        className={`hidden md:flex flex-col shrink-0 h-full border-r border-white/[0.06] bg-[#0D1215] transition-[width] duration-200 ease-out overflow-hidden ${
          isCollapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        {renderSidebarBody(isCollapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="md:hidden fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex"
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
