import React, { useState } from 'react';
import { X, Music } from 'lucide-react';

interface CreatePlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (title: string, description: string) => void;
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('My Playlist #1');
  const [description, setDescription] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onCreate(title.trim(), description.trim());
    setTitle('My Playlist #1');
    setDescription('');
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#06090A]/80 backdrop-blur-sm p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Create Playlist"
        className="animate-modal-pop bg-[#181E21] text-[#F5F6F5] rounded-2xl w-full max-w-lg shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden border border-white/[0.08]"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08] bg-[#141B1E]">
          <h2 className="text-base sm:text-lg font-bold tracking-tight">Create playlist</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create playlist modal"
            className="text-[#A5ADB0] hover:text-[#F5F6F5] p-1.5 rounded-full hover:bg-[#20272A] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="w-28 h-28 sm:w-32 sm:h-32 mx-auto sm:mx-0 bg-[#101719] rounded-xl flex flex-col items-center justify-center text-[#747F83] shrink-0 border border-white/[0.08]">
              <Music className="w-9 h-9 mb-1 text-[#A5ADB0]" />
              <span className="text-[11px] font-medium">Custom cover</span>
            </div>

            <div className="flex-1 space-y-3">
              <div>
                <label htmlFor="playlist-name-input" className="block text-xs font-semibold text-[#A5ADB0] mb-1.5">
                  Playlist name
                </label>
                <input
                  id="playlist-name-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  placeholder="Add a name"
                  className="w-full bg-[#101719] text-[#F5F6F5] placeholder:text-[#747F83] text-sm rounded-xl px-3.5 py-2.5 border border-white/[0.08] focus:border-[#48D990]/60 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="playlist-desc-input" className="block text-xs font-semibold text-[#A5ADB0] mb-1.5">
                  Description
                </label>
                <textarea
                  id="playlist-desc-input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Add an optional description"
                  rows={3}
                  className="w-full bg-[#101719] text-[#F5F6F5] placeholder:text-[#747F83] text-sm rounded-xl px-3.5 py-2.5 border border-white/[0.08] focus:border-[#48D990]/60 focus:outline-none resize-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
            <p className="text-[11px] text-[#747F83] max-w-xs">
              Saved directly to your library sidebar and available immediately.
            </p>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full bg-[#20272A] hover:bg-[#2A3337] text-[#F5F6F5] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] font-semibold text-sm px-6 py-2 rounded-full transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Save playlist
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
